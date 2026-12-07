import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const {
  QAL_CONFIG_DEFAULTS,
  CONFIG_STORAGE_KEY,
  CONFIG_NUMERIC_MIN,
  CONFIG_NUMERIC_MAX,
  mergeWithDefaults,
} = require("../src/config-storage.js");

const {
  t,
  getLocale,
  loadLocale,
  setLocale,
  onLocaleChange,
  applyTranslations,
} = require("../src/i18n.js");

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

/**
 * Creates a minimal browser mock with storage support.
 */
function createBrowserMock(storedConfig = {}) {
  const storage = {
    [CONFIG_STORAGE_KEY]: storedConfig,
  };
  return {
    // The real options page always has these APIs; the page reads them on load.
    permissions: {
      contains: vi.fn().mockResolvedValue(false),
      request: vi.fn().mockResolvedValue(false),
      remove: vi.fn().mockResolvedValue(true),
      onAdded: { addListener: vi.fn() },
      onRemoved: { addListener: vi.fn() },
    },
    commands: { getAll: vi.fn().mockResolvedValue([]) },
    storage: {
      local: {
        get: vi.fn(async (key) => {
          if (storage[key] !== undefined) return { [key]: storage[key] };
          return {};
        }),
        set: vi.fn(async (items) => {
          Object.assign(storage, items);
        }),
        remove: vi.fn(async () => {
          delete storage[CONFIG_STORAGE_KEY];
        }),
      },
    },
  };
}

/**
 * Builds the options page DOM and loads options.js.
 */
function loadOptionsPage(browserMock) {
  globalThis.browser = browserMock;
  globalThis.QAL_CONFIG_DEFAULTS = QAL_CONFIG_DEFAULTS;
  globalThis.CONFIG_STORAGE_KEY = CONFIG_STORAGE_KEY;
  globalThis.CONFIG_NUMERIC_MIN = CONFIG_NUMERIC_MIN;
  globalThis.CONFIG_NUMERIC_MAX = CONFIG_NUMERIC_MAX;
  globalThis.mergeWithDefaults = mergeWithDefaults;
  globalThis.t = t;
  globalThis.getLocale = getLocale;
  globalThis.loadLocale = loadLocale;
  globalThis.setLocale = setLocale;
  globalThis.onLocaleChange = onLocaleChange;
  globalThis.applyTranslations = applyTranslations;

  // Minimal DOM matching options.html structure
  document.body.innerHTML = `
    <form id="qal-options-form">
      <input id="qal-max-tab-results" type="number" />
      <input id="qal-max-bookmark-results" type="number" />
      <input id="qal-max-history-results" type="number" />
      <input id="qal-debounce-ms" type="number" />
      <input id="qal-history-days" type="number" />
      <input id="qal-min-query-length" type="number" />
      <input id="qal-loading-threshold-ms" type="number" />
      <button type="submit" id="qal-save-btn">Salva</button>
      <button type="button" id="qal-reset-btn">Ripristina</button>
      <p id="qal-feedback" class="qal-options-feedback"></p>
    </form>
  `;

  delete require.cache[require.resolve("../options/options-shortcut.js")];
  Object.assign(globalThis, require("../options/options-shortcut.js"));
  delete require.cache[require.resolve("../options/options.js")];
  require("../options/options.js");

  // Trigger DOMContentLoaded to initialize
  document.dispatchEvent(new Event("DOMContentLoaded"));
}

// ---------------------------------------------------------------------------
// Test: form population
// ---------------------------------------------------------------------------

// Page listeners on `document` outlive each test; release them after each one.
const documentListeners = [];
const realAddEventListener = document.addEventListener.bind(document);
document.addEventListener = (type, listener, options) => {
  documentListeners.push([type, listener, options]);
  realAddEventListener(type, listener, options);
};

afterEach(() => {
  for (const [type, listener, options] of documentListeners.splice(0)) {
    document.removeEventListener(type, listener, options);
  }
});

describe("options page - form population", () => {
  it("populates inputs with stored values when config exists in storage", async () => {
    const stored = {
      MAX_TAB_RESULTS: 8,
      MAX_BOOKMARK_RESULTS: 7,
      MAX_HISTORY_RESULTS: 6,
      DEBOUNCE_MS: 120,
      HISTORY_DAYS: 14,
      MIN_QUERY_LENGTH_EXTENDED: 3,
      LOADING_THRESHOLD_MS: 500,
    };
    const mock = createBrowserMock(stored);
    loadOptionsPage(mock);

    // Wait for async loadSettings to complete
    await new Promise((r) => setTimeout(r, 0));

    expect(document.getElementById("qal-max-tab-results").value).toBe("8");
    expect(document.getElementById("qal-max-bookmark-results").value).toBe("7");
    expect(document.getElementById("qal-debounce-ms").value).toBe("120");
  });

  it("populates inputs with defaults when storage is empty", async () => {
    const mock = createBrowserMock({});
    mock.storage.local.get = vi.fn().mockResolvedValue({});
    loadOptionsPage(mock);

    await new Promise((r) => setTimeout(r, 0));

    expect(document.getElementById("qal-max-tab-results").value).toBe("5");
    expect(document.getElementById("qal-debounce-ms").value).toBe("80");
  });
});

// ---------------------------------------------------------------------------
// Test: save
// ---------------------------------------------------------------------------

describe("options page - save", () => {
  it("writes correct values to storage on form submit", async () => {
    const mock = createBrowserMock({});
    mock.storage.local.get = vi.fn().mockResolvedValue({});
    loadOptionsPage(mock);
    await new Promise((r) => setTimeout(r, 0));

    // Set input values
    document.getElementById("qal-max-tab-results").value = "9";
    document.getElementById("qal-max-bookmark-results").value = "4";
    document.getElementById("qal-max-history-results").value = "3";
    document.getElementById("qal-debounce-ms").value = "100";
    document.getElementById("qal-history-days").value = "7";
    document.getElementById("qal-min-query-length").value = "2";
    document.getElementById("qal-loading-threshold-ms").value = "200";

    document
      .getElementById("qal-options-form")
      .dispatchEvent(new Event("submit", { cancelable: true }));

    await new Promise((r) => setTimeout(r, 0));

    expect(mock.storage.local.set).toHaveBeenCalledWith({
      qal_user_config: {
        MAX_TAB_RESULTS: 9,
        MAX_BOOKMARK_RESULTS: 4,
        MAX_HISTORY_RESULTS: 3,
        DEBOUNCE_MS: 100,
        HISTORY_DAYS: 7,
        MIN_QUERY_LENGTH_EXTENDED: 2,
        LOADING_THRESHOLD_MS: 200,
      },
    });
  });

  it("rejects negative values and does not save", async () => {
    const mock = createBrowserMock({});
    mock.storage.local.get = vi.fn().mockResolvedValue({});
    loadOptionsPage(mock);
    await new Promise((r) => setTimeout(r, 0));

    document.getElementById("qal-max-tab-results").value = "-1";
    document.getElementById("qal-max-bookmark-results").value = "5";
    document.getElementById("qal-max-history-results").value = "5";
    document.getElementById("qal-debounce-ms").value = "80";
    document.getElementById("qal-history-days").value = "30";
    document.getElementById("qal-min-query-length").value = "2";
    document.getElementById("qal-loading-threshold-ms").value = "300";

    document
      .getElementById("qal-options-form")
      .dispatchEvent(new Event("submit", { cancelable: true }));

    await new Promise((r) => setTimeout(r, 0));

    expect(mock.storage.local.set).not.toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// Test: checkbox fields (ENABLE_FULLTEXT_SEARCH)
// ---------------------------------------------------------------------------

describe("options page - checkbox fields", () => {
  it("populates checkbox as checked when config is true", async () => {
    const stored = {
      MAX_TAB_RESULTS: 5,
      MAX_BOOKMARK_RESULTS: 5,
      MAX_HISTORY_RESULTS: 5,
      DEBOUNCE_MS: 80,
      HISTORY_DAYS: 30,
      MIN_QUERY_LENGTH_EXTENDED: 2,
      LOADING_THRESHOLD_MS: 300,
      ENABLE_FULLTEXT_SEARCH: true,
    };
    const mock = createBrowserMock(stored);

    document.body.innerHTML = `
      <form id="qal-options-form">
        <input id="qal-max-tab-results" type="number" />
        <input id="qal-max-bookmark-results" type="number" />
        <input id="qal-max-history-results" type="number" />
        <input id="qal-debounce-ms" type="number" />
        <input id="qal-history-days" type="number" />
        <input id="qal-min-query-length" type="number" />
        <input id="qal-loading-threshold-ms" type="number" />
        <input id="qal-enable-fulltext-search" type="checkbox" />
        <button type="submit" id="qal-save-btn">Salva</button>
        <button type="button" id="qal-reset-btn">Ripristina</button>
        <p id="qal-feedback" class="qal-options-feedback"></p>
      </form>
    `;

    globalThis.browser = mock;
    globalThis.QAL_CONFIG_DEFAULTS = QAL_CONFIG_DEFAULTS;
    globalThis.CONFIG_STORAGE_KEY = CONFIG_STORAGE_KEY;
    globalThis.mergeWithDefaults = mergeWithDefaults;

    delete require.cache[require.resolve("../options/options-shortcut.js")];
    Object.assign(globalThis, require("../options/options-shortcut.js"));
    delete require.cache[require.resolve("../options/options.js")];
    require("../options/options.js");
    document.dispatchEvent(new Event("DOMContentLoaded"));

    await new Promise((r) => setTimeout(r, 0));

    const checkbox = document.getElementById("qal-enable-fulltext-search");
    expect(checkbox.checked).toBe(true);
  });

  it("populates checkbox as unchecked when config is false (default)", async () => {
    const mock = createBrowserMock({});
    mock.storage.local.get = vi.fn().mockResolvedValue({});

    document.body.innerHTML = `
      <form id="qal-options-form">
        <input id="qal-max-tab-results" type="number" />
        <input id="qal-max-bookmark-results" type="number" />
        <input id="qal-max-history-results" type="number" />
        <input id="qal-debounce-ms" type="number" />
        <input id="qal-history-days" type="number" />
        <input id="qal-min-query-length" type="number" />
        <input id="qal-loading-threshold-ms" type="number" />
        <input id="qal-enable-fulltext-search" type="checkbox" />
        <button type="submit" id="qal-save-btn">Salva</button>
        <button type="button" id="qal-reset-btn">Ripristina</button>
        <p id="qal-feedback" class="qal-options-feedback"></p>
      </form>
    `;

    globalThis.browser = mock;
    globalThis.QAL_CONFIG_DEFAULTS = QAL_CONFIG_DEFAULTS;
    globalThis.CONFIG_STORAGE_KEY = CONFIG_STORAGE_KEY;
    globalThis.mergeWithDefaults = mergeWithDefaults;

    delete require.cache[require.resolve("../options/options-shortcut.js")];
    Object.assign(globalThis, require("../options/options-shortcut.js"));
    delete require.cache[require.resolve("../options/options.js")];
    require("../options/options.js");
    document.dispatchEvent(new Event("DOMContentLoaded"));

    await new Promise((r) => setTimeout(r, 0));

    const checkbox = document.getElementById("qal-enable-fulltext-search");
    expect(checkbox.checked).toBe(false);
  });

  it("readFormValues reads checkbox as boolean", async () => {
    const mock = createBrowserMock({});
    mock.storage.local.get = vi.fn().mockResolvedValue({});

    document.body.innerHTML = `
      <form id="qal-options-form">
        <input id="qal-max-tab-results" type="number" value="5" />
        <input id="qal-max-bookmark-results" type="number" value="5" />
        <input id="qal-max-history-results" type="number" value="5" />
        <input id="qal-debounce-ms" type="number" value="80" />
        <input id="qal-history-days" type="number" value="30" />
        <input id="qal-min-query-length" type="number" value="2" />
        <input id="qal-loading-threshold-ms" type="number" value="300" />
        <input id="qal-enable-fulltext-search" type="checkbox" />
        <button type="submit" id="qal-save-btn">Salva</button>
        <button type="button" id="qal-reset-btn">Ripristina</button>
        <p id="qal-feedback" class="qal-options-feedback"></p>
      </form>
    `;

    globalThis.browser = mock;
    globalThis.QAL_CONFIG_DEFAULTS = QAL_CONFIG_DEFAULTS;
    globalThis.CONFIG_STORAGE_KEY = CONFIG_STORAGE_KEY;
    globalThis.mergeWithDefaults = mergeWithDefaults;

    delete require.cache[require.resolve("../options/options-shortcut.js")];
    Object.assign(globalThis, require("../options/options-shortcut.js"));
    delete require.cache[require.resolve("../options/options.js")];
    require("../options/options.js");
    document.dispatchEvent(new Event("DOMContentLoaded"));
    await new Promise((r) => setTimeout(r, 0));

    // Check the checkbox and submit
    const checkbox = document.getElementById("qal-enable-fulltext-search");
    checkbox.checked = true;

    document
      .getElementById("qal-options-form")
      .dispatchEvent(new Event("submit", { cancelable: true }));

    await new Promise((r) => setTimeout(r, 0));

    expect(mock.storage.local.set).toHaveBeenCalledWith({
      qal_user_config: {
        MAX_TAB_RESULTS: 5,
        MAX_BOOKMARK_RESULTS: 5,
        MAX_HISTORY_RESULTS: 5,
        DEBOUNCE_MS: 80,
        HISTORY_DAYS: 30,
        MIN_QUERY_LENGTH_EXTENDED: 2,
        LOADING_THRESHOLD_MS: 300,
        ENABLE_FULLTEXT_SEARCH: true,
      },
    });
  });
});

// ---------------------------------------------------------------------------
// Test: reset
// ---------------------------------------------------------------------------

describe("options page - reset", () => {
  it("repopulates form with defaults after reset", async () => {
    const stored = { MAX_TAB_RESULTS: 20 };
    const mock = createBrowserMock(stored);
    loadOptionsPage(mock);
    await new Promise((r) => setTimeout(r, 0));

    document.getElementById("qal-reset-btn").click();
    await new Promise((r) => setTimeout(r, 0));

    expect(mock.storage.local.remove).toHaveBeenCalledWith("qal_user_config");
    expect(document.getElementById("qal-max-tab-results").value).toBe("5");
  });
});

// ---------------------------------------------------------------------------
// Test: showFeedback timeout resets
// ---------------------------------------------------------------------------

describe("options page - showFeedback timeout", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("clears feedback text after 3000ms", async () => {
    // Load the page with real timers first, then switch to fake
    const mock = createBrowserMock({});
    mock.storage.local.get = vi.fn().mockResolvedValue({});

    // Use real timers for async init
    vi.useRealTimers();
    loadOptionsPage(mock);
    await new Promise((r) => setTimeout(r, 0));

    // Now install fake timers before triggering showFeedback
    vi.useFakeTimers();

    document.getElementById("qal-max-tab-results").value = "5";
    document.getElementById("qal-max-bookmark-results").value = "5";
    document.getElementById("qal-max-history-results").value = "5";
    document.getElementById("qal-debounce-ms").value = "80";
    document.getElementById("qal-history-days").value = "30";
    document.getElementById("qal-min-query-length").value = "2";
    document.getElementById("qal-loading-threshold-ms").value = "300";

    document
      .getElementById("qal-options-form")
      .dispatchEvent(new Event("submit", { cancelable: true }));

    // Flush microtask queue for the async saveSettings chain
    // (storage.local.set is a resolved promise, needs 2 microtask ticks)
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    const feedback = document.getElementById("qal-feedback");
    expect(feedback.textContent).not.toBe("");

    // Advance timers past the 3000ms timeout set by showFeedback
    vi.advanceTimersByTime(3000);

    expect(feedback.textContent).toBe("");
    expect(feedback.className).toBe("qal-options-feedback");
  });
});
