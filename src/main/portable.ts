/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2026 Vendicated and Vesktop contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { existsSync, mkdirSync } from "fs";
import { dirname, join } from "path";

import { app } from "electron";

const tesktopDir = dirname(process.execPath);

export const PORTABLE =
    process.platform === "win32" &&
    !process.execPath.toLowerCase().endsWith("electron.exe") &&
    !existsSync(join(tesktopDir, "Uninstall Testktop.exe"));

if (PORTABLE) {
    const userData = join(tesktopDir, "Data");
    mkdirSync(userData, { recursive: true });
    app.setPath("userData", userData);
}
