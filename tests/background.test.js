import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createBrowserMock, loadBackground } from "./helpers/load-background.js";
const { QAL_CONFIG } = require("../src/search-utils.js");
const { CONFIG_STORAGE_KEY, QAL_CONFIG_DEFAULTS } = require("../src/config-storage.js");
const manifest = require("../manifest.json");

// Runs `run`, lets pending promises settle and returns every rejection nobody handled.
// Vitest's own listener is detached meanwhile, so a leak is captured here instead of
// being reported (or silently ignored) by the runner.
// A vi.fn tracks the promises it returns and so handles their rejection itself:
// a plain function is the only way an unhandled rejection can reach the listener.
function rejectingSendMessage(error) {
  const calls = [];
  const send = (message) => {
    calls.push(message);
    return Promise.reject(error);
  };
  return { send, calls };
}

async function captureUnhandledRejections(run) {
  const saved = process.listeners("unhandledRejection");
  const seen = [];
  const capture = (reason) => seen.push(reason);
  saved.forEach((listener) => process.off("unhandledRejection", listener));
  process.on("unhandledRejection", capture);
  try {
    await run();
    await new Promise((resolve) => setTimeout(resolve, 20));
  } finally {
    process.off("unhandledRejection", capture);
    saved.forEach((listener) => process.on("unhandledRejection", listener));
  }
  return seen;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("background.js - command listener", () => {
  let browserMock;
  let commandListener;

  beforeEach(() => {
    browserMock = createBrowserMock();
    ({ commandListener } = loadBackground(browserMock));
  });

  it("sends toggle message to active tab on toggle-launcher command", async () => {
    const activeTab = { id: 42 };
    browserMock.tabs.query.mockResolvedValue([activeTab]);

    await commandListener("toggle-launcher");

    expect(browserMock.tabs.query).toHaveBeenCalledWith({
      active: true,
      currentWindow: true,
    });
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(42, {
      action: "toggle",
    });
  });

  it("ignores non-toggle commands", async () => {
    await commandListener("some-other-command");
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
  });

  it("retries once after injecting, then logs when the page cannot host the panel", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    browserMock.tabs.query.mockResolvedValue([{ id: 10 }]);
    browserMock.tabs.sendMessage.mockRejectedValue(
      new Error("Could not establish connection"),
    );

    await commandListener("toggle-launcher");

    expect(browserMock.tabs.executeScript).toHaveBeenCalledWith(10, {
      file: "content/launcher.js",
    });
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledTimes(2);
    expect(logSpy).toHaveBeenCalledWith(
      "Quick TAB Launcher: pagina non supportata",
      "Could not establish connection",
    );
  });

  it("does nothing when there is no active tab, and messages one when there is", async () => {
    browserMock.tabs.query.mockResolvedValue([]);
    await commandListener("toggle-launcher");
    expect(browserMock.tabs.sendMessage).not.toHaveBeenCalled();
    expect(browserMock.tabs.executeScript).not.toHaveBeenCalled();

    browserMock.tabs.query.mockResolvedValue([{ id: 3 }]);
    await commandListener("toggle-launcher");
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(3, { action: "toggle" });
  });
});

describe("background.js - browserAction click", () => {
  let browserMock;
  let browserActionListener;

  beforeEach(() => {
    browserMock = createBrowserMock();
    ({ browserActionListener } = loadBackground(browserMock));
  });

  it("sends toggle message to active tab on icon click", async () => {
    const activeTab = { id: 7 };
    browserMock.tabs.query.mockResolvedValue([activeTab]);

    await browserActionListener();

    expect(browserMock.tabs.query).toHaveBeenCalledWith({
      active: true,
      currentWindow: true,
    });
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(7, {
      action: "toggle",
    });
  });

  it("logs when the clicked page cannot host the panel", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    browserMock.tabs.query.mockResolvedValue([{ id: 5 }]);
    browserMock.tabs.sendMessage.mockRejectedValue(
      new Error("Could not establish connection"),
    );

    await browserActionListener();

    expect(browserMock.tabs.sendMessage).toHaveBeenCalledTimes(2);
    expect(logSpy).toHaveBeenCalledWith(
      "Quick TAB Launcher: pagina non supportata",
      "Could not establish connection",
    );
  });
});

describe("background.js - isPrivilegedUrl", () => {
  beforeEach(() => {
    const browserMock = createBrowserMock();
    loadBackground(browserMock);
  });

  it("returns true for about: URLs", () => {
    expect(globalThis.isPrivilegedUrl("about:config")).toBe(true);
    expect(globalThis.isPrivilegedUrl("about:blank")).toBe(true);
  });

  it("returns true for moz-extension: URLs", () => {
    expect(
      globalThis.isPrivilegedUrl("moz-extension://fake-id/page.html"),
    ).toBe(true);
  });

  it("returns true for file: URLs", () => {
    expect(globalThis.isPrivilegedUrl("file:///home/user/doc.html")).toBe(true);
  });

  it("returns true for chrome: URLs", () => {
    expect(globalThis.isPrivilegedUrl("chrome://newtab")).toBe(true);
  });

  it("returns true for resource: URLs", () => {
    expect(globalThis.isPrivilegedUrl("resource://gre/")).toBe(true);
  });

  it("returns true for data: URLs", () => {
    expect(globalThis.isPrivilegedUrl("data:text/html,<h1>Hi</h1>")).toBe(true);
  });

  it("returns false for https: URLs", () => {
    expect(globalThis.isPrivilegedUrl("https://example.com")).toBe(false);
  });

  it("returns false for http: URLs", () => {
    expect(globalThis.isPrivilegedUrl("http://localhost:3000")).toBe(false);
  });

  it("returns true for undefined", () => {
    expect(globalThis.isPrivilegedUrl(undefined)).toBe(true);
  });

  it("returns true for null", () => {
    expect(globalThis.isPrivilegedUrl(null)).toBe(true);
  });

  it("returns true for empty string", () => {
    expect(globalThis.isPrivilegedUrl("")).toBe(true);
  });
});

describe("background.js - updatePopupForTab", () => {
  let browserMock;

  beforeEach(() => {
    browserMock = createBrowserMock();
    loadBackground(browserMock);
  });

  it("sets popup to popup.html for privileged tab", async () => {
    browserMock.tabs.get.mockResolvedValue({ url: "about:config" });
    await globalThis.updatePopupForTab(1);
    expect(browserMock.browserAction.setPopup).toHaveBeenCalledWith({
      popup: "popup/popup.html",
    });
  });

  it("sets popup to empty string for normal tab", async () => {
    browserMock.tabs.get.mockResolvedValue({ url: "https://example.com" });
    await globalThis.updatePopupForTab(42);
    expect(browserMock.browserAction.setPopup).toHaveBeenCalledWith({
      popup: "",
    });
  });

  it("warns and leaves the popup untouched when the tab is gone", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const error = new Error("No such tab");
    browserMock.tabs.get.mockRejectedValue(error);

    await globalThis.updatePopupForTab(999);

    expect(warnSpy).toHaveBeenCalledWith("Quick TAB Launcher: popup update failed", error);
    expect(browserMock.browserAction.setPopup).not.toHaveBeenCalled();
  });
});

describe("background.js - onUpdated for non-active tab", () => {
  let browserMock;
  let tabUpdatedListener;

  beforeEach(() => {
    browserMock = createBrowserMock();
    ({ tabUpdatedListener } = loadBackground(browserMock));
  });

  it("does not call setPopup when updated tab is not the active tab", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 1 }]);

    await tabUpdatedListener(99, { url: "https://changed.com" });

    expect(browserMock.browserAction.setPopup).not.toHaveBeenCalled();
  });

  it("sets an empty popup when the active tab navigates to a normal page", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 42 }]);
    browserMock.tabs.get.mockResolvedValue({ url: "https://active.com" });

    await tabUpdatedListener(42, { url: "https://active.com" });

    await vi.waitFor(() =>
      expect(browserMock.browserAction.setPopup).toHaveBeenCalledWith({ popup: "" }),
    );
    expect(browserMock.tabs.get).toHaveBeenCalledWith(42);
  });

  it("ignores updates without a url change and queries the active tab only with one", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 42 }]);

    await tabUpdatedListener(42, { status: "complete" });
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
    expect(browserMock.tabs.get).not.toHaveBeenCalled();

    await tabUpdatedListener(42, { url: "https://active.com" });
    expect(browserMock.tabs.query).toHaveBeenCalledWith({ active: true, currentWindow: true });
  });
});

describe("background.js - storage.onChanged listener", () => {
  let browserMock;

  beforeEach(() => {
    browserMock = createBrowserMock();
  });

  afterEach(() => {
    Object.assign(QAL_CONFIG, QAL_CONFIG_DEFAULTS);
    delete globalThis.browser;
  });

  it("updates QAL_CONFIG when storage changes with config key", async () => {
    loadBackground(browserMock);
    await new Promise((r) => setTimeout(r, 0));

    const storageListener =
      browserMock.storage.onChanged.addListener.mock.calls[0][0];

    storageListener(
      { [CONFIG_STORAGE_KEY]: { newValue: { MAX_TAB_RESULTS: 20 } } },
      "local",
    );

    expect(QAL_CONFIG.MAX_TAB_RESULTS).toBe(20);
  });

  it("ignores storage changes from non-local area", async () => {
    loadBackground(browserMock);
    await new Promise((r) => setTimeout(r, 0));

    const original = QAL_CONFIG.MAX_TAB_RESULTS;
    const storageListener =
      browserMock.storage.onChanged.addListener.mock.calls[0][0];

    storageListener(
      { [CONFIG_STORAGE_KEY]: { newValue: { MAX_TAB_RESULTS: 99 } } },
      "sync",
    );

    expect(QAL_CONFIG.MAX_TAB_RESULTS).toBe(original);
  });

  it("ignores changes to other keys in the local area", async () => {
    loadBackground(browserMock);
    await new Promise((r) => setTimeout(r, 0));
    const storageListener =
      browserMock.storage.onChanged.addListener.mock.calls[0][0];

    storageListener({ someOtherKey: { newValue: { MAX_TAB_RESULTS: 99 } } }, "local");

    expect(QAL_CONFIG.MAX_TAB_RESULTS).toBe(QAL_CONFIG_DEFAULTS.MAX_TAB_RESULTS);
  });

  it("falls back to the defaults when the config entry is removed", async () => {
    loadBackground(browserMock);
    await new Promise((r) => setTimeout(r, 0));
    const storageListener =
      browserMock.storage.onChanged.addListener.mock.calls[0][0];
    storageListener(
      { [CONFIG_STORAGE_KEY]: { newValue: { MAX_TAB_RESULTS: 20 } } },
      "local",
    );
    expect(QAL_CONFIG.MAX_TAB_RESULTS).toBe(20);

    storageListener({ [CONFIG_STORAGE_KEY]: {} }, "local");

    expect(QAL_CONFIG.MAX_TAB_RESULTS).toBe(QAL_CONFIG_DEFAULTS.MAX_TAB_RESULTS);
  });
});

describe("background.js - tabs.onActivated callback", () => {
  let browserMock;
  let tabActivatedListener;

  beforeEach(() => {
    browserMock = createBrowserMock();
    ({ tabActivatedListener } = loadBackground(browserMock));
    browserMock.browserAction.setPopup.mockClear();
  });

  afterEach(() => {
    delete globalThis.browser;
  });

  it("calls updatePopupForTab on tab activation", async () => {
    browserMock.tabs.get.mockResolvedValueOnce({
      url: "https://normal.com",
      windowId: 1,
    });

    tabActivatedListener({ tabId: 42 });

    await vi.waitFor(() =>
      expect(browserMock.browserAction.setPopup).toHaveBeenCalledWith({
        popup: "",
      }),
    );
    expect(browserMock.tabs.get).toHaveBeenCalledWith(42);
  });
});

describe("background.js - shortcut on pages without the overlay (N1)", () => {
  let browserMock;
  let commandListener;
  let tabActivatedListener;

  beforeEach(() => {
    browserMock = createBrowserMock();
    ({ commandListener, tabActivatedListener } = loadBackground(browserMock));
  });

  it("opens the popup on a privileged tab instead of messaging it", async () => {
    browserMock.tabs.get.mockResolvedValue({ id: 5, url: "about:newtab" });
    await tabActivatedListener({ tabId: 5 });
    await vi.waitFor(() =>
      expect(browserMock.browserAction.setPopup).toHaveBeenCalled(),
    );

    await commandListener("toggle-launcher");

    expect(browserMock.browserAction.openPopup).toHaveBeenCalled();
    expect(browserMock.tabs.sendMessage).not.toHaveBeenCalled();
  });

  it("messages the content script on a normal tab", async () => {
    browserMock.tabs.get.mockResolvedValue({ id: 6, url: "https://a.com" });
    browserMock.tabs.query.mockResolvedValue([{ id: 6 }]);
    await tabActivatedListener({ tabId: 6 });
    await vi.waitFor(() =>
      expect(browserMock.browserAction.setPopup).toHaveBeenCalled(),
    );

    await commandListener("toggle-launcher");

    expect(browserMock.browserAction.openPopup).not.toHaveBeenCalled();
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(6, {
      action: "toggle",
    });
  });

  it("injects the launcher into tabs opened before install, then retries", async () => {
    browserMock.runtime.getManifest.mockReturnValue(manifest);
    browserMock.tabs.query.mockResolvedValue([{ id: 7 }]);
    browserMock.tabs.sendMessage
      .mockRejectedValueOnce(new Error("Receiving end does not exist"))
      .mockResolvedValueOnce(undefined);

    await commandListener("toggle-launcher");

    const injected = browserMock.tabs.executeScript.mock.calls.map(([tabId, details]) => [tabId, details.file]);
    expect(injected).toEqual(manifest.content_scripts[0].js.map((file) => [7, file]));
    expect(injected.map(([, file]) => file).indexOf("src/i18n.js")).toBeLessThan(
      injected.map(([, file]) => file).indexOf("content/launcher.js"),
    );
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledTimes(2);
    expect(browserMock.tabs.sendMessage).toHaveBeenLastCalledWith(7, { action: "toggle" });
  });

  it("does not inject when the content script answers", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 7 }]);
    await commandListener("toggle-launcher");
    expect(browserMock.tabs.executeScript).not.toHaveBeenCalled();
  });

  it("treats the add-ons site as a page without the overlay", () => {
    expect(globalThis.isPrivilegedUrl("https://addons.mozilla.org/it/")).toBe(
      true,
    );
    expect(globalThis.isPrivilegedUrl("https://mozilla.org/")).toBe(false);
  });
});

describe("background.js - toolbar title shows the shortcut (N2)", () => {
  it("sets the title with the current shortcut", async () => {
    const browserMock = createBrowserMock();
    loadBackground(browserMock);
    await vi.waitFor(() =>
      expect(browserMock.browserAction.setTitle).toHaveBeenCalledWith({
        title: "Quick Tab Launcher (Ctrl+Shift+Space)",
      }),
    );
  });

  it("falls back to the plain name when no shortcut is set", async () => {
    const browserMock = createBrowserMock();
    browserMock.commands.getAll.mockResolvedValue([
      { name: "toggle-launcher", shortcut: "" },
    ]);
    loadBackground(browserMock);
    await vi.waitFor(() =>
      expect(browserMock.browserAction.setTitle).toHaveBeenCalledWith({
        title: "Quick Tab Launcher",
      }),
    );
  });
});

describe("background.js - startup state", () => {
  it("points the popup at popup.html when the active tab is privileged at startup", async () => {
    const browserMock = createBrowserMock();
    browserMock.tabs.query.mockResolvedValue([{ id: 3 }]);
    browserMock.tabs.get.mockResolvedValue({ id: 3, url: "about:newtab" });

    loadBackground(browserMock);

    await vi.waitFor(() =>
      expect(browserMock.browserAction.setPopup).toHaveBeenCalledWith({
        popup: "popup/popup.html",
      }),
    );
    expect(browserMock.tabs.get).toHaveBeenCalledWith(3);
  });

  it("keeps the in-page popup empty when the active tab is a normal page at startup", async () => {
    const browserMock = createBrowserMock();
    browserMock.tabs.query.mockResolvedValue([{ id: 4 }]);
    browserMock.tabs.get.mockResolvedValue({ id: 4, url: "https://a.com" });

    loadBackground(browserMock);

    await vi.waitFor(() =>
      expect(browserMock.browserAction.setPopup).toHaveBeenCalledWith({ popup: "" }),
    );
  });

  it("does not look up any tab when there is no active tab at startup", async () => {
    const browserMock = createBrowserMock();

    let startupQueried = false;
    browserMock.tabs.query.mockImplementation(async () => {
      startupQueried = true;
      return [];
    });

    loadBackground(browserMock);
    expect(startupQueried).toBe(true);
    // Settle the startup promise chain so an unwanted tabs.get would have run.
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(browserMock.tabs.get).not.toHaveBeenCalled();
    expect(browserMock.browserAction.setPopup).not.toHaveBeenCalled();
  });

  it("warns and keeps the default title when the commands cannot be read", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const browserMock = createBrowserMock();
    const error = new Error("commands unavailable");
    browserMock.commands.getAll.mockRejectedValue(error);

    loadBackground(browserMock);

    await vi.waitFor(() =>
      expect(warnSpy).toHaveBeenCalledWith("Quick TAB Launcher: title update failed", error),
    );
    expect(browserMock.browserAction.setTitle).not.toHaveBeenCalled();
  });
});

describe("background.js - panel messages", () => {
  let browserMock;
  let messageListener;

  beforeEach(() => {
    browserMock = createBrowserMock();
    ({ messageListener } = loadBackground(browserMock));
  });

  it("open-options opens the settings page (S6)", () => {
    messageListener({ action: "open-options" }, { tab: { id: 1 } }, vi.fn());
    expect(browserMock.runtime.openOptionsPage).toHaveBeenCalled();
  });

  it("get-recent-tabs leaves out the tab the panel is open on (A2)", async () => {
    globalThis.getRecentTabs = vi.fn().mockResolvedValue({});
    const sendResponse = vi.fn();
    messageListener(
      { action: "get-recent-tabs" },
      { tab: { id: 42 } },
      sendResponse,
    );
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalled());
    expect(globalThis.getRecentTabs).toHaveBeenCalledWith(42);
    delete globalThis.getRecentTabs;
  });

  it("get-recent-tabs from the popup uses the active tab", async () => {
    globalThis.getRecentTabs = vi.fn().mockResolvedValue({});
    browserMock.tabs.query.mockResolvedValue([{ id: 8 }]);
    const sendResponse = vi.fn();
    messageListener({ action: "get-recent-tabs" }, {}, sendResponse);
    await vi.waitFor(() => expect(sendResponse).toHaveBeenCalled());
    expect(globalThis.getRecentTabs).toHaveBeenCalledWith(8);
    delete globalThis.getRecentTabs;
  });
});

describe("background.js - focus changes refresh the privileged flag (#2)", () => {
  it("re-reads the active tab of the newly focused window", async () => {
    const browserMock = createBrowserMock();
    loadBackground(browserMock);
    const onFocus =
      browserMock.windows.onFocusChanged.addListener.mock.calls[0][0];
    browserMock.tabs.query.mockResolvedValue([{ id: 9 }]);
    browserMock.tabs.get.mockResolvedValue({ id: 9, url: "about:newtab" });

    await onFocus(3);
    await vi.waitFor(() =>
      expect(browserMock.browserAction.setPopup).toHaveBeenCalledWith({
        popup: "popup/popup.html",
      }),
    );
    expect(browserMock.tabs.query).toHaveBeenCalledWith({
      active: true,
      windowId: 3,
    });
  });

  it("does not touch the popup when the focused window has no active tab", async () => {
    const browserMock = createBrowserMock();
    loadBackground(browserMock);
    const onFocus =
      browserMock.windows.onFocusChanged.addListener.mock.calls[0][0];
    browserMock.tabs.query.mockResolvedValue([]);

    await onFocus(3);

    expect(browserMock.tabs.query).toHaveBeenCalledWith({ active: true, windowId: 3 });
    expect(browserMock.tabs.get).not.toHaveBeenCalled();
    expect(browserMock.browserAction.setPopup).not.toHaveBeenCalled();
  });

  it("ignores focus leaving all Firefox windows", async () => {
    const browserMock = createBrowserMock();
    loadBackground(browserMock);
    const onFocus =
      browserMock.windows.onFocusChanged.addListener.mock.calls[0][0];
    await onFocus(-1);
    expect(browserMock.tabs.query).not.toHaveBeenCalled();
  });
});

describe("background.js - welcome page on first install (B1)", () => {
  function load() {
    const browserMock = createBrowserMock();
    browserMock.runtime.onInstalled = { addListener: vi.fn() };
    browserMock.runtime.getURL = vi.fn((p) => `moz-extension://id/${p}`);
    loadBackground(browserMock);
    const onInstalled =
      browserMock.runtime.onInstalled.addListener.mock.calls[0][0];
    return { browserMock, onInstalled };
  }

  it("opens the welcome page after a new install", async () => {
    const { browserMock, onInstalled } = load();
    await onInstalled({ reason: "install" });
    expect(browserMock.tabs.create).toHaveBeenCalledWith({
      url: "moz-extension://id/welcome/welcome.html",
    });
  });

  it("stays quiet on updates and browser updates", async () => {
    const { browserMock, onInstalled } = load();
    await onInstalled({ reason: "update" });
    await onInstalled({ reason: "browser_update" });
    expect(browserMock.tabs.create).not.toHaveBeenCalled();
  });

  it("still toggles the panel when nobody listens to the shortcut announcement (F21)", async () => {
    const browserMock = createBrowserMock();
    const announce = rejectingSendMessage(new Error("Receiving end does not exist"));
    browserMock.runtime.sendMessage = announce.send;
    const { commandListener } = loadBackground(browserMock);
    browserMock.tabs.query.mockResolvedValue([{ id: 1 }]);

    const unhandled = await captureUnhandledRejections(() =>
      commandListener("toggle-launcher"),
    );

    expect(unhandled).toEqual([]);
    expect(announce.calls).toEqual([{ action: "shortcut-used" }]);
    expect(browserMock.tabs.sendMessage).toHaveBeenCalledWith(1, { action: "toggle" });
  });

  it("the unhandled-rejection capture does see a real unhandled rejection", async () => {
    const boom = new Error("unhandled on purpose");

    const unhandled = await captureUnhandledRejections(async () => {
      Promise.reject(boom);
    });

    expect(unhandled).toEqual([boom]);
  });

  it("announces the shortcut and opens the popup on a privileged tab, even if nobody listens", async () => {
    const browserMock = createBrowserMock();
    const announce = rejectingSendMessage(new Error("Receiving end does not exist"));
    browserMock.runtime.sendMessage = announce.send;
    browserMock.tabs.get.mockResolvedValue({ id: 5, url: "about:newtab" });
    const { commandListener, tabActivatedListener } = loadBackground(browserMock);
    await tabActivatedListener({ tabId: 5 });

    const unhandled = await captureUnhandledRejections(() =>
      commandListener("toggle-launcher"),
    );

    expect(unhandled).toEqual([]);
    expect(browserMock.browserAction.openPopup).toHaveBeenCalledTimes(1);
    expect(announce.calls).toEqual([{ action: "shortcut-used" }]);
    expect(browserMock.tabs.sendMessage).not.toHaveBeenCalled();
  });

  it("logs and does not throw when the popup cannot be opened", async () => {
    const logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    const browserMock = createBrowserMock();
    browserMock.tabs.get.mockResolvedValue({ id: 5, url: "about:newtab" });
    browserMock.browserAction.openPopup.mockRejectedValue(new Error("not a user action"));
    const { commandListener, tabActivatedListener } = loadBackground(browserMock);
    await tabActivatedListener({ tabId: 5 });

    await commandListener("toggle-launcher");

    await vi.waitFor(() =>
      expect(logSpy).toHaveBeenCalledWith(
        "Quick TAB Launcher: popup non aperto",
        "not a user action",
      ),
    );
  });

  it("warns and does not throw when the welcome page cannot be opened", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { browserMock, onInstalled } = load();
    const error = new Error("tabs unavailable");
    browserMock.tabs.create.mockRejectedValue(error);

    await onInstalled({ reason: "install" });

    expect(warnSpy).toHaveBeenCalledWith("Quick TAB Launcher: welcome page not opened", error);
  });

  it("tells open extension pages that the shortcut was used", async () => {
    const browserMock = createBrowserMock();
    browserMock.runtime.onInstalled = { addListener: vi.fn() };
    browserMock.runtime.sendMessage = vi.fn().mockResolvedValue(undefined);
    const { commandListener } = loadBackground(browserMock);
    browserMock.tabs.query.mockResolvedValue([{ id: 1 }]);
    await commandListener("toggle-launcher");
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith({
      action: "shortcut-used",
    });
  });
});
