import { expect, test } from "bun:test";
import { EventEmitter } from "node:events";
import { createRequire } from "node:module";
import { runInNewContext } from "node:vm";

import { buildSync } from "esbuild";
import type { XDPGlobalShortcutsEvent } from "libvesktop";

import { IpcCommands, IpcEvents } from "../src/shared/IpcEvents";

const require = createRequire(import.meta.url);
const entryPoint = new URL("../src/main/keybinds/index.ts", import.meta.url).pathname;

function initBackend({ wayland, failHook: initialFailHook = false }: { wayland: boolean; failHook?: boolean }) {
    let failHook = initialFailHook;
    const AppEvents = new EventEmitter();
    const handlers = new Map<string, (...args: any[]) => any>();
    const updates: { message: string; data: any; target: string }[] = [];
    const targets = [{ id: "active" }, { id: "second" }];
    let onPortalEvent: (...event: XDPGlobalShortcutsEvent) => void = () => {};
    let onSettingsChange: () => void = () => {};
    const store = { keyBinds: [] as any[], globalShortcutsPortal: wayland };
    const modules = {
        electron: { app: new EventEmitter() },
        "../constants": { IS_WAYLAND: wayland },
        "../settings": {
            Settings: {
                store,
                addChangeListener: (_: string, cb: () => void) => (onSettingsChange = cb)
            }
        },
        "../ipcCommands": {
            sendRendererCommand: async (message: string, data: any, _timeout: any, target: any) => {
                updates.push({ message, data, target });
            }
        },
        "../accountTabs/targets": { allAppWebContents: () => targets, activeAppWebContents: () => targets[0] },
        "../events": { AppEvents },
        "../utils/ipcWrappers": {
            handle: (event: string, callback: (...args: any[]) => any) => {
                expect(handlers.has(event)).toBe(false);
                handlers.set(event, callback);
            },
            handleSync: () => {}
        },
        "../dbus": {
            createXDPGlobalShortcuts: (cb: typeof onPortalEvent) => {
                onPortalEvent = cb;
                return { bindShortcuts() {}, destroy() {}, configureShortcuts() {} };
            }
        },
        "./nativeHook": {
            startNativeHook: () => {
                if (failHook) throw new Error("denied");
                return () => {};
            }
        }
    };

    const { outputFiles } = buildSync({
        entryPoints: [entryPoint],
        bundle: true,
        write: false,
        format: "cjs",
        platform: "node",
        external: Object.keys(modules)
    });
    const module: { exports: any } = { exports: {} };
    runInNewContext(outputFiles[0].text, {
        module,
        process: { platform: "linux", env: {} },
        console,
        require: (name: string) => (name === "path" ? require(name) : modules[name])
    });
    module.exports.initKeybinds();
    expect(updates).toHaveLength(0);

    const statusFor = (target: any) =>
        updates.filter(update => update.message === IpcCommands.KEYBINDS_STATUS && update.target === target).at(-1);
    const read = (target = targets[0]) => handlers.get(IpcEvents.KEYBINDS_GET_STATUS)!(target);
    // The renderer asks for the initial status; setStatus only broadcasts after that.
    expect(read().hasPushToTalkBind).toBeFalsy();
    const verify = (hasPushToTalkBind: boolean) => {
        for (const target of targets) {
            expect(!!read(target).hasPushToTalkBind).toBe(hasPushToTalkBind);
            expect(!!statusFor(target)?.data.hasPushToTalkBind).toBe(hasPushToTalkBind);
        }
    };

    return {
        targets,
        read,
        verify,
        statusFor,
        updates,
        store,
        AppEvents,
        runs: module.exports.runShortcutCommand,
        onChange: () => onSettingsChange(),
        portal: (...event: XDPGlobalShortcutsEvent) => onPortalEvent(...event),
        failNextHook: () => (failHook = true)
    };
}

test("status changes reach every account tab, including background tabs", () => {
    const backend = initBackend({ wayland: false });
    const backgroundTab = backend.targets[1];

    backend.store.keyBinds = [{ action: "pushToTalk", keys: ["KeyA"], enabled: true, id: "pushToTalk" }];
    backend.onChange();

    backend.verify(true);
    expect(backend.statusFor(backgroundTab)?.data.hasPushToTalkBind).toBe(true);

    backend.store.keyBinds = [];
    backend.onChange();

    backend.verify(false);
    expect(backend.statusFor(backgroundTab)?.data.hasPushToTalkBind).toBeFalsy();
});

test("hook backend reports active push-to-talk binds and survives failed input hooks", () => {
    const bind = (action: string, keys = ["KeyA"], enabled = true) => ({ action, keys, enabled, id: action });
    for (const failHook of [false, true]) {
        const backend = initBackend({ wayland: false, failHook });

        backend.store.keyBinds = [
            bind("pushToTalk", [], true),
            bind("pushToTalkPriority", ["F2"], false),
            bind("toggleMute")
        ];
        backend.onChange();
        backend.verify(false);

        // Both Discord push-to-talk actions are recognised, with either backend.
        for (const action of ["pushToTalk", "pushToTalkPriority"]) {
            backend.store.keyBinds = [bind(action)];
            backend.onChange();
            backend.verify(!failHook);
        }

        backend.store.keyBinds = [];
        backend.onChange();
        backend.verify(false);
    }

    const backend = initBackend({ wayland: false });
    backend.store.keyBinds = [bind("pushToTalk")];
    backend.onChange();
    backend.verify(true);

    backend.store.keyBinds = [];
    backend.onChange();
    backend.verify(false);
    backend.failNextHook();
    backend.store.keyBinds = [bind("pushToTalk")];
    backend.onChange();
    backend.verify(false);
    expect(backend.read().error).toBe("Failed to listen to input: Error: denied");
});

test("portal backend reports only assigned push-to-talk shortcuts and clears stale status", () => {
    const backend = initBackend({ wayland: true });

    backend.portal("ready");
    backend.portal("shortcuts", [
        { id: "toggleMute", trigger: "F2" },
        { id: "pushToTalkPriority", trigger: "" }
    ]);
    backend.verify(false);

    backend.portal("shortcuts", [{ id: "pushToTalk", trigger: "F3" }]);
    backend.verify(true);

    backend.portal("shortcuts", [{ id: "pushToTalk", trigger: "" }]);
    backend.verify(false);

    backend.portal("shortcuts", [{ id: "pushToTalkPriority", trigger: "F4" }]);
    backend.verify(true);

    backend.portal("fatal", "portal unavailable");
    backend.verify(false);

    backend.portal("shortcuts", [{ id: "pushToTalk", trigger: "F3" }]);
    backend.verify(true);
    backend.store.globalShortcutsPortal = false;
    backend.onChange();
    backend.verify(false);
});

test("shortcut actions are dropped before appLoaded and dispatched afterwards", () => {
    const backend = initBackend({ wayland: false });
    backend.runs({ action: "pushToTalk", pressed: true });
    expect(backend.updates).toHaveLength(0);

    backend.AppEvents.emit("appLoaded");
    backend.runs({ action: "pushToTalk", pressed: true });
    expect(backend.updates).toHaveLength(1);
    expect(backend.updates[0]).toMatchObject({
        message: IpcCommands.KEYBINDS_TRIGGER,
        data: { action: "pushToTalk", pressed: true }
    });
});
