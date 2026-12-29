import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";

import { buildSync } from "esbuild";

import type { KeybindStatus } from "../src/shared/utils/keybind";

test("Discord can check push-to-talk during READY before settings or keybind IPC have loaded", async () => {
    const initial = Promise.withResolvers<KeybindStatus>();
    const ready = Promise.withResolvers<void>();
    const events: string[] = [];
    const handlers = new Map<string, (status: KeybindStatus) => void>();
    const modules = {
        "@equicord/types/components": { ErrorBoundary: { wrap: fn => fn } },
        "@equicord/types/utils": { classNameFactory: () => () => "" },
        "@equicord/types/webpack": { onceReady: ready.promise },
        "@equicord/types/webpack/common": { FluxDispatcher: { dispatch: event => events.push(event.type) } },
        "renderer/ipcCommands": { onIpcCommand: handlers.set.bind(handlers) },
        "renderer/settings": {},
        "renderer/utils": {}
    };
    const { outputFiles } = buildSync({
        entryPoints: [new URL("../src/renderer/patches/keybindButton.tsx", import.meta.url).pathname],
        bundle: true,
        write: false,
        loader: { ".css": "empty" },
        external: Object.keys(modules)
    });
    const globals = runInNewContext(`globalThis.window = globalThis;\n${outputFiles[0].text}\nVesktopPatchGlobals`, {
        require: name => modules[name],
        Vencord: { Plugins: { addPatch() {} } },
        VesktopNative: { keybinds: { getStatus: () => initial.promise } }
    });

    expect(globals.hasPushToTalkBind()).toBe(false);
    const update = handlers.get("keybinds:status")!;
    update({ backend: "hook", hasPushToTalkBind: true });
    initial.resolve({ backend: "hook" });
    await initial.promise;
    expect(globals.hasPushToTalkBind()).toBe(true);
    expect(events).toEqual([]);

    ready.resolve();
    await ready.promise;
    update({ backend: "portal", hasPushToTalkBind: true });
    update({ backend: "portal", portalState: "disabled" });
    await Promise.resolve();
    expect(globals.hasPushToTalkBind()).toBe(false);
    expect(events).toEqual(["VESKTOP_PTT_KEYBIND_CHANGED", "VESKTOP_PTT_KEYBIND_CHANGED"]);
});
