/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Vendicated and Vesktop contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { join } from "path";

import { CloseCode, createRpcServer, startGameDetection } from "discord-rpc";
import type { IpcMainInvokeEvent, WebContents } from "electron";
import { SESSION_DATA_DIR } from "main/constants";
import { IpcCommands, IpcEvents } from "shared/IpcEvents";
import { STATIC_DIR } from "shared/paths";

import { activeAppWebContents, allAppWebContents } from "../accountTabs/targets";
import { sendRendererCommand } from "../ipcCommands";
import { Settings } from "../settings";
import { handle } from "../utils/ipcWrappers";
import { isDiscordUrl } from "../utils/isDiscordUrl";

let server: ReturnType<typeof createRpcServer> | null = null;
let gameDetection: ReturnType<typeof startGameDetection> | null = null;
let owner: WebContents | null = null;

function isOwner(event: IpcMainInvokeEvent) {
    return event.sender === owner && event.senderFrame === owner?.mainFrame && isDiscordUrl(owner?.getURL());
}

function send(command: IpcCommands, data?: unknown) {
    if (!owner || owner.isDestroyed()) return Promise.reject(new Error("RPC renderer unavailable"));
    return sendRendererCommand(command, data, undefined, owner);
}

function sendToRenderer(id: string, command: IpcCommands, data: unknown) {
    const currentServer = server;
    send(command, data).catch(() => {
        if (server === currentServer) currentServer?.close(id, CloseCode.Abnormal, "Renderer unavailable");
    });
}

function sendGame(game: unknown, running: boolean) {
    send(IpcCommands.RPC_GAME, { game, running }).catch(() => {});
}

function start() {
    server = createRpcServer({
        onConnect: client => sendToRenderer(client.id, IpcCommands.RPC_CONNECT, client),
        // Discord's handlers expect mutable objects, unlike values from the bridge.
        onRequest: (id, payload) =>
            sendToRenderer(id, IpcCommands.RPC_REQUEST, { id, payload: JSON.stringify(payload) }),
        onDisconnect: id => send(IpcCommands.RPC_DISCONNECT, id).catch(() => {})
    });

    gameDetection = startGameDetection({
        nativePath: join(STATIC_DIR, `dist/game-detection-${process.arch}.node`),
        cachePath: join(SESSION_DATA_DIR, "arrpc-detectable-db.json"),
        onChange: sendGame
    });
}

function stop() {
    const currentServer = server;
    const currentDetection = gameDetection;
    server = gameDetection = null;
    currentServer?.stop();
    currentDetection?.stop();
    send(IpcCommands.RPC_RESET).catch(() => {});
}

handle(IpcEvents.RPC_READY, event => {
    if (event.senderFrame !== event.sender.mainFrame || !isDiscordUrl(event.sender.getURL())) return;
    if (!owner) {
        if (event.sender !== activeAppWebContents() || !allAppWebContents().includes(event.sender)) return;
        owner = event.sender;
        const currentOwner = owner;
        const release = () => {
            if (owner !== currentOwner) return;
            owner = null;
            stop();
        };
        currentOwner.once("destroyed", release);
        currentOwner.once("render-process-gone", release);
    } else if (event.sender !== owner) {
        return;
    }

    if (server) {
        server.closeAll(CloseCode.Normal, "Renderer reloaded");
        gameDetection!.getGames().forEach(game => sendGame(game, true));
    } else if (Settings.store.arRPC) {
        start();
    }
});

handle(IpcEvents.RPC_SEND, (event, id: string, json: string) => {
    if (isOwner(event)) server?.send(id, json);
});
handle(IpcEvents.RPC_CLOSE, (event, id: string, code: number, message?: string) => {
    if (isOwner(event)) server?.close(id, code, message);
});

Settings.addChangeListener("arRPC", enabled => {
    if (!enabled) stop();
    else if (owner && !owner.isDestroyed() && !server) start();
});
