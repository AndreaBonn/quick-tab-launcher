import { describe, it, expect, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { scriptsFor } from "./helpers/load-scripts.js";
import {
  createBrowserMock,
  settle,
  press,
  type,
} from "./helpers/load-launcher.js";

const POPUP_HTML = fs.readFileSync(
  path.join(__dirname, "../popup/popup.html"),
  "utf8",
);
const SCRIPTS = scriptsFor("popup");
const POPUP_ENTRY = SCRIPTS.at(-1);

const SEARCH_TABS = () => ({
  tabs: [
    { id: 1, title: "GH a", url: "https://github.com/a" },
    { id: 2, title: "SO", url: "https://stackoverflow.com/q" },
    { id: 3, title: "GH b", url: "https://github.com/b" },
  ],
  bookmarks: [],
  history: [],
});

const bodyRegistrations = [];

async function openPopup(replies = {}, configureBrowser = () => {}) {
  const body = POPUP_HTML.slice(
    POPUP_HTML.indexOf("<body"),
    POPUP_HTML.indexOf("<script"),
  ).replace(/<body[^>]*>/, "");
  document.body.className = "qal-popup";
  document.body.innerHTML = body;
  const browserMock = createBrowserMock(replies);
  configureBrowser(browserMock);
  browserMock.runtime.openOptionsPage = vi.fn();
  globalThis.browser = browserMock;
  for (const modulePath of SCRIPTS.slice(0, -1)) {
    Object.assign(globalThis, require(modulePath));
  }
  globalThis.setLocaleFromStorage("it");
  window.close = vi.fn();
  delete require.cache[require.resolve(POPUP_ENTRY)];
  // Each popup instance registers on document and document.body: drop them so
  // an earlier test's instance never acts on this test's DOM.
  const documentRegistrations = vi.spyOn(document, "addEventListener");
  const bodySpy = vi.spyOn(document.body, "addEventListener");
  try {
    require(POPUP_ENTRY);
    document.dispatchEvent(new Event("DOMContentLoaded"));
    await settle();
  } finally {
    for (const [event, listener] of documentRegistrations.mock.calls) {
      if (event === "DOMContentLoaded") document.removeEventListener(event, listener);
    }
    bodyRegistrations.push(...bodySpy.mock.calls);
    documentRegistrations.mockRestore();
    bodySpy.mockRestore();
  }
  return { browserMock, input: document.querySelector(".qal-input") };
}

function sent(browserMock) {
  return browserMock.runtime.sendMessage.mock.calls.map(([m]) => m);
}

function sentOf(browserMock, action) {
  return sent(browserMock).filter((m) => m.action === action);
}

afterEach(() => {
  for (const [event, listener] of bodyRegistrations.splice(0)) {
    document.body.removeEventListener(event, listener);
  }
  document.body.innerHTML = "";
  globalThis.QAL_CONFIG.ENABLE_FULLTEXT_SEARCH =
    globalThis.QAL_CONFIG_DEFAULTS.ENABLE_FULLTEXT_SEARCH;
  delete globalThis.browser;
});

describe("popup - same tools as the overlay (N3)", () => {
  it.each([
    ["config", "config load failed"],
    ["get-active-tab-state", "tab state unavailable"],
    ["get-web-search-state", "web search state unavailable"],
    ["get-recent-tabs", "recent tabs unavailable"],
  ])("warns on %s failure and keeps search and navigation working", async (action, warning) => {
    const error = new Error(`${action} unavailable`);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { browserMock, input } = await openPopup({
        search: SEARCH_TABS,
        [action]: () => Promise.reject(error),
      }, (mock) => {
        if (action === "config") {
          mock.storage.local.get.mockImplementation(async (key) => {
            if (key === "qal_user_config") throw error;
            return {};
          });
        }
      });
      await type(input, "gh");
      expect(document.querySelector(".qal-results").textContent).toContain("GH a");
      press(input, "Enter");
      expect(sentOf(browserMock, "navigate")).toEqual([{ action: "navigate", type: "tab", tabId: 1 }]);
      expect(warn).toHaveBeenCalledWith(`Quick TAB Launcher popup: ${warning}`, error);
    } finally {
      warn.mockRestore();
    }
  });

  it("closes a domain from grouped results, refreshes and offers undo", async () => {
    let domainClosed = false;
    const { browserMock, input } = await openPopup({
      search: () => ({
        ...SEARCH_TABS(),
        tabs: domainClosed ? [SEARCH_TABS().tabs[1]] : SEARCH_TABS().tabs,
      }),
      "close-domain-tabs": () => { domainClosed = true; return { closed: 2 }; },
    });
    press(input, "g", { code: "KeyG", altKey: true });
    await type(input, "x");
    document.querySelector('.qal-domain-close-all[data-domain="github.com"]').click();
    await settle(globalThis.QAL_CONFIG.DEBOUNCE_MS + 60);
    expect(sentOf(browserMock, "close-domain-tabs")).toEqual([{
      action: "close-domain-tabs", domain: "github.com",
    }]);
    expect(document.querySelector(".qal-toast-slot").textContent).toContain("2 schede di github.com chiuse");
    expect(document.querySelector(".qal-results").textContent).toContain("SO");
    expect(document.querySelector(".qal-results").textContent).not.toContain("GH a");
    expect(browserMock.runtime.sendMessage.mock.calls.filter(([m]) => m.action === "search")).toHaveLength(2);
    document.querySelector('[data-qal-action="undo"]').click();
    await settle();
    expect(sentOf(browserMock, "undo-close")).toEqual([{ action: "undo-close", count: 2 }]);
  });

  it("does not confirm a command after selection changes during preview", async () => {
    let resolvePreview;
    const preview = new Promise((resolve) => { resolvePreview = resolve; });
    const { browserMock, input } = await openPopup({
      "preview-command": () => preview,
    });
    await type(input, ">");
    press(input, "Enter");
    expect(sent(browserMock)).toContainEqual({
      action: "preview-command", commandId: "close-other-tabs",
    });
    press(input, "ArrowDown");
    const selected = document.querySelector('.qal-result-item[aria-selected="true"]');
    expect(selected.textContent).toContain("Chiudi schede duplicate");
    resolvePreview({ affected: 2 });
    await settle();
    expect(document.querySelector(".qal-confirm")).toBeNull();
    expect(selected.getAttribute("aria-selected")).toBe("true");
  });

  it("keeps the newer search results when the older reply arrives last", async () => {
    let resolveOlder;
    let resolveNewer;
    const older = new Promise((resolve) => { resolveOlder = resolve; });
    const newer = new Promise((resolve) => { resolveNewer = resolve; });
    const { input } = await openPopup({
      search: ({ query }) => query === "gh" ? older : newer,
    });
    await type(input, "gh");
    await type(input, "so");
    resolveNewer({ tabs: [SEARCH_TABS().tabs[1]], bookmarks: [], history: [] });
    await settle();
    expect(document.querySelector(".qal-results").textContent).toContain("SO");
    resolveOlder({ tabs: [SEARCH_TABS().tabs[0]], bookmarks: [], history: [] });
    await settle();
    expect(document.querySelector(".qal-results").textContent).toContain("SO");
    expect(document.querySelector(".qal-results").textContent).not.toContain("GH a");
  });

  it("shows the By site and Search text toggles with their labels", async () => {
    await openPopup();
    expect(document.querySelector(".qal-group-toggle").textContent).toBe(
      "Per sito",
    );
    expect(document.querySelector(".qal-fulltext-toggle").textContent).toBe(
      "Cerca nel testo",
    );
  });

  it("Alt+G groups results by site and Enter opens the highlighted row", async () => {
    const { browserMock, input } = await openPopup({ search: SEARCH_TABS });
    press(input, "g", { code: "KeyG", altKey: true });
    await type(input, "x");
    expect(
      document.querySelector(".qal-group-toggle").getAttribute("aria-pressed"),
    ).toBe("true");

    press(input, "ArrowDown");
    press(input, "Enter");

    expect(sentOf(browserMock, "navigate")).toEqual([
      { action: "navigate", type: "tab", tabId: 3 },
    ]);
  });

  it("the Search text toggle saves the setting", async () => {
    const { browserMock } = await openPopup();
    const before = globalThis.QAL_CONFIG.ENABLE_FULLTEXT_SEARCH;
    document.querySelector(".qal-fulltext-toggle").click();
    await settle();
    expect(browserMock.store.qal_user_config.ENABLE_FULLTEXT_SEARCH).toBe(
      !before,
    );
  });

  it("an empty search suggests what to try", async () => {
    const { input } = await openPopup();
    await type(input, "fattura iva");
    expect(document.querySelector(".qal-tips").textContent).toContain(
      "meno parole",
    );
  });

  it("finds actions without the > prefix", async () => {
    const { input } = await openPopup();
    await type(input, "silenzia");
    expect(
      document.querySelector('.qal-section[data-section="commands"]')
        .textContent,
    ).toContain("Silenzia scheda");
  });

  it("Alt+W closes the selected tab and offers undo", async () => {
    const { browserMock, input } = await openPopup({
      search: SEARCH_TABS,
      "close-tab": { closed: 1 },
    });
    await type(input, "x");
    press(input, "w", { code: "KeyW", altKey: true });
    await settle();
    expect(sentOf(browserMock, "close-tab")).toEqual([{ action: "close-tab", tabId: 1 }]);
    document.querySelector('[data-qal-action="undo"]').click();
    await settle();
    expect(sentOf(browserMock, "undo-close")).toEqual([{
      action: "undo-close",
      count: 1,
    }]);
  });

  it("asks to confirm before closing other tabs", async () => {
    const { browserMock, input } = await openPopup({
      "preview-command": { affected: 2 },
      "execute-command": { success: true, closed: 2 },
    });
    await type(input, ">altre");
    press(input, "Enter");
    await settle();
    expect(document.querySelector(".qal-confirm").textContent).toContain(
      "Chiuderà 2 schede",
    );
    expect(window.close).not.toHaveBeenCalled();
    press(input, "Enter");
    await settle();
    expect(sentOf(browserMock, "execute-command")).toEqual([{
      action: "execute-command",
      commandId: "close-other-tabs",
    }]);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["rejects", () => { throw new Error("boom"); }],
    ["answers {error}", { error: "Unknown command" }],
    ["answers {success:false}", { success: false, error: "x" }],
  ])("a command that %s keeps the popup open and toasts the failure", async (_label, reply) => {
    const { input } = await openPopup({
      "preview-command": { affected: 2 },
      "execute-command": reply,
    });
    await type(input, ">altre");
    press(input, "Enter");
    await settle();
    press(input, "Enter");
    await settle();
    expect(document.querySelector(".qal-toast-slot").textContent).toContain(
      "L'azione non è riuscita",
    );
    expect(window.close).not.toHaveBeenCalled();
  });

  it("runs a command once when Enter is pressed again while it is still running", async () => {
    let finish;
    const { browserMock, input } = await openPopup({
      "execute-command": () => new Promise((resolve) => { finish = resolve; }),
    });
    await type(input, ">duplica");
    press(input, "Enter");
    await settle();
    press(input, "Enter");
    await settle();

    expect(sentOf(browserMock, "execute-command")).toHaveLength(1);

    finish({ success: false });
    await settle();
    press(input, "Enter");
    await settle();
    expect(sentOf(browserMock, "execute-command")).toHaveLength(2);
  });

  it("closes the popup only when the command succeeds", async () => {
    const { input } = await openPopup({
      "preview-command": { affected: 2 },
      "execute-command": { success: true, closed: 2 },
    });
    await type(input, ">altre");
    press(input, "Enter");
    await settle();
    press(input, "Enter");
    await settle();
    expect(window.close).toHaveBeenCalledTimes(1);
    expect(document.querySelector(".qal-toast-slot").textContent).not.toContain(
      "L'azione non è riuscita",
    );
  });

  it("has no branding row and renders keys in the footer", async () => {
    await openPopup();
    expect(document.querySelector(".qal-branding")).toBeNull();
    expect(
      [...document.querySelectorAll(".qal-footer kbd")].map((k) => k.textContent),
    ).toEqual(["↵", "↑↓", ">", "?"]);
  });
});

describe("popup - host hooks and actions", () => {
  it("focuses the input when it opens", async () => {
    const { input } = await openPopup();
    expect(document.activeElement).toBe(input);
  });

  it("closes the popup after opening a result with Enter, not before", async () => {
    const { browserMock, input } = await openPopup({ search: SEARCH_TABS });
    await type(input, "gh");
    expect(window.close).not.toHaveBeenCalled();
    press(input, "Enter");
    expect(sentOf(browserMock, "navigate")).toHaveLength(1);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("Escape closes the popup, typing does not", async () => {
    const { input } = await openPopup({ search: SEARCH_TABS });
    await type(input, "gh");
    press(input, "ArrowDown");
    expect(window.close).not.toHaveBeenCalled();
    press(input, "Escape");
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("toasts 'nothing to close' when a command would affect no tab", async () => {
    const { browserMock, input } = await openPopup({
      "preview-command": { affected: 0 },
    });
    await type(input, ">altre");
    press(input, "Enter");
    await settle();
    expect(document.querySelector(".qal-toast-slot").textContent).toContain(
      "Nessuna scheda da chiudere",
    );
    expect(document.querySelector(".qal-confirm")).toBeNull();
    expect(sentOf(browserMock, "execute-command")).toEqual([]);
    expect(window.close).not.toHaveBeenCalled();
  });

  it("the footer help button expands and collapses the help", async () => {
    await openPopup();
    const helpButton = () => document.querySelector('[data-qal-action="toggle-help"]');
    expect(helpButton().getAttribute("aria-expanded")).toBe("false");
    helpButton().click();
    expect(helpButton().getAttribute("aria-expanded")).toBe("true");
    helpButton().click();
    expect(helpButton().getAttribute("aria-expanded")).toBe("false");
  });

  it("the no-results tip turns full-text search on and saves it", async () => {
    const { browserMock, input } = await openPopup();
    await type(input, "fattura iva");
    expect(globalThis.QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(false);
    document.querySelector('[data-qal-action="enable-fulltext"]').click();
    await settle();
    expect(globalThis.QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(true);
    expect(browserMock.store.qal_user_config.ENABLE_FULLTEXT_SEARCH).toBe(true);
    expect(
      document.querySelector(".qal-fulltext-toggle").getAttribute("aria-pressed"),
    ).toBe("true");
  });

  it("an enable-fulltext click only turns full-text on, never off", async () => {
    const { browserMock } = await openPopup();
    const staleButton = document.createElement("button");
    staleButton.dataset.qalAction = "enable-fulltext";
    document.body.appendChild(staleButton);

    staleButton.click();
    await settle();
    expect(globalThis.QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(true);
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);

    staleButton.click();
    await settle();
    expect(globalThis.QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(true);
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
    expect(browserMock.store.qal_user_config.ENABLE_FULLTEXT_SEARCH).toBe(true);
  });

  it("the no-results tip opens the settings and closes the popup", async () => {
    const { browserMock, input } = await openPopup();
    await type(input, "fattura iva");
    expect(browserMock.runtime.openOptionsPage).not.toHaveBeenCalled();
    document.querySelector('[data-qal-action="open-options"]').click();
    expect(browserMock.runtime.openOptionsPage).toHaveBeenCalledTimes(1);
    expect(window.close).toHaveBeenCalledTimes(1);
  });

  it("follows full-text config changes from local storage only", async () => {
    const { browserMock } = await openPopup();
    const onChanged = browserMock.storage.onChanged.addListener.mock.calls[0][0];
    const toggle = document.querySelector(".qal-fulltext-toggle");
    const change = { qal_user_config: { newValue: { ENABLE_FULLTEXT_SEARCH: true } } };
    expect(toggle.getAttribute("aria-pressed")).toBe("false");

    onChanged(change, "sync");
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    expect(globalThis.QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(false);

    onChanged(change, "local");
    expect(toggle.getAttribute("aria-pressed")).toBe("true");
    expect(globalThis.QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(true);
  });
});
