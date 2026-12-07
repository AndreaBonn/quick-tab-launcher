import { describe, it, expect, afterEach, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";

const OPTIONS_HTML = fs.readFileSync(
  path.join(__dirname, "../options/options.html"),
  "utf8",
);

const { CONFIG_NUMERIC_MIN, CONFIG_NUMERIC_MAX } = require("../src/config-storage.js");

const FIELD_KEYS = {
  "qal-max-tab-results": "MAX_TAB_RESULTS",
  "qal-max-bookmark-results": "MAX_BOOKMARK_RESULTS",
  "qal-max-history-results": "MAX_HISTORY_RESULTS",
  "qal-debounce-ms": "DEBOUNCE_MS",
  "qal-history-days": "HISTORY_DAYS",
  "qal-min-query-length": "MIN_QUERY_LENGTH_EXTENDED",
  "qal-loading-threshold-ms": "LOADING_THRESHOLD_MS",
};

const CONFIG_KEY = "qal_user_config";
const AUTOSAVE_MS = 400;

function createBrowserMock({ stored, permissions, commands } = {}) {
  const store = stored ? { [CONFIG_KEY]: stored } : {};
  return {
    store,
    i18n: { getUILanguage: () => "it-IT" },
    runtime: {
      sendMessage: vi.fn().mockResolvedValue(undefined),
      getURL: vi.fn((p) => `moz-extension://id/${p}`),
    },
    tabs: { create: vi.fn().mockResolvedValue({}) },
    permissions: {
      contains: vi.fn().mockResolvedValue(false),
      request: vi.fn().mockResolvedValue(false),
      remove: vi.fn().mockResolvedValue(true),
      onAdded: { addListener: vi.fn() },
      onRemoved: { addListener: vi.fn() },
      ...permissions,
    },
    commands: {
      getAll: vi
        .fn()
        .mockResolvedValue([
          { name: "toggle-launcher", shortcut: "Ctrl+Shift+Space" },
        ]),
      update: vi.fn().mockResolvedValue(undefined),
      reset: vi.fn().mockResolvedValue(undefined),
      ...commands,
    },
    storage: {
      local: {
        get: vi.fn(async (key) => (key in store ? { [key]: store[key] } : {})),
        set: vi.fn(async (items) => Object.assign(store, items)),
        remove: vi.fn(async (key) => {
          delete store[key];
        }),
      },
    },
  };
}

// The page attaches listeners to `document`, which outlives each test.
const documentListeners = [];
const realAddEventListener = document.addEventListener.bind(document);
document.addEventListener = (type, listener, options) => {
  documentListeners.push([type, listener, options]);
  realAddEventListener(type, listener, options);
};

async function openOptions(mockOptions) {
  const browserMock = createBrowserMock(mockOptions);
  globalThis.browser = browserMock;
  // Fresh module state per page: a language picked in one test must not leak.
  delete require.cache[require.resolve("../src/i18n.js")];
  delete require.cache[require.resolve("../src/config-storage.js")];
  Object.assign(
    globalThis,
    require("../src/config-storage.js"),
    require("../src/i18n.js"),
    require("../src/shortcut.js"),
  );
  document.body.innerHTML = OPTIONS_HTML.slice(
    OPTIONS_HTML.indexOf("<body>") + "<body>".length,
    OPTIONS_HTML.indexOf("<script"),
  );
  delete require.cache[require.resolve("../options/options-shortcut.js")];
  Object.assign(globalThis, require("../options/options-shortcut.js"));
  delete require.cache[require.resolve("../options/options.js")];
  require("../options/options.js");
  document.dispatchEvent(new Event("DOMContentLoaded"));
  await vi.waitFor(() => expect($("#qal-max-tab-results").value).not.toBe(""));
  return browserMock;
}

const $ = (sel) => document.querySelector(sel);
const flush = () => new Promise((r) => setTimeout(r, 0));
const keysShown = () =>
  [...document.querySelectorAll("#qal-shortcut-keys kbd")].map(
    (k) => k.textContent,
  );

// Fake timers only after the page is open: its init uses real waits.
async function typeAndWait(id, value, event = "input") {
  const field = $(`#${id}`);
  field.value = String(value);
  field.dispatchEvent(new Event(event, { bubbles: true }));
  await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);
}

afterEach(() => {
  for (const [type, listener, options] of documentListeners.splice(0)) {
    document.removeEventListener(type, listener, options);
  }
  document.body.innerHTML = "";
  delete globalThis.browser;
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("reset to defaults (F3)", () => {
  it("removes the stored config, shows the defaults and confirms", async () => {
    const browserMock = await openOptions({
      stored: { MAX_TAB_RESULTS: 20, HISTORY_DAYS: 99 },
    });
    expect($("#qal-max-tab-results").value).toBe("20");

    $("#qal-reset-btn").click();
    await flush();

    expect(browserMock.storage.local.remove).toHaveBeenCalledWith(CONFIG_KEY);
    expect(browserMock.store[CONFIG_KEY]).toBeUndefined();
    expect($("#qal-max-tab-results").value).toBe("5");
    expect($("#qal-history-days").value).toBe("30");
    expect($("#qal-feedback").textContent).toBe(
      "Impostazioni ripristinate ai valori predefiniti.",
    );
    expect($("#qal-feedback").className).toBe(
      "qal-options-feedback qal-options-feedback--success",
    );
  });

  it("clears the invalid mark of a field when the defaults come back", async () => {
    await openOptions();
    vi.useFakeTimers();
    await typeAndWait("qal-max-tab-results", 0);
    expect($("#qal-max-tab-results").hasAttribute("aria-invalid")).toBe(true);

    $("#qal-reset-btn").click();
    await vi.advanceTimersByTimeAsync(0);

    expect($("#qal-max-tab-results").value).toBe("5");
    expect($("#qal-max-tab-results").hasAttribute("aria-invalid")).toBe(false);
  });

  it("drops an autosave still pending when reset is pressed, later edits still save", async () => {
    const browserMock = await openOptions();
    vi.useFakeTimers();
    const field = $("#qal-history-days");
    field.value = "60";
    field.dispatchEvent(new Event("input", { bubbles: true }));

    $("#qal-reset-btn").click();
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS);

    expect(browserMock.storage.local.set).not.toHaveBeenCalled();
    expect(browserMock.store[CONFIG_KEY]).toBeUndefined();

    await typeAndWait("qal-history-days", 45);
    expect(browserMock.store[CONFIG_KEY].HISTORY_DAYS).toBe(45);
  });

  it("does not touch storage before the button is pressed", async () => {
    const browserMock = await openOptions({ stored: { MAX_TAB_RESULTS: 20 } });
    expect(browserMock.storage.local.remove).not.toHaveBeenCalledWith(
      CONFIG_KEY,
    );
    expect($("#qal-feedback").textContent).toBe("");
  });
});

describe("web search switch and permissions (F11)", () => {
  it("follows permissions.onAdded only for the search permission", async () => {
    const onAdded = { addListener: vi.fn() };
    const contains = vi.fn().mockResolvedValue(false);
    await openOptions({ permissions: { contains, onAdded } });
    const sw = $("#qal-web-search");
    expect(sw.checked).toBe(false);
    const listener = onAdded.addListener.mock.calls[0][0];
    contains.mockResolvedValue(true);

    listener({ permissions: ["tabs"] });
    await flush();
    expect(sw.checked).toBe(false);

    listener({ permissions: ["search"] });
    await flush();
    expect(sw.checked).toBe(true);
  });

  it("warns and leaves the switch off when the permission state is unreadable", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failure = new Error("permissions unavailable");
    await openOptions({
      permissions: { contains: vi.fn().mockRejectedValue(failure) },
    });
    expect(warn).toHaveBeenCalledWith(
      "Quick TAB Launcher: permission state unavailable",
      failure,
    );
    expect($("#qal-web-search").checked).toBe(false);
  });

  it("switches off when a later permission read fails", async () => {
    const onRemoved = { addListener: vi.fn() };
    const contains = vi.fn().mockResolvedValue(true);
    await openOptions({ permissions: { contains, onRemoved } });
    const sw = $("#qal-web-search");
    expect(sw.checked).toBe(true);

    contains.mockRejectedValue(new Error("gone"));
    onRemoved.addListener.mock.calls[0][0]({ permissions: ["search"] });
    await flush();

    expect(sw.checked).toBe(false);
  });

  it("toggling web search does not autosave the form, a number field does", async () => {
    const browserMock = await openOptions({
      permissions: { request: vi.fn().mockResolvedValue(true) },
    });
    vi.useFakeTimers();

    const sw = $("#qal-web-search");
    sw.checked = true;
    sw.dispatchEvent(new Event("change", { bubbles: true }));
    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS * 3);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    await typeAndWait("qal-history-days", 60, "change");
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
  });
});

describe("saving values (F23)", () => {
  const DISTINCT = {
    "qal-max-tab-results": "11",
    "qal-max-bookmark-results": "12",
    "qal-max-history-results": "13",
    "qal-debounce-ms": "140",
    "qal-history-days": "15",
    "qal-min-query-length": "6",
    "qal-loading-threshold-ms": "700",
  };

  const submit = async () => {
    $("#qal-options-form").dispatchEvent(
      new Event("submit", { cancelable: true }),
    );
    await flush();
  };

  it("saves every field under its own key", async () => {
    const browserMock = await openOptions();
    for (const [id, value] of Object.entries(DISTINCT)) $(`#${id}`).value = value;
    $("#qal-enable-fulltext-search").checked = true;

    await submit();

    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
    expect(browserMock.storage.local.set).toHaveBeenCalledWith({
      [CONFIG_KEY]: {
        MAX_TAB_RESULTS: 11,
        MAX_BOOKMARK_RESULTS: 12,
        MAX_HISTORY_RESULTS: 13,
        DEBOUNCE_MS: 140,
        HISTORY_DAYS: 15,
        MIN_QUERY_LENGTH_EXTENDED: 6,
        LOADING_THRESHOLD_MS: 700,
        ENABLE_FULLTEXT_SEARCH: true,
      },
    });
    expect($("#qal-feedback").textContent).toBe("Salvato.");
  });

  it("saves the checkbox as false after it was saved as true", async () => {
    const browserMock = await openOptions();
    const box = $("#qal-enable-fulltext-search");
    box.checked = true;
    await submit();
    expect(browserMock.store[CONFIG_KEY].ENABLE_FULLTEXT_SEARCH).toBe(true);

    box.checked = false;
    await submit();

    expect(browserMock.store[CONFIG_KEY].ENABLE_FULLTEXT_SEARCH).toBe(false);
  });

  it("shows stored values on every field, checkbox included", async () => {
    await openOptions({
      stored: {
        MAX_TAB_RESULTS: 21,
        MAX_BOOKMARK_RESULTS: 22,
        MAX_HISTORY_RESULTS: 23,
        DEBOUNCE_MS: 240,
        HISTORY_DAYS: 25,
        MIN_QUERY_LENGTH_EXTENDED: 7,
        LOADING_THRESHOLD_MS: 800,
        ENABLE_FULLTEXT_SEARCH: true,
      },
    });
    expect($("#qal-max-tab-results").value).toBe("21");
    expect($("#qal-max-bookmark-results").value).toBe("22");
    expect($("#qal-max-history-results").value).toBe("23");
    expect($("#qal-debounce-ms").value).toBe("240");
    expect($("#qal-history-days").value).toBe("25");
    expect($("#qal-min-query-length").value).toBe("7");
    expect($("#qal-loading-threshold-ms").value).toBe("800");
    expect($("#qal-enable-fulltext-search").checked).toBe(true);
  });

  it("leaves the checkbox unchecked when stored as false", async () => {
    await openOptions({ stored: { ENABLE_FULLTEXT_SEARCH: false } });
    expect($("#qal-enable-fulltext-search").checked).toBe(false);
  });
});

describe("field bounds (F23)", () => {
  const FIELDS = [
    ["qal-max-tab-results", "MAX_TAB_RESULTS", 1, 50],
    ["qal-max-bookmark-results", "MAX_BOOKMARK_RESULTS", 1, 50],
    ["qal-max-history-results", "MAX_HISTORY_RESULTS", 1, 50],
    ["qal-debounce-ms", "DEBOUNCE_MS", 0, 2000],
    ["qal-history-days", "HISTORY_DAYS", 1, 365],
    ["qal-min-query-length", "MIN_QUERY_LENGTH_EXTENDED", 1, 10],
    ["qal-loading-threshold-ms", "LOADING_THRESHOLD_MS", 0, 5000],
  ];
  const VALID = FIELDS.flatMap(([id, key, min, max]) => [
    [id, key, "minimum", min],
    [id, key, "maximum", max],
  ]);
  const INVALID = FIELDS.flatMap(([id, key, min, max]) => [
    [id, key, "below the minimum", min - 1, min],
    [id, key, "above the maximum", max + 1, max],
  ]);

  it.each(VALID)("%s accepts its %s", async (id, key, _label, value) => {
    const browserMock = await openOptions();
    vi.useFakeTimers();

    await typeAndWait(id, value);

    expect(browserMock.store[CONFIG_KEY][key]).toBe(value);
    expect($(`#${id}`).hasAttribute("aria-invalid")).toBe(false);
  });

  it.each(INVALID)(
    "%s rejects a value %s, then recovers",
    async (id, key, _label, bad, good) => {
      const browserMock = await openOptions();
      vi.useFakeTimers();
      const field = $(`#${id}`);

      await typeAndWait(id, bad);
      expect(browserMock.storage.local.set).not.toHaveBeenCalled();
      expect(field.hasAttribute("aria-invalid")).toBe(true);
      expect($("#qal-feedback").textContent).toBe(
        "Valori non validi. Controlla i campi.",
      );

      await typeAndWait(id, good);
      expect(field.hasAttribute("aria-invalid")).toBe(false);
      expect(browserMock.store[CONFIG_KEY][key]).toBe(good);
    },
  );

  it("does not save before the autosave delay has passed", async () => {
    const browserMock = await openOptions();
    vi.useFakeTimers();
    const field = $("#qal-history-days");
    field.value = "60";
    field.dispatchEvent(new Event("input", { bubbles: true }));

    await vi.advanceTimersByTimeAsync(AUTOSAVE_MS - 1);
    expect(browserMock.storage.local.set).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(1);
    expect(browserMock.storage.local.set).toHaveBeenCalledTimes(1);
  });
});

describe("form limits come from config-storage", () => {
  it("every numeric input's min/max attribute equals CONFIG_NUMERIC_MIN/MAX", async () => {
    await openOptions();
    const inputs = [...document.querySelectorAll('input[type="number"]')];
    expect(inputs.length).toBeGreaterThan(0);
    const diverging = [];
    for (const input of inputs) {
      const key = FIELD_KEYS[input.id];
      expect(key, `no config key mapped for #${input.id}`).toBeDefined();
      const min = CONFIG_NUMERIC_MIN[key] ?? 0;
      const max = CONFIG_NUMERIC_MAX[key];
      if (Number(input.getAttribute("min")) !== min) diverging.push(`${key} min`);
      if (Number(input.getAttribute("max")) !== max) diverging.push(`${key} max`);
    }
    expect(diverging).toEqual([]);
  });
});

describe("language choice", () => {
  it("saves the chosen language", async () => {
    const browserMock = await openOptions();
    expect(browserMock.store.qal_locale).toBeUndefined();
    const select = $("#qal-locale-select");

    select.value = "en";
    select.dispatchEvent(new Event("change"));
    await flush();

    expect(browserMock.storage.local.set).toHaveBeenCalledWith({
      qal_locale: "en",
    });
    expect(browserMock.store.qal_locale).toBe("en");
  });
});

describe("shortcut failures and states (F24)", () => {
  const FAILED_TEXT = "Firefox non ha accettato questa combinazione.";
  const ERROR_CLASS = "qal-shortcut-status--error";
  const press = (init) =>
    document.dispatchEvent(new KeyboardEvent("keydown", init));

  it("a rejected update shows the error and keeps the old keys", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const browserMock = await openOptions({
      commands: { update: vi.fn().mockRejectedValue(new Error("conflict")) },
    });
    $("#qal-shortcut-change").click();
    press({ code: "KeyJ", key: "j", altKey: true });
    await flush();

    const status = $("#qal-shortcut-status");
    expect(status.textContent).toBe(FAILED_TEXT);
    expect(status.classList.contains(ERROR_CLASS)).toBe(true);
    expect(keysShown()).toEqual(["Ctrl", "Shift", "Spazio"]);
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it("a later successful update clears the error styling", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const update = vi
      .fn()
      .mockRejectedValueOnce(new Error("conflict"))
      .mockResolvedValue(undefined);
    await openOptions({ commands: { update } });
    $("#qal-shortcut-change").click();
    press({ code: "KeyJ", key: "j", altKey: true });
    await flush();
    $("#qal-shortcut-change").click();
    press({ code: "KeyK", key: "k", altKey: true });
    await flush();

    const status = $("#qal-shortcut-status");
    expect(status.textContent).toBe("Scorciatoia aggiornata.");
    expect(status.classList.contains(ERROR_CLASS)).toBe(false);
    expect(keysShown()).toEqual(["Alt", "K"]);
  });

  it("a rejected reset shows the error and sends no refresh message", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const browserMock = await openOptions({
      commands: { reset: vi.fn().mockRejectedValue(new Error("nope")) },
    });
    $("#qal-shortcut-reset").click();
    await flush();

    const status = $("#qal-shortcut-status");
    expect(status.textContent).toBe(FAILED_TEXT);
    expect(status.classList.contains(ERROR_CLASS)).toBe(true);
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
  });

  it("reset re-reads the shortcut, confirms and refreshes the title", async () => {
    const getAll = vi
      .fn()
      .mockResolvedValueOnce([
        { name: "toggle-launcher", shortcut: "Alt+Shift+Y" },
      ])
      .mockResolvedValue([
        { name: "toggle-launcher", shortcut: "Ctrl+Shift+Space" },
      ]);
    const browserMock = await openOptions({ commands: { getAll } });
    expect(keysShown()).toEqual(["Alt", "Shift", "Y"]);
    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();

    $("#qal-shortcut-reset").click();
    await flush();

    expect(keysShown()).toEqual(["Ctrl", "Shift", "Spazio"]);
    expect($("#qal-shortcut-status").textContent).toBe(
      "Scorciatoia aggiornata.",
    );
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith({
      action: "refresh-action-title",
    });
  });

  it.each([
    ["an empty shortcut", [{ name: "toggle-launcher", shortcut: "" }]],
    ["no such command", [{ name: "other", shortcut: "Ctrl+K" }]],
  ])("%s reads as no shortcut", async (_label, commands) => {
    await openOptions({
      commands: { getAll: vi.fn().mockResolvedValue(commands) },
    });
    expect($("#qal-shortcut-keys").textContent).toBe("nessuna scorciatoia");
    expect(keysShown()).toEqual([]);
  });

  it("a failing getAll warns and reads as no shortcut", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const failure = new Error("commands unavailable");
    await openOptions({
      commands: { getAll: vi.fn().mockRejectedValue(failure) },
    });
    expect(warn).toHaveBeenCalledWith(
      "Quick TAB Launcher: shortcut unavailable",
      failure,
    );
    expect($("#qal-shortcut-keys").textContent).toBe("nessuna scorciatoia");
  });

  it("keydown during the capture is default-prevented", async () => {
    await openOptions();
    $("#qal-shortcut-change").click();
    const event = new KeyboardEvent("keydown", {
      code: "KeyA",
      cancelable: true,
    });
    document.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    press({ key: "Escape" });
  });
});
