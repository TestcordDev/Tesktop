import { expect, mock, test } from "bun:test";

mock.module("electron", () => ({ ipcMain: { on() {}, handle() {} } }));
mock.module("main/constants", () => ({ DISCORD_HOSTNAMES: ["discord.com", "canary.discord.com", "ptb.discord.com"] }));

const { validateSender } = await import("../src/main/utils/ipcWrappers");
const frame = (url: string) => ({ url }) as Parameters<typeof validateSender>[0];

test("static Tesktop views and HTTPS Discord frames can use IPC", () => {
    for (const url of [
        "testktop://static/views/first-launch.html",
        "testktop://static/views/updater/index.html",
        "tesktop://static/views/accountShell.html",
        "https://discord.com/app",
        "https://canary.discord.com/channels/@me"
    ])
        expect(() => validateSender(frame(url), "test")).not.toThrow();
});

test("IPC rejects missing frames, non-HTTPS Discord and foreign origins", () => {
    for (const url of ["http://discord.com/app", "https://discord.com.example/app", "https://example.com", "invalid"])
        expect(() => validateSender(frame(url), "test")).toThrow();
    expect(() => validateSender(null, "test")).toThrow();
});
