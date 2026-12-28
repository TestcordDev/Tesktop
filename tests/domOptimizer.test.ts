import { expect, test } from "bun:test";
import { runInNewContext } from "node:vm";

import { buildSync } from "esbuild";
import { Window } from "happy-dom";

test("the DOM optimizer detaches GIF previews before Discord reuses them", () => {
    const win = new Window();
    const { document, Element } = win;
    const original = Object.getOwnPropertyDescriptor(Element.prototype, "removeChild");
    const timers: (() => void)[] = [];
    const { outputFiles } = buildSync({
        entryPoints: [new URL("../src/renderer/patches/goofcordPatches.ts", import.meta.url).pathname],
        bundle: true,
        write: false,
        external: ["@equicord/types/utils"],
        globalName: "patches"
    });

    try {
        runInNewContext(`${outputFiles[0].text}\npatches.initDomOptimizer();`, {
            window: win,
            Element,
            require: () => ({
                Logger: class {
                    log() {}
                }
            }),
            setTimeout: (fn: () => void) => timers.push(fn)
        });

        const tile = document.createElement("div");
        const preview = document.createElement("video");
        preview.className = "gif_abc123";
        tile.appendChild(preview);
        expect(tile.removeChild(preview)).toBe(preview);
        expect(preview.parentNode === null).toBe(true);

        // The picker can take the same video back out of the pool in the same render.
        tile.appendChild(preview);
        for (const callback of timers) callback();
        expect(tile.firstChild === preview).toBe(true);
    } finally {
        if (original) Object.defineProperty(Element.prototype, "removeChild", original);
        else Reflect.deleteProperty(Element.prototype, "removeChild");
        win.close();
    }
});
