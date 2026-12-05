import { expect, test } from "bun:test";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("../", import.meta.url).pathname;

test("every Linux native addon staged for packaging matches its architecture", () => {
    for (const [arch, machine] of [
        ["x64", 62],
        ["arm64", 183]
    ] as const) {
        for (const addon of ["libvesktop", "venmic", "game-detection", "uiohook-napi"]) {
            const file =
                addon === "uiohook-napi"
                    ? join(
                          root,
                          arch === "arm64"
                              ? "build/uiohook-napi-linux-arm64.node"
                              : "node_modules/uiohook-napi/prebuilds/linux-x64/uiohook-napi.node"
                      )
                    : join(root, "static/dist", `${addon}-${arch}.node`);
            if (!existsSync(file) && addon !== "uiohook-napi") continue;
            const data = readFileSync(file);
            if (data.toString("ascii", 1, 4) !== "ELF") continue; // Windows/macOS build staging uses their own formats.
            expect({ file, machine: data.readUInt16LE(18) }).toEqual({ file, machine });
        }
    }
});
