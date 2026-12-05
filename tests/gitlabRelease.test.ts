/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Vendicated and Vesktop contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { expect, test } from "bun:test";

import { resolveTestcordAsarUrl, TESKTOP_UPDATE_URL, TESTCORD_RELEASE_API } from "../src/main/utils/gitlabRelease";

// Actual project-1 latest release links observed anonymously on 2026-12-05.
const buildsUrl =
    "https://git.testcord.dev/testcord-devs/testcord-builds/-/raw/578e2bff060c50d455b303bb498f4ab3f4b4e634/";
const release = {
    assets: {
        links: [
            { name: "desktop.asar", url: buildsUrl + "desktop.asar" },
            { name: "equibop.asar", url: buildsUrl + "equibop.asar", direct_asset_url: buildsUrl + "equibop.asar" }
        ]
    }
};

test("selects the TestCord Vesktop-compatible ASAR rather than the Discord patcher", () => {
    expect(resolveTestcordAsarUrl(release)).toBe(buildsUrl + "equibop.asar");
});

test("prefers a direct asset URL and falls back to the link URL", () => {
    expect(
        resolveTestcordAsarUrl({
            assets: { links: [{ name: "equibop.asar", direct_asset_url: buildsUrl + "equibop.asar", url: "unused" }] }
        })
    ).toBe(buildsUrl + "equibop.asar");
    expect(
        resolveTestcordAsarUrl({ assets: { links: [{ name: "equibop.asar", url: buildsUrl + "equibop.asar" }] } })
    ).toBe(buildsUrl + "equibop.asar");
});

test("rejects missing, duplicate, malformed or non-TestCord assets without an upstream fallback", () => {
    for (const response of [
        null,
        {},
        JSON.stringify(release),
        { assets: { links: {} } },
        { assets: { links: [null, {}] } },
        { assets: { links: [release.assets.links[0]] } }
    ]) {
        expect(() => resolveTestcordAsarUrl(response)).toThrow();
    }
    const asset = release.assets.links[1];
    expect(() => resolveTestcordAsarUrl({ assets: { links: [asset, asset] } })).toThrow();
    for (const url of [
        undefined,
        42,
        "invalid",
        "http://git.testcord.dev/equibop.asar",
        "https://github.com/Equicord/Equicord/releases/latest/download/equibop.asar",
        "https://git.testcord.dev.evil.example/equibop.asar",
        "https://user:secret@git.testcord.dev/equibop.asar"
    ]) {
        expect(() => resolveTestcordAsarUrl({ assets: { links: [{ name: "equibop.asar", url }] } })).toThrow();
    }
});

test("uses canonical GitLab mod API and shell updater downloads feed", () => {
    expect(TESTCORD_RELEASE_API).toBe("https://git.testcord.dev/api/v4/projects/1/releases/permalink/latest");
    expect(new URL("latest-linux.yml", TESKTOP_UPDATE_URL).href).toBe(
        "https://git.testcord.dev/testcord-devs/tesktop/-/releases/permalink/latest/downloads/latest-linux.yml"
    );
    expect(new URL("latest.yml", TESKTOP_UPDATE_URL).href).toBe(
        "https://git.testcord.dev/testcord-devs/tesktop/-/releases/permalink/latest/downloads/latest.yml"
    );
});
