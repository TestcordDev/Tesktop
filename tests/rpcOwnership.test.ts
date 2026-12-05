/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Vendicated and Vesktop contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, mock, test } from "bun:test";
import { EventEmitter } from "node:events";
import { fileURLToPath } from "node:url";

import { IpcCommands, IpcEvents } from "../src/shared/IpcEvents";

// Keep module mocks out of the parent test process and the other integration tests.
test("RPC stays with its renderer owner across account switches", async () => {
    if (!process.env.RPC_OWNERSHIP_CHILD) {
        const result = Bun.spawnSync([process.execPath, "test", import.meta.path], {
            env: { ...process.env, RPC_OWNERSHIP_CHILD: "1" },
            stdout: "pipe",
            stderr: "pipe"
        });
        if (result.exitCode) throw new Error(result.stderr.toString() + result.stdout.toString());
        return;
    }

    const root = fileURLToPath(new URL("../src/", import.meta.url));
    const handlers = new Map<string, (...args: any[]) => any>();
    const sent: { command: IpcCommands; target: unknown }[] = [];
    const servers: any[] = [];
    const detections: any[] = [];
    let settingsChanged: (enabled: boolean) => void = () => {};
    function renderer() {
        return Object.assign(new EventEmitter(), {
            mainFrame: {},
            destroyed: false,
            isDestroyed() {
                return this.destroyed;
            },
            getURL: () => "https://discord.com/channels/@me"
        });
    }
    const a = renderer();
    const b = renderer();
    let active = a;
    const event = (sender: typeof a) => ({ sender, senderFrame: sender.mainFrame });
    const invoke = (name: IpcEvents, sender: typeof a, ...args: any[]) => handlers.get(name)!(event(sender), ...args);

    mock.module(`${root}main/constants.ts`, () => ({ SESSION_DATA_DIR: "/unused" }));
    mock.module(`${root}shared/paths.ts`, () => ({ STATIC_DIR: "/unused" }));
    mock.module(`${root}main/accountTabs/targets.ts`, () => ({
        activeAppWebContents: () => active,
        allAppWebContents: () => [a, b]
    }));
    mock.module(`${root}main/utils/isDiscordUrl.ts`, () => ({
        isDiscordUrl: (url?: string) => !!url?.startsWith("https://discord.com/")
    }));
    mock.module(`${root}main/utils/ipcWrappers.ts`, () => ({
        handle: (name: string, handler: (...args: any[]) => any) => handlers.set(name, handler)
    }));
    mock.module(`${root}main/ipcCommands.ts`, () => ({
        sendRendererCommand: (command: IpcCommands, _data: unknown, _timeout: unknown, target: unknown) => {
            sent.push({ command, target });
            return Promise.resolve();
        }
    }));
    mock.module(`${root}main/settings.ts`, () => ({
        Settings: {
            store: { arRPC: true },
            addChangeListener: (_key: string, cb: typeof settingsChanged) => {
                settingsChanged = cb;
            }
        }
    }));
    mock.module("discord-rpc", () => ({
        CloseCode: { Normal: 1000, Abnormal: 1006 },
        createRpcServer: (hooks: any) => {
            const server = { hooks, stop: mock(), closeAll: mock(), close: mock(), send: mock() };
            servers.push(server);
            return server;
        },
        startGameDetection: (hooks: any) => {
            const detection = { hooks, stop: mock(), getGames: () => [{ id: "game" }] };
            detections.push(detection);
            return detection;
        }
    }));
    await import("../src/main/rpc/index");

    invoke(IpcEvents.RPC_READY, b);
    handlers.get(IpcEvents.RPC_READY)!({ sender: a, senderFrame: {} });
    expect(servers).toHaveLength(0);
    invoke(IpcEvents.RPC_READY, a);
    active = b;
    invoke(IpcEvents.RPC_READY, b);
    expect(servers).toHaveLength(1);
    expect(servers[0].closeAll).not.toHaveBeenCalled();
    servers[0].hooks.onConnect({ id: "client" });
    servers[0].hooks.onRequest("client", { cmd: "PING" });
    detections[0].hooks.onChange({ id: "game" }, true);
    expect(sent.map(item => item.command)).toEqual([
        IpcCommands.RPC_CONNECT,
        IpcCommands.RPC_REQUEST,
        IpcCommands.RPC_GAME
    ]);
    expect(sent.every(item => item.target === a)).toBe(true);
    invoke(IpcEvents.RPC_SEND, b, "client", "{}");
    invoke(IpcEvents.RPC_CLOSE, b, "client", 1000);
    expect(servers[0].send).not.toHaveBeenCalled();
    expect(servers[0].close).not.toHaveBeenCalled();
    invoke(IpcEvents.RPC_SEND, a, "client", "{}");
    invoke(IpcEvents.RPC_CLOSE, a, "client", 1000);
    expect(servers[0].send).toHaveBeenCalledTimes(1);
    expect(servers[0].close).toHaveBeenCalledTimes(1);
    invoke(IpcEvents.RPC_READY, a);
    expect(servers[0].closeAll).toHaveBeenCalledTimes(1);
    settingsChanged(false);
    expect(servers[0].stop).toHaveBeenCalledTimes(1);
    expect(detections[0].stop).toHaveBeenCalledTimes(1);
    expect(sent.at(-1)).toEqual({ command: IpcCommands.RPC_RESET, target: a });
    settingsChanged(true);
    a.destroyed = true;
    a.emit("destroyed");
    expect(servers[1].stop).toHaveBeenCalledTimes(1);
    expect(detections[1].stop).toHaveBeenCalledTimes(1);
    invoke(IpcEvents.RPC_READY, b);
    expect(servers).toHaveLength(3);
    servers[2].hooks.onRequest("new-client", {});
    expect(sent.at(-1)?.target).toBe(b);
});
