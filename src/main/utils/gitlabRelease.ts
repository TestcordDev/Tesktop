/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Vendicated and Vesktop contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

export const TESTCORD_RELEASE_API = "https://git.testcord.dev/api/v4/projects/1/releases/permalink/latest";
export const TESKTOP_UPDATE_URL =
    "https://git.testcord.dev/testcord-devs/tesktop/-/releases/permalink/latest/downloads/";

export function resolveTestcordAsarUrl(release: unknown): string {
    const links = (release as { assets?: { links?: unknown } } | null)?.assets?.links;
    const assets = Array.isArray(links) ? links.filter(link => link?.name === "equibop.asar") : [];
    if (assets.length !== 1) throw new Error("TestCord release must contain exactly one equibop.asar");
    const url = assets[0].direct_asset_url || assets[0].url;
    if (typeof url !== "string") throw new Error("TestCord ASAR asset has no download URL");
    const parsed = new URL(url);
    if (parsed.origin !== "https://git.testcord.dev" || parsed.username || parsed.password) {
        throw new Error("TestCord ASAR download URL must use https://git.testcord.dev");
    }
    return url;
}
