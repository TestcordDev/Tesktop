import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

test("startup preserves the TestCord updater's selected branch", () => {
    const source = readFileSync(new URL("../src/main/mainWindow.ts", import.meta.url), "utf8");
    const start = source.indexOf("export async function createWindows()");
    const end = source.indexOf('AppEvents.once("appLoaded"', start);
    const startup = source.slice(start, end);

    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    expect(startup).toContain("await ensureVencordFiles()");
    expect(startup).not.toContain("downloadVencordAsar");
    expect(startup).not.toContain('import("./utils/vencordLoader")');
});
