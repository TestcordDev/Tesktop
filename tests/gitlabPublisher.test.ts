import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";

test("GitLab release assets register download paths used by the generic updater", () => {
    const source = readFileSync(new URL("../scripts/gitlab_release.py", import.meta.url), "utf8");
    expect(source).toContain('"direct_asset_path": "/" + name');
    expect(source).not.toContain('"direct_asset_url": raw + name');
    expect(source).toContain("BUILDS_PUSH_REPO");
    expect(source).toContain('f"Host: {urllib.parse.urlsplit(BUILDS).netloc}"');
});
