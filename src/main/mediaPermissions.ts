/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2023 Vendicated and Vencord contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { type Session, session, systemPreferences } from "electron";

import { AppEvents } from "./events";
import { isDiscordUrl } from "./utils/isDiscordUrl";

// Electron grants every permission by default. Restrict the default session and
// every account tab partition to Discord, including macOS mic/camera prompts.
export function registerMediaPermissionsHandler() {
    const onNewAccountSession = (ses: Session) => installPermissionHandler(ses);
    AppEvents.on("newAccountSession", onNewAccountSession);

    installPermissionHandler(session.defaultSession);
}

function installPermissionHandler(ses: Session) {
    // webContents is null for some checks (e.g. notifications and cross-origin subframes), so go by origin
    ses.setPermissionCheckHandler((_webContents, _permission, requestingOrigin, details) =>
        isDiscordUrl(details.embeddingOrigin ?? requestingOrigin)
    );

    ses.setPermissionRequestHandler(async (webContents, _permission, callback, details) => {
        // check the top level url so that frames embedded by Discord (e.g. YouTube) keep working
        if (!isDiscordUrl(webContents.getURL())) return callback(false);

        let granted = true;

        if (process.platform === "darwin" && "mediaTypes" in details) {
            if (details.mediaTypes?.includes("audio")) {
                granted &&= await systemPreferences.askForMediaAccess("microphone");
            }
            if (details.mediaTypes?.includes("video")) {
                granted &&= await systemPreferences.askForMediaAccess("camera");
            }
        }

        callback(granted);
    });
}
