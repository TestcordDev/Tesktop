/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2023 Vendicated and Vencord contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { execSync } from "child_process";
import { copyFile, readFile, rm, stat } from "fs/promises";

import { BuildContext, BuildOptions, context, Plugin } from "esbuild";

import { fileImportPlugin } from "./fileImportPlugin.mjs";
import { includeDirPlugin } from "./includeDirPlugin.mjs";
import vencordDep from "./vencordDep.mjs";

const isDev = process.argv.includes("--dev");
const nativePlatform = process.env.ELECTRON_PLATFORM ?? process.platform;
if (!["linux", "win32", "darwin"].includes(nativePlatform)) {
    throw new Error(`Unsupported Electron target platform: ${nativePlatform}`);
}

let gitHash: string;
try {
    gitHash = execSync("git rev-parse HEAD", { encoding: "utf-8" }).trim();
} catch {
    gitHash = process.env.FLATPAK_BUILDER_BUILDDIR ? "flatpak" : "unknown";
}

const CommonOpts: BuildOptions = {
    minify: !isDev,
    bundle: true,
    sourcemap: "linked",
    logLevel: "info"
};

const NodeCommonOpts: BuildOptions = {
    ...CommonOpts,
    format: "cjs",
    platform: "node",
    external: ["electron", "original-fs"],
    target: ["esnext"],
    loader: {
        ".node": "file"
    },
    define: {
        IS_DEV: JSON.stringify(isDev),
        TESKTOP_GIT_HASH: JSON.stringify(gitHash),
        EQUIBOP_GIT_HASH: JSON.stringify(gitHash)
    }
};

// uiohook-napi finds its binary with node-gyp-build, so point that at the copy in static/dist (see copyUiohook)
const uiohookBinaryPlugin: Plugin = {
    name: "uiohook-binary",
    setup(build) {
        build.onResolve({ filter: /^node-gyp-build$/ }, args => {
            if (args.importer.includes("uiohook-napi")) return { path: "uiohook-binary", namespace: "uiohook-binary" };
        });
        build.onLoad({ filter: /.*/, namespace: "uiohook-binary" }, () => ({
            contents: `
                const { join } = require("path");
                module.exports = () => require(join(__dirname, "../../static/dist/uiohook-napi-" + process.arch + ".node"));
            `,
            loader: "js"
        }));
    }
};

// Overwriting in place crashes a running instance, as the addon is mapped into memory, so replace the file instead
async function copyNativeModule(src: string, dest: string) {
    await rm(dest, { force: true });
    await copyFile(src, dest);
}

const contexts = [] as BuildContext[];
async function createContext(options: BuildOptions) {
    contexts.push(await context(options));
}

async function copyVenmic() {
    if (nativePlatform !== "linux") return;

    return Promise.all([
        copyNativeModule(
            "./node_modules/@vencord/venmic/prebuilds/venmic-addon-linux-x64/node-napi-v7.node",
            "./static/dist/venmic-x64.node"
        ),
        copyNativeModule(
            "./node_modules/@vencord/venmic/prebuilds/venmic-addon-linux-arm64/node-napi-v7.node",
            "./static/dist/venmic-arm64.node"
        )
    ]).catch(() => console.warn("Failed to copy venmic. Building without venmic support"));
}

async function copyUiohook() {
    const prebuilds = "./node_modules/uiohook-napi/prebuilds";
    await Promise.all(
        ["x64", "arm64"].map(async arch => {
            // uiohook-napi 1.5.5 mislabels its Linux ARM64 prebuild as x86-64.
            const src =
                nativePlatform === "linux" && arch === "arm64"
                    ? "./build/uiohook-napi-linux-arm64.node"
                    : `${prebuilds}/${nativePlatform}-${arch}/uiohook-napi.node`;
            if (nativePlatform === "linux") {
                const header = await readFile(src);
                if (
                    header.toString("ascii", 1, 4) !== "ELF" ||
                    header.readUInt16LE(18) !== (arch === "x64" ? 62 : 183)
                ) {
                    throw new Error(`Wrong native architecture: ${src}`);
                }
            }
            await copyNativeModule(src, `./static/dist/uiohook-napi-${arch}.node`);
        })
    );
}

async function copyGameDetection() {
    if (nativePlatform === "darwin") return;
    const prebuilds = "./node_modules/@vencord/game-detection/prebuilds";
    await Promise.all(
        ["x64", "arm64"].map(arch =>
            copyNativeModule(
                `${prebuilds}/${nativePlatform}-${arch}/rpc_native.node`,
                `./static/dist/game-detection-${arch}.node`
            )
        )
    );
}

async function copyLibVesktop() {
    if (nativePlatform !== "linux") return;

    try {
        await Promise.all(
            ["x64", "arm64"].map(async arch => {
                const local = "./packages/libvesktop/build/Release/vesktop.node";
                const prebuilt = `./packages/libvesktop/prebuilds/vesktop-${arch}.node`;
                const src = arch === process.arch && (await stat(local).catch(() => null)) ? local : prebuilt;
                await copyNativeModule(src, `./static/dist/libvesktop-${arch}.node`);
            })
        );
    } catch (error) {
        throw new Error("Failed to copy libvesktop binaries", { cause: error });
    }
}

await Promise.all([
    copyVenmic(),
    copyLibVesktop(),
    copyGameDetection(),
    copyUiohook(),
    createContext({
        ...NodeCommonOpts,
        entryPoints: ["src/main/index.ts"],
        plugins: [uiohookBinaryPlugin],
        outfile: "dist/js/main.js",
        footer: { js: "//# sourceURL=VesktopMain" }
    }),
    createContext({
        ...NodeCommonOpts,
        entryPoints: ["src/main/keybinds/hookProcess.ts"],
        plugins: [uiohookBinaryPlugin],
        outfile: "dist/js/hookProcess.js"
    }),
    createContext({
        ...NodeCommonOpts,
        entryPoints: ["src/preload/index.ts"],
        outfile: "dist/js/preload.js",
        footer: { js: "//# sourceURL=VesktopPreload" }
    }),
    createContext({
        ...NodeCommonOpts,
        entryPoints: ["src/preload/splash.ts"],
        outfile: "dist/js/splashPreload.js",
        footer: { js: "//# sourceURL=VesktopSplashPreload" }
    }),
    // Minimal preload for the parallel-mode account tab bar shell
    createContext({
        ...NodeCommonOpts,
        entryPoints: ["src/preload/accountTabsShell.ts"],
        outfile: "dist/js/accountTabsShellPreload.js",
        footer: { js: "//# sourceURL=TesktopAccountTabsShellPreload" }
    }),
    createContext({
        ...NodeCommonOpts,
        entryPoints: ["src/preload/updater.ts"],
        outfile: "dist/js/updaterPreload.js",
        footer: { js: "//# sourceURL=VesktopUpdaterPreload" }
    }),
    // Account tab bar for parallel mode runs without the main renderer.
    createContext({
        ...CommonOpts,
        entryPoints: ["src/renderer/accountTabs/shell.ts"],
        outfile: "static/views/accountShell.js",
        format: "iife",
        minify: false,
        external: ["@equicord/types/*"]
    }),
    createContext({
        ...CommonOpts,
        globalName: "Tesktop",
        entryPoints: ["src/renderer/index.ts"],
        outfile: "dist/js/renderer.js",
        format: "iife",
        inject: ["./scripts/build/injectReact.mjs"],
        jsxFactory: "VencordCreateElement",
        jsxFragment: "VencordFragment",
        external: ["@equicord/types/*"],
        plugins: [vencordDep, fileImportPlugin, includeDirPlugin("patches", "src/renderer/patches")],
        footer: { js: "//# sourceURL=VesktopRenderer" }
    })
]);

const watch = process.argv.includes("--watch");

if (watch) {
    await Promise.all(contexts.map(ctx => ctx.watch()));
} else {
    const results = await Promise.all(
        contexts.map(async ctx => {
            const result = await ctx.rebuild();
            await ctx.dispose();
            return result;
        })
    );

    for (const result of results) {
        if (result.metafile) {
            const outputs = Object.keys(result.metafile.outputs);
            for (const output of outputs) {
                const meta = result.metafile.outputs[output];
                const size = (meta.bytes / 1024).toFixed(2);
                console.log(`  ${output} ${size} KB`);
            }
        }
    }
}
