/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2025 Vendicated and Vesktop contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { existsSync } from "fs";

import { USER_AGENT } from "../constants";
import { State } from "../settings";
import { VENCORD_DIR } from "../vencordDir";
import { resolveTestcordAsarUrl, TESTCORD_RELEASE_API } from "./gitlabRelease";
import { downloadFile, fetchie } from "./http";
import { resolveVencordDir } from "./resolveVencordDir";

export async function downloadVencordAsar() {
    if (State.store.testcordDir) throw new Error("Cannot download TestCord into a custom directory");

    const headers = { "User-Agent": USER_AGENT };
    const response = await fetchie(
        TESTCORD_RELEASE_API,
        { headers: { ...headers, Accept: "application/json" } },
        { retryOnNetworkError: true }
    );
    const url = resolveTestcordAsarUrl(await response.json());
    console.log(`[Tesktop] Downloading TestCord from ${url} ...`);
    await downloadFile(url, VENCORD_DIR, { headers }, { retryOnNetworkError: true });
    console.log("[Tesktop] Downloaded TestCord");
}

export function isValidVencordInstall(dir: string) {
    return resolveVencordDir(dir) !== null;
}

export async function ensureVencordFiles() {
    // Never write downloaded asars into a user-picked directory — if it holds no
    // valid client build, run without mods rather than clobbering their repo.
    if (State.store.testcordDir) {
        if (!existsSync(VENCORD_DIR)) {
            console.error(
                `[Tesktop] Custom Testcord directory "${State.store.testcordDir}" has no valid Testcord build (no dist/desktop, equibop or testktop layout). Starting without mods.`
            );
        }
        return;
    }

    if (existsSync(VENCORD_DIR)) return;

    try {
        await downloadVencordAsar();
    } catch (e) {
        console.error(
            "[Tesktop] Failed to download TestCord ASAR from GitLab; app will start without mods. You can use --repair to retry:",
            e
        );
        // Do not throw — let app continue; user can repair later
        // Clean up partial file if exists
        try {
            const { unlinkSync } = await import("fs");
            if (existsSync(VENCORD_DIR)) unlinkSync(VENCORD_DIR);
        } catch {}
    }
}
