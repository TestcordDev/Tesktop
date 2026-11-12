/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Vendicated and Vesktop contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { existsSync } from "fs";
import { join } from "path";

// Layouts a user-picked directory may have: the dir itself, a "testktop"
// Vencord-layout dir (main.js + preload.js), or a repo root with one inside.
const CANDIDATES = ["", "testktop", "desktop", "dist/equibop", "equibop"];

// A client dir needs both files: require() uses main.js, the IPC preload path
// reads preload.js. dist/desktop (package.json main: patcher.js) is NOT a
// Vencord/Vesktop-layout dir — its patcher expects to run from inside Discord's
// own app.asar neighborhood, so Vesktop must never require it directly.
function isClientDir(dir: string) {
    return existsSync(join(dir, "preload.js")) && existsSync(join(dir, "main.js"));
}

export function resolveVencordDir(dir: string): string | null {
    const normalized = dir.replace(/\/+$/, "");
    for (const candidate of CANDIDATES) {
        const full = candidate ? join(normalized, candidate) : normalized;
        if (isClientDir(full)) return full;
    }
    return null;
}
