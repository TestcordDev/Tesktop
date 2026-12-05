import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";

import { buildSync } from "esbuild";

test("sandboxed preload initializes without removed Node globals", async () => {
    const failures: unknown[] = [];
    const scripts: string[] = [];
    const electron = {
        ipcRenderer: {
            on() {},
            invoke: (...args: unknown[]) => {
                failures.push(args);
                return Promise.resolve();
            },
            sendSync: (event: string) => {
                if (event === "VCD_GET_VC_PRELOAD_SCRIPT")
                    return 'if (!require || !process) throw Error("Missing preload bindings");';
                if (event === "VCD_GET_VC_RENDERER_SCRIPT") return "window.Vencord = {};";
                if (event === "VCD_GET_RENDERER_SCRIPT") return "window.Tesktop = {};";
                return undefined;
            }
        },
        contextBridge: { exposeInMainWorld() {} },
        webFrame: {
            executeJavaScript: async (script: string) => {
                scripts.push(script);
                return script.includes("window.Vencord != null") ? true : undefined;
            }
        }
    };
    const output = buildSync({
        entryPoints: [new URL("../src/preload/index.ts", import.meta.url).pathname],
        bundle: true,
        write: false,
        platform: "node",
        external: ["electron/renderer"],
        define: { IS_DEV: "false" }
    });
    runInNewContext(output.outputFiles[0].text, {
        require: () => electron,
        process: {},
        location: { protocol: "https:" },
        console: { error: (...args: unknown[]) => failures.push(args) }
    });
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(failures).toEqual([]);
    expect(scripts.some(script => script === "window.Tesktop = {};")).toBe(true);
});
