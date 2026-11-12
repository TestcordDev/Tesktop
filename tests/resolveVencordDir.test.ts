/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Vendicated and Vesktop contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "fs";
import { tmpdir } from "os";
import { join } from "path";

import { describe, expect, test } from "bun:test";

import { resolveVencordDir } from "../src/main/utils/resolveVencordDir";

describe("resolveVencordDir", () => {
    test("does not resolve dist/desktop (patcher-only layout, not Vesktop-compatible)", () => {
        const root = mkdtempSync(join(tmpdir(), "testcord-"));
        try {
            mkdirSync(join(root, "dist", "desktop"), { recursive: true });
            writeFileSync(join(root, "dist", "desktop", "package.json"), "{}");
            writeFileSync(join(root, "dist", "desktop", "preload.js"), "");

            expect(resolveVencordDir(root)).toBeNull();
            expect(resolveVencordDir(root + "/")).toBeNull();
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    test("resolves a picked testktop dir and plain client dir", () => {
        const root = mkdtempSync(join(tmpdir(), "testcord-"));
        try {
            mkdirSync(join(root, "testktop"), { recursive: true });
            writeFileSync(join(root, "testktop", "main.js"), "");
            writeFileSync(join(root, "testktop", "preload.js"), "");

            expect(resolveVencordDir(root)).toBe(join(root, "testktop"));
            expect(resolveVencordDir(join(root, "testktop"))).toBe(join(root, "testktop"));
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });

    test("rejects dirs without a valid client build", () => {
        const root = mkdtempSync(join(tmpdir(), "testcord-"));
        try {
            // repo root with package.json but no preload.js must NOT match the dir itself
            writeFileSync(join(root, "package.json"), "{}");
            expect(resolveVencordDir(root)).toBeNull();
            expect(resolveVencordDir(join(root, "does-not-exist"))).toBeNull();
        } finally {
            rmSync(root, { recursive: true, force: true });
        }
    });
});
