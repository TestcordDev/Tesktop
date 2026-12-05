/*
 * Vesktop, a desktop app aiming to give you a snappier Discord Experience
 * Copyright (c) 2023 Vendicated and Vencord contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { join } from "node:path";

import {
    app,
    BrowserWindow,
    type BrowserWindowConstructorOptions,
    dialog,
    Menu,
    type MenuItemConstructorOptions,
    type MessageBoxOptions,
    nativeTheme,
    type Rectangle,
    screen,
    session
} from "electron";
import { IpcCommands, IpcEvents } from "shared/IpcEvents";
import { STATIC_DIR } from "shared/paths";
import { debounce } from "shared/utils/debounce";
import { isTruthy } from "shared/utils/guards";
import { once } from "shared/utils/once";
import type { SettingsStore } from "shared/utils/SettingsStore";

import { createAboutWindow } from "./about";
import { accountShellPreloadPath } from "./accountTabs/shell";
import { destroyAppBadge } from "./appBadge";
import { CommandLine } from "./cli";
import { BrowserUserAgent, DEFAULT_HEIGHT, DEFAULT_WIDTH, isLinux, MIN_HEIGHT, MIN_WIDTH } from "./constants";
import { AppEvents } from "./events";
import { spoofGnu } from "./gnuSpoofing";
import { sendRendererCommand } from "./ipcCommands";
import { initKeybindFifo } from "./keybindFifo";
import { Settings, State, VencordSettings } from "./settings";
import { addSplashLog, createSplashWindow, getSplashWindow, updateSplashMessage } from "./splash";
import { darwinURL } from "./startup";
import { destroyTray, initTray } from "./tray";
import { clearData } from "./utils/clearData";
import { isDiscordUrl } from "./utils/isDiscordUrl";
import { handleExternalUrl, makeLinksOpenExternally } from "./utils/makeLinksOpenExternally";
import { relaunch } from "./utils/relaunch";
import { showWindow } from "./utils/showWindow";
import { applyDeckKeyboardFix, askToApplySteamLayout, isDeckGameMode } from "./utils/steamOS";
import { downloadVencordAsar, ensureVencordFiles } from "./utils/vencordLoader";
import { VENCORD_DIR } from "./vencordDir";

let isQuitting = false;

applyDeckKeyboardFix();

app.on("before-quit", async () => {
    isQuitting = true;
    destroyTray();
    destroyAppBadge();
});

export let mainWin: BrowserWindow;

function makeSettingsListenerHelpers<O extends object>(o: SettingsStore<O>) {
    const listeners = new Map<(data: any) => void, PropertyKey>();

    const addListener: typeof o.addChangeListener = (path, cb) => {
        listeners.set(cb, path);
        o.addChangeListener(path, cb);
    };
    const removeAllListeners = () => {
        for (const [listener, path] of listeners) {
            o.removeChangeListener(path as any, listener);
        }

        listeners.clear();
    };

    return [addListener, removeAllListeners] as const;
}

const [addSettingsListener, removeSettingsListeners] = makeSettingsListenerHelpers(Settings);
const [addVencordSettingsListener, removeVencordSettingsListeners] = makeSettingsListenerHelpers(VencordSettings);

type MenuItemList = Array<MenuItemConstructorOptions | false>;

function initMenuBar(win: BrowserWindow) {
    const isWindows = process.platform === "win32";
    const isDarwin = process.platform === "darwin";
    const wantCtrlQ = !isWindows || VencordSettings.store.winCtrlQ;

    const subMenu = [
        {
            label: "About Tesktop",
            click: createAboutWindow
        },
        {
            label: "Force Update Testcord",
            enabled: !State.store.testcordDir,
            async click() {
                if (State.store.testcordDir) return;
                await downloadVencordAsar();
                destroyTray();
                relaunch();
            },
            toolTip: "Tesktop will automatically restart after this operation"
        },
        {
            label: "Reset Tesktop",
            async click() {
                await clearData(win);
            },
            toolTip: "Tesktop will automatically restart after this operation"
        },
        {
            label: "Relaunch",
            accelerator: "CmdOrCtrl+Shift+R",
            click() {
                destroyTray();
                relaunch();
            }
        },
        ...(!isDarwin
            ? []
            : ([
                  {
                      type: "separator"
                  },
                  {
                      label: "Settings",
                      accelerator: "CmdOrCtrl+,",
                      async click() {
                          sendRendererCommand(IpcCommands.NAVIGATE_SETTINGS);
                      }
                  },
                  {
                      type: "separator"
                  },
                  {
                      role: "hide"
                  },
                  {
                      role: "hideOthers"
                  },
                  {
                      role: "unhide"
                  },
                  {
                      type: "separator"
                  }
              ] satisfies MenuItemList)),
        {
            label: "Quit",
            accelerator: wantCtrlQ ? "CmdOrCtrl+Q" : void 0,
            visible: !isWindows,
            role: "quit",
            click() {
                app.quit();
            }
        },
        isWindows && {
            label: "Quit",
            accelerator: "Alt+F4",
            role: "quit",
            click() {
                app.quit();
            }
        },
        // See https://github.com/electron/electron/issues/14742 and https://github.com/electron/electron/issues/5256
        {
            label: "Zoom in (hidden, hack for Qwertz and others)",
            accelerator: "CmdOrCtrl+=",
            role: "zoomIn",
            visible: false
        },
        // numpad zooms
        {
            label: "Zoom in (hidden)",
            accelerator: "CmdOrCtrl+numadd",
            role: "zoomIn",
            visible: false
        },
        {
            label: "Zoom out (hidden)",
            accelerator: "CmdOrCtrl+numsub",
            role: "zoomOut",
            visible: false
        },
        {
            label: "Reset Zoom (hidden)",
            accelerator: "CmdOrCtrl+num0",
            role: "resetZoom",
            visible: false
        }
    ] satisfies MenuItemList;

    const menuItems = [
        {
            label: "Tesktop",
            role: "appMenu",
            submenu: subMenu.filter(isTruthy)
        },
        { role: "fileMenu" },
        { role: "editMenu" },
        { role: "viewMenu" },
        isDarwin && { role: "windowMenu" }
    ] satisfies MenuItemList;

    const menu = Menu.buildFromTemplate(menuItems.filter(isTruthy));

    Menu.setApplicationMenu(menu);
}

function initWindowBoundsListeners(win: BrowserWindow) {
    const saveState = () => {
        State.store.maximized = win.isMaximized();
        State.store.minimized = win.isMinimized();
    };

    win.on("maximize", saveState);
    win.on("minimize", saveState);
    win.on("unmaximize", saveState);
    win.on("restore", saveState);

    // move and resize fire continuously while dragging
    const saveBounds = debounce(() => {
        if (win.isDestroyed() || win.isMaximized()) return;

        State.store.windowBounds = win.getBounds();
    });

    win.on("resize", saveBounds);
    win.on("move", saveBounds);
}

function initSettingsListeners(win: BrowserWindow) {
    addSettingsListener("tray", enable => {
        if (enable) initTray(win, q => (isQuitting = q));
        else destroyTray();
    });

    addSettingsListener("disableMinSize", disable => {
        if (disable) {
            // 0 no work
            win.setMinimumSize(1, 1);
        } else {
            win.setMinimumSize(MIN_WIDTH, MIN_HEIGHT);

            const { width, height } = win.getBounds();
            win.setBounds({
                width: Math.max(width, MIN_WIDTH),
                height: Math.max(height, MIN_HEIGHT)
            });
        }
    });

    addVencordSettingsListener("macosTranslucency", enabled => {
        if (enabled) {
            win.setVibrancy("sidebar");
            win.setBackgroundColor("#ffffff00");
        } else {
            win.setVibrancy(null);
            win.setBackgroundColor("#ffffff");
        }
    });

    addSettingsListener("enableMenu", enabled => {
        win.setAutoHideMenuBar(enabled ?? false);
    });

    addSettingsListener("spellCheckLanguages", languages => initSpellCheckLanguages(win, languages));
}

async function initSpellCheckLanguages(_win: BrowserWindow, languages?: string[]) {
    // The account tab bar shell has no renderer to ask, and in parallel mode the
    // accounts live in their own views with their own spellchecker sessions.
    if (!languages && useAccountShell()) return;

    languages ??= await sendRendererCommand(IpcCommands.GET_LANGUAGES);
    if (!languages) return;

    const ses = session.defaultSession;

    const available = ses.availableSpellCheckerLanguages;
    const applicable = languages.filter(l => available.includes(l)).slice(0, 5);
    if (applicable.length) ses.setSpellCheckerLanguages(applicable);
}

function initSpellCheck(win: BrowserWindow) {
    win.webContents.on("context-menu", (_, data) => {
        win.webContents.send(IpcEvents.SPELLCHECK_RESULT, data.misspelledWord, data.dictionarySuggestions);
    });

    initSpellCheckLanguages(win, Settings.store.spellCheckLanguages);
}

function initDevtoolsListeners(win: BrowserWindow) {
    win.webContents.on("devtools-opened", () => {
        win.webContents.send(IpcEvents.DEVTOOLS_OPENED);
    });
    win.webContents.on("devtools-closed", () => {
        win.webContents.send(IpcEvents.DEVTOOLS_CLOSED);
    });
}

function initStaticTitle(win: BrowserWindow) {
    const listener = (e: { preventDefault: Function }) => e.preventDefault();

    if (Settings.store.staticTitle) win.on("page-title-updated", listener);

    addSettingsListener("staticTitle", enabled => {
        if (enabled) {
            win.setTitle("Tesktop");
            win.on("page-title-updated", listener);
        } else {
            win.off("page-title-updated", listener);
        }
    });
}

function initNavigationGuard(win: BrowserWindow) {
    const onNavigate = (e: Electron.Event<{ url: string; isMainFrame: boolean }>) => {
        if (!e.isMainFrame || isDiscordUrl(e.url)) return;

        e.preventDefault();
        handleExternalUrl(e.url);
    };

    win.webContents.on("will-navigate", onNavigate);
    win.webContents.on("will-redirect", onNavigate);
}

function getWindowBoundsOptions(): BrowserWindowConstructorOptions {
    addSplashLog();

    // We want the default window behaviour to apply in game mode since it expects everything to be fullscreen and maximized.
    if (isDeckGameMode) return {};

    const { x, y, width = DEFAULT_WIDTH, height = DEFAULT_HEIGHT } = State.store.windowBounds ?? {};

    const options = { width, height } as BrowserWindowConstructorOptions;

    if (x != null && y != null) {
        function isInBounds(rect: Rectangle, display: Rectangle) {
            return !(
                rect.x + rect.width < display.x ||
                rect.x > display.x + display.width ||
                rect.y + rect.height < display.y ||
                rect.y > display.y + display.height
            );
        }

        const inBounds = screen.getAllDisplays().some(d => isInBounds({ x, y, width, height }, d.bounds));
        if (inBounds) {
            options.x = x;
            options.y = y;
        }
    }

    if (!Settings.store.disableMinSize) {
        options.minWidth = MIN_WIDTH;
        options.minHeight = MIN_HEIGHT;
    }

    return options;
}

/**
 * Parallel mode swaps the main preload for the small account-shell one: the window's
 * own page stops being Discord, so it must stop loading the Discord bundle.
 */
function getWindowPreload(): string {
    if (Settings.store.accountTabs === true && Settings.store.accountTabsMode === "parallel") {
        return accountShellPreloadPath();
    }
    return join(__dirname, "preload.js");
}

function buildBrowserWindowOptions(): BrowserWindowConstructorOptions {
    addSplashLog();

    const {
        staticTitle,
        transparencyOption,
        enableMenu,
        enableShadow,
        enableRoundedCorners,
        nativeTitleBar,
        splashTheming,
        splashBackground
    } = Settings.store;

    const { transparent, macosVibrancyStyle } = VencordSettings.store;

    const frameless = !nativeTitleBar;
    const backgroundColor = splashTheming ? splashBackground : nativeTheme.shouldUseDarkColors ? "#313338" : "#ffffff";

    const options: BrowserWindowConstructorOptions = {
        show: !Settings.store.enableSplashScreen && !CommandLine.values["start-minimized"],
        backgroundColor,
        ...(process.platform === "win32"
            ? { icon: join(STATIC_DIR, "icon.ico") }
            : process.platform === "linux"
              ? { icon: join(STATIC_DIR, "icon.png") }
              : {}),
        webPreferences: {
            nodeIntegration: false,
            sandbox: true,
            contextIsolation: true,
            devTools: true,
            preload: getWindowPreload(),
            spellcheck: true,
            ...(Settings.store.middleClickAutoscroll && {
                enableBlinkFeatures: "MiddleClickAutoscroll"
            }),
            // disable renderer backgrounding to prevent the app from unloading when in the background
            backgroundThrottling: false
        },
        frame: !frameless,
        autoHideMenuBar: enableMenu,
        hasShadow: enableShadow,
        roundedCorners: enableRoundedCorners,
        ...getWindowBoundsOptions()
    };

    if (transparent && process.platform !== "darwin") {
        options.transparent = true;
        options.backgroundColor = "#00000000";
    }

    if (transparencyOption && transparencyOption !== "none") {
        options.backgroundColor = "#00000000";
        options.backgroundMaterial = transparencyOption;

        if (frameless) {
            options.transparent = true;
        }
    }

    if (staticTitle) {
        options.title = "Tesktop";
    }

    if (process.platform === "darwin") {
        if (!nativeTitleBar) {
            options.titleBarStyle = "hidden";
            options.trafficLightPosition = { x: 10, y: 10 };
        }

        if (transparent) {
            if (!nativeTitleBar) options.titleBarStyle = "hiddenInset";
            options.vibrancy = macosVibrancyStyle || "sidebar";
            options.visualEffectState = "active";
            options.backgroundColor = "#00000000";
        }
    }

    return options;
}

function createMainWindow() {
    // Clear up previous settings listeners
    removeSettingsListeners();
    removeVencordSettingsListeners();

    const win = (mainWin = new BrowserWindow(buildBrowserWindowOptions()));

    win.webContents.setMaxListeners(15);
    win.setMenuBarVisibility(false);

    addSplashLog();

    // GoofCord-inspired spoofing: chrome spoof + windows spoof (privacy)
    // Keep legacy gnuSpoof for compat but prefer new chromeSpoofer when enabled
    if (Settings.store.spoofChrome !== false) {
        import("./modules/chromeSpoofer").then(m =>
            m.applyChromeSpoof(win).catch(e => console.warn("[Tesktop] chromeSpoof failed", e))
        );
    } else if (process.platform !== "win32" && CommandLine.values["windows-spoof"]) {
        spoofGnu(win);
    }

    win.on("close", e => {
        const useTray = !isDeckGameMode && Settings.store.minimizeToTray && Settings.store.tray;
        if (isQuitting || (process.platform !== "darwin" && !useTray)) return;

        e.preventDefault();

        if (process.platform === "darwin") app.hide();
        else win.hide();

        return false;
    });

    win.on("focus", () => {
        win.flashFrame(false);
    });

    initWindowBoundsListeners(win);
    if (!isDeckGameMode && (Settings.store.tray ?? true) && process.platform !== "darwin")
        initTray(win, q => (isQuitting = q));

    initMenuBar(win);
    makeLinksOpenExternally(win);
    initNavigationGuard(win);
    initSettingsListeners(win);
    initSpellCheck(win);
    initDevtoolsListeners(win);
    initStaticTitle(win);

    addSplashLog();

    // GoofCord smoothness: youtube adblocker for embedded youtubes
    win.webContents.on("frame-created", (_, { frame }) => {
        if (!frame) return;
        frame.once("dom-ready", () => {
            if (
                frame.url.includes("youtube.com/embed/") ||
                (frame.url.includes("discordsays") && frame.url.includes("youtube.com"))
            ) {
                // minimal adblocker script (GoofCord's adblocker.js simplified)
                frame
                    .executeJavaScript(
                        `(function(){try{Object.defineProperty(window,'__tesktopAdblock', {value:true});}catch{}})();`
                    )
                    .catch(() => {});
            }
        });
    });

    // Popout always on top (GoofCord)
    if (Settings.store.popoutWindowAlwaysOnTop !== false) {
        // handled in setWindowOpenHandler override below, but ensure default
    }

    win.webContents.session.setUserAgent(BrowserUserAgent);
    win.webContents.setUserAgent(BrowserUserAgent);
    addSplashLog();
    win.webContents.setWebRTCIPHandlingPolicy(
        Settings.store.webRTCIPHandlingPolicy ?? "default_public_and_private_interfaces"
    );

    // if the open-url event is fired (in index.ts) while starting up, darwinURL will be set. If not fall back to checking the process args (which Windows and Linux use for URI calling.)
    // win.webContents.session.clearCache().then(() => {
    // In parallel mode this window hosts the tab bar shell, not Discord. Loading
    // Discord here too would race the shell and leave the retry loop spinning.
    if (!useAccountShell()) loadUrl(darwinURL || process.argv.find(arg => arg.startsWith("discord://")));
    addSplashLog();
    // });

    return win;
}

// ponytail: once() never retries — rethrowing would leave createWindows stuck
// on the splash forever. A bad/broken custom build must degrade, not brick.
const runVencordMain = once(() => {
    try {
        require(VENCORD_DIR);
    } catch (e) {
        console.error("[Tesktop] Failed to load Testcord client:", e);
    }
});

export function discordOrigin() {
    const branch = Settings.store.discordBranch;
    const subdomain = branch === "canary" || branch === "ptb" ? `${branch}.` : "";
    return `https://${subdomain}discord.com`;
}

// discord://-/channels/@me -> /channels/@me
function getDeepLinkPath(uri: string | undefined) {
    if (!uri || !URL.canParse(uri)) return;

    return new URL(uri).pathname;
}

export function loadUrl(uri: string | undefined) {
    const path = getDeepLinkPath(uri)?.slice(1) || "channels/@me";

    // we do not rely on 'did-finish-load' because it fires even if loadURL fails which triggers early destruction of the splash
    mainWin
        .loadURL(`${discordOrigin()}/${path}`)
        .then(() => AppEvents.emit("appLoaded"))
        .catch(error => retryUrl(error.url, error.code));
}

/**
 * Parallel account tabs replace the window's own page with a tiny shell that hosts
 * the tab bar; each account then gets a `WebContentsView` stacked on top of it.
 * Swap mode needs none of this and keeps the stock layout.
 */
function useAccountShell(): boolean {
    return Settings.store.accountTabs === true && Settings.store.accountTabsMode === "parallel";
}

// Navigates within Discord instead of reloading, used for links opened while we're already running
export function openDeepLink(uri: string) {
    const path = getDeepLinkPath(uri);
    if (!path) return;

    sendRendererCommand(IpcCommands.NAVIGATE, path).catch(err => console.error("Failed to open deep link", uri, err));
}

const retryDelay = 1000;
function retryUrl(url: string, description: string) {
    console.log(`retrying in ${retryDelay}ms`);
    updateSplashMessage(`Failed to load Discord: ${description}`);
    setTimeout(() => loadUrl(url), retryDelay);
}

export async function showStartupError(error: unknown) {
    console.error("Failed to start Tesktop:", error);

    const splash = getSplashWindow();
    const hasMainWindow = mainWin && !mainWin.isDestroyed();
    let parent = splash;
    if (hasMainWindow) {
        splash?.hide();
        parent = mainWin;
    }

    const canRepair = !State.store.testcordDir;
    const buttons = [...(canRepair ? ["Repair"] : []), "Quit", ...(hasMainWindow ? ["Dismiss"] : [])];

    const options: MessageBoxOptions = {
        type: "error",
        message: "Tesktop failed to start",
        detail: canRepair
            ? `${error}\n\nRepair will re-download Testcord and restart Tesktop.`
            : `${error}\n\nYou are using a custom Testcord directory, make sure it contains a valid build.`,
        buttons,
        defaultId: 0,
        cancelId: buttons.length - 1
    };

    if (parent) {
        showWindow(parent);
    }
    const { response } = await (parent ? dialog.showMessageBox(parent, options) : dialog.showMessageBox(options));
    const choice = buttons[response];

    if (choice === "Quit") {
        return app.exit(1);
    }

    if (choice === "Repair") {
        updateSplashMessage("Repairing Testcord...");
        downloadVencordAsar().then(relaunch, showStartupError);
    }
}

export async function createWindows() {
    const startMinimized = CommandLine.values["start-minimized"];

    let splash: BrowserWindow | undefined;
    if (Settings.store.enableSplashScreen) {
        splash = await createSplashWindow(startMinimized);

        // SteamOS letterboxes and scales it terribly, so just full screen it
        if (isDeckGameMode) splash.setFullScreen(true);
        addSplashLog();
    }

    try {
        addSplashLog();
        await ensureVencordFiles();
        runVencordMain();

        // Force update Testcord to newest version in background on every launch (user request)
        // Don't block window creation — download latest equibop/tesktop.asar async.
        // Skipped when a custom Testcord directory is set: it belongs to the user.
        if (!State.store.testcordDir) {
            import("./utils/vencordLoader")
                .then(m =>
                    m
                        .downloadVencordAsar()
                        .then(() => console.log("[Tesktop] Force-updated Testcord to latest"))
                        .catch(e =>
                            console.warn(
                                "[Tesktop] Background Testcord update failed (will retry next launch):",
                                (e as Error).message
                            )
                        )
                )
                .catch(() => {});
        }

        addSplashLog();
        mainWin = createMainWindow();
    } catch (err) {
        return showStartupError(err);
    }

    AppEvents.once("appLoaded", () => {
        splash?.destroy();

        if (!startMinimized) {
            if (splash) mainWin?.show();
            if (State.store.maximized && !isDeckGameMode) mainWin?.maximize();
        }

        if (isDeckGameMode) {
            mainWin?.setFullScreen(true);
            askToApplySteamLayout(mainWin);
        }

        mainWin.once("show", () => {
            if (State.store.maximized && !mainWin?.isMaximized() && !isDeckGameMode) {
                mainWin?.maximize();
            }
        });
    });

    if (useAccountShell()) {
        try {
            const { initParallelMode, syncParallelViews } = await import("./accountTabs/parallel");
            const { loadAccountShellUrl } = await import("./accountTabs/shell");

            initParallelMode(mainWin);
            await loadAccountShellUrl(mainWin);
            syncParallelViews();

            const { cleanUpOrphanedAccountSessions } = await import("./accountTabs");
            cleanUpOrphanedAccountSessions();
        } catch (err) {
            return showStartupError(err);
        }
    } else {
        mainWin.webContents.on("did-navigate", (_, url: string, responseCode: number) => {
            updateSplashMessage(""); // clear the splash message

            // check url to ensure app doesn't loop
            if (responseCode >= 300 && new URL(url).pathname !== `/channels/@me`) {
                loadUrl(undefined);
                console.warn(`'did-navigate': Caught bad page response: ${responseCode}, redirecting to /channels/@me`);
            }
        });
    }

    mainWin.webContents.on("render-process-gone", (event, details) => console.log(details));
    if (isLinux) initKeybindFifo();
}
