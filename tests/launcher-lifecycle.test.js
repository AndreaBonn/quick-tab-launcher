import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import {
  createBrowserMock,
  loadLauncher,
  cleanupLauncher,
  settle,
} from "./helpers/load-launcher.js";

const { QAL_CONFIG } = require("../src/search-utils.js");
const { QAL_CONFIG_DEFAULTS, CONFIG_STORAGE_KEY } = require("../src/config-storage.js");

const WARN_PREFIX = "Quick TAB Launcher:";

async function openWith(replies = {}, { store = {}, uiLanguage = "it-IT", tweak } = {}) {
  document.documentElement.innerHTML = "<head></head><body></body>";
  const browserMock = createBrowserMock(replies);
  browserMock.i18n.getUILanguage = () => uiLanguage;
  Object.assign(browserMock.store, store);
  tweak?.(browserMock);
  const { shadowRoot, messageListener } = await loadLauncher(browserMock);
  messageListener({ action: "toggle" });
  await settle();
  return { browserMock, shadowRoot, messageListener };
}

const sentActions = (browserMock) =>
  browserMock.runtime.sendMessage.mock.calls.map(([m]) => m);

const chip = (shadowRoot, commandId) =>
  [...shadowRoot.querySelectorAll(".qal-chip")].find((c) => c.dataset.commandId === commandId);

const pageToast = (shadowRoot) => shadowRoot.querySelector(".qal-page-toast-slot");

const NATIVE_ATTACH_SHADOW = HTMLElement.prototype.attachShadow;
let warn;

beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});

afterEach(() => {
  HTMLElement.prototype.attachShadow = NATIVE_ATTACH_SHADOW;
  cleanupLauncher();
  Object.assign(QAL_CONFIG, QAL_CONFIG_DEFAULTS);
  vi.restoreAllMocks();
});

describe("outcome of a command run from a chip (F10)", () => {
  async function runCloseDuplicates(executeReply) {
    const ctx = await openWith({ "execute-command": executeReply });
    chip(ctx.shadowRoot, "close-duplicates").click();
    await vi.waitFor(() => expect(pageToast(ctx.shadowRoot).textContent).not.toBe(""));
    return ctx;
  }

  it("says there was nothing to close when the command closed 0 tabs", async () => {
    const { shadowRoot } = await runCloseDuplicates({ success: true, closed: 0 });
    expect(pageToast(shadowRoot).textContent).toBe("Nessuna scheda da chiudere");
    expect(shadowRoot.querySelector('.qal-page-toast-slot [data-qal-action="undo"]')).toBeNull();
  });

  it("reports the count and offers undo when the command closed tabs", async () => {
    const { shadowRoot } = await runCloseDuplicates({ success: true, closed: 2 });
    expect(pageToast(shadowRoot).querySelector(".qal-toast-text").textContent).toBe(
      "2 schede doppie chiuse",
    );
    expect(shadowRoot.querySelector('.qal-page-toast-slot [data-qal-action="undo"]')).not.toBeNull();
  });

  it("shows the failure toast and warns when the command rejects", async () => {
    const { shadowRoot } = await runCloseDuplicates(() => {
      throw new Error("boom");
    });
    expect(pageToast(shadowRoot).textContent).toBe("L'azione non è riuscita");
    expect(warn).toHaveBeenCalledWith(`${WARN_PREFIX} command failed`, expect.any(Error));
  });
});

describe("page toast interaction", () => {
  const closed2 = { "execute-command": { success: true, closed: 2 } };

  async function openToast() {
    const ctx = await openWith(closed2);
    chip(ctx.shadowRoot, "close-duplicates").click();
    await vi.waitFor(() =>
      expect(pageToast(ctx.shadowRoot).querySelector(".qal-toast-text")).not.toBeNull(),
    );
    return ctx;
  }

  it("clicking the toast text does not undo, clicking the undo button does", async () => {
    const { shadowRoot, browserMock } = await openToast();

    shadowRoot.querySelector(".qal-toast-text").click();
    await settle();
    expect(sentActions(browserMock).map((m) => m.action)).not.toContain("undo-close");
    expect(shadowRoot.querySelector(".qal-toast-text")).not.toBeNull();

    shadowRoot.querySelector('.qal-page-toast-slot [data-qal-action="undo"]').click();
    await vi.waitFor(() =>
      expect(sentActions(browserMock)).toContainEqual({ action: "undo-close", count: 2 }),
    );
    expect(pageToast(shadowRoot).textContent).toBe("");
  });
});

describe("language switched from storage (F25)", () => {
  const ENGLISH = "Find, > actions, / folders";
  const ITALIAN = "Cerca, > azioni, / cartelle";

  async function openIn(uiLanguage, store = {}) {
    const ctx = await openWith({}, { uiLanguage, store });
    const onChanged = ctx.browserMock.storage.onChanged.addListener.mock.calls[0][0];
    const placeholder = () => ctx.shadowRoot.querySelector(".qal-input").placeholder;
    return { onChanged, placeholder };
  }

  it("a supported new value changes the panel language", async () => {
    const { onChanged, placeholder } = await openIn("it-IT");
    expect(placeholder()).toBe(ITALIAN);
    onChanged({ qal_locale: { newValue: "en" } }, "local");
    expect(placeholder()).toBe(ENGLISH);
  });

  it("removing the choice falls back to Firefox's language", async () => {
    const { onChanged, placeholder } = await openIn("en-US", { qal_locale: "it" });
    expect(placeholder()).toBe(ITALIAN);
    onChanged({ qal_locale: { newValue: null } }, "local");
    expect(placeholder()).toBe(ENGLISH);
  });

  it("an unsupported language is ignored", async () => {
    const { onChanged, placeholder } = await openIn("it-IT");
    onChanged({ qal_locale: { newValue: "fr" } }, "local");
    expect(placeholder()).toBe(ITALIAN);
    onChanged({ qal_locale: { newValue: "en" } }, "local");
    expect(placeholder()).toBe(ENGLISH);
  });
});

describe("first-run guide when storage fails", () => {
  const failing = (failingMethod) => (browserMock) => {
    const real = browserMock.storage.local[failingMethod];
    browserMock.storage.local[failingMethod] = vi.fn((arg) =>
      (typeof arg === "string" ? arg : Object.keys(arg)[0]) === "qal_guide"
        ? Promise.reject(new Error("storage down"))
        : real(arg),
    );
  };

  it("keeps the guide hidden and warns when the state cannot be read", async () => {
    const { shadowRoot } = await openWith({}, { tweak: failing("get") });
    expect(shadowRoot.querySelector(".qal-guide").hidden).toBe(true);
    expect(warn).toHaveBeenCalledWith(`${WARN_PREFIX} guide state unavailable`, expect.any(Error));
  });

  it("keeps the guide hidden and warns when the state cannot be saved", async () => {
    const { shadowRoot } = await openWith({}, { tweak: failing("set") });
    expect(shadowRoot.querySelector(".qal-guide").hidden).toBe(true);
    expect(warn).toHaveBeenCalledWith(`${WARN_PREFIX} guide state unavailable`, expect.any(Error));
  });

  it("dismissing without a loaded guide state hides it and writes nothing", async () => {
    const { shadowRoot, browserMock } = await openWith({}, { tweak: failing("get") });
    const stray = document.createElement("button");
    stray.dataset.qalAction = "dismiss-guide";
    shadowRoot.querySelector(".qal-panel").appendChild(stray);

    stray.click();

    expect(shadowRoot.querySelector(".qal-guide").hidden).toBe(true);
    expect(browserMock.store.qal_guide).toBeUndefined();
  });
});

describe("enabling text search from the no-results tip", () => {
  it("does not switch it off when it was turned on in the meantime", async () => {
    const { shadowRoot, browserMock } = await openWith();
    const input = shadowRoot.querySelector(".qal-input");
    input.value = "fattura iva";
    input.dispatchEvent(new Event("input"));
    const tip = await vi.waitFor(() => {
      const el = shadowRoot.querySelector('[data-qal-action="enable-fulltext"]');
      expect(el).not.toBeNull();
      return el;
    });
    const onChanged = browserMock.storage.onChanged.addListener.mock.calls[0][0];
    onChanged({ [CONFIG_STORAGE_KEY]: { newValue: { ENABLE_FULLTEXT_SEARCH: true } } }, "local");
    expect(QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(true);

    tip.click();

    expect(QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(true);
  });
});

describe("focus on open", () => {
  it("moves the focus to the search field once the panel is shown", async () => {
    document.documentElement.innerHTML = "<head></head><body></body>";
    const { shadowRoot, messageListener } = await loadLauncher(createBrowserMock());
    expect(shadowRoot.activeElement).toBeNull();

    messageListener({ action: "toggle" });

    await vi.waitFor(() =>
      expect(shadowRoot.activeElement).toBe(shadowRoot.querySelector(".qal-input")),
    );
  });
});

describe("messages that arrive before the panel is ready", () => {
  async function loadHeld() {
    document.documentElement.innerHTML = "<head></head><body></body>";
    const browserMock = createBrowserMock();
    let release;
    const realGet = browserMock.storage.local.get;
    browserMock.storage.local.get = vi.fn((key) =>
      key === "qal_locale" ? new Promise((resolve) => (release = () => resolve({}))) : realGet(key),
    );
    HTMLElement.prototype.attachShadow = function (options) {
      return NATIVE_ATTACH_SHADOW.call(this, { ...options, mode: "open" });
    };
    await loadLauncher(browserMock);
    const listener = browserMock.runtime.onMessage.addListener.mock.calls[0][0];
    const finish = async () => {
      release();
      await settle();
      return document.getElementById("qal-shadow-host").shadowRoot.querySelector(".qal-overlay");
    };
    return { listener, finish };
  }

  it("a single toggle opens the panel once ready", async () => {
    const { listener, finish } = await loadHeld();
    listener({ action: "toggle" });
    expect((await finish()).style.display).toBe("");
  });

  it("two toggles cancel each other: the panel stays closed", async () => {
    const { listener, finish } = await loadHeld();
    listener({ action: "toggle" });
    listener({ action: "toggle" });
    expect((await finish()).style.display).toBe("none");
  });

  it("a close message before ready is ignored and does not cancel a pending toggle", async () => {
    const { listener, finish } = await loadHeld();
    listener({ action: "toggle" });
    listener({ action: "close" });
    expect((await finish()).style.display).toBe("");
  });

  it("a close message alone before ready leaves the panel closed", async () => {
    const { listener, finish } = await loadHeld();
    listener({ action: "close" });
    expect((await finish()).style.display).toBe("none");
  });
});
