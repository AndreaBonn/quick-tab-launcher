import { describe, it, expect, vi, beforeEach } from "vitest";

const {
  loadStoredConfig,
  applyConfigChange,
  QAL_CONFIG_DEFAULTS,
  CONFIG_STORAGE_KEY,
  mergeWithDefaults,
  CONFIG_NUMERIC_MAX,
  loadUserConfig,
  saveUserConfig,
  applyConfigToGlobal,
} = require("../src/config-storage.js");

// ---------------------------------------------------------------------------
// mergeWithDefaults
// ---------------------------------------------------------------------------

describe("mergeWithDefaults - numeric validity", () => {
  it.each([0, -1, NaN, 2.5, Infinity])("falls back to the default for FOLDER_MAX_BOOKMARKS %s", (bad) => {
    const result = mergeWithDefaults(QAL_CONFIG_DEFAULTS, { FOLDER_MAX_BOOKMARKS: bad });
    expect(result.FOLDER_MAX_BOOKMARKS).toBe(50);
  });

  it("keeps a valid integer", () => {
    expect(mergeWithDefaults(QAL_CONFIG_DEFAULTS, { FOLDER_MAX_BOOKMARKS: 20 }).FOLDER_MAX_BOOKMARKS).toBe(20);
  });

  it("uses the options minimum: MAX_TAB_RESULTS 0 is rejected, DEBOUNCE_MS 0 is accepted", () => {
    const result = mergeWithDefaults(QAL_CONFIG_DEFAULTS, { MAX_TAB_RESULTS: 0, DEBOUNCE_MS: 0 });
    expect(result.MAX_TAB_RESULTS).toBe(5);
    expect(result.DEBOUNCE_MS).toBe(0);
  });

  it("rejects a negative value for a field without a declared minimum", () => {
    expect(mergeWithDefaults(QAL_CONFIG_DEFAULTS, { FULLTEXT_MAX_LENGTH: -5 }).FULLTEXT_MAX_LENGTH).toBe(10000);
  });

  it("rejects a value above the maximum and keeps the exact maximum", () => {
    const over = mergeWithDefaults(QAL_CONFIG_DEFAULTS, { MAX_TAB_RESULTS: 9999, HISTORY_DAYS: 366 });
    expect(over.MAX_TAB_RESULTS).toBe(5);
    expect(over.HISTORY_DAYS).toBe(30);
    const edge = mergeWithDefaults(QAL_CONFIG_DEFAULTS, { MAX_TAB_RESULTS: 50, HISTORY_DAYS: 365, LOADING_THRESHOLD_MS: 5000 });
    expect(edge.MAX_TAB_RESULTS).toBe(50);
    expect(edge.HISTORY_DAYS).toBe(365);
    expect(edge.LOADING_THRESHOLD_MS).toBe(5000);
  });

  it("does not invent a maximum for keys the form does not limit", () => {
    expect(CONFIG_NUMERIC_MAX.FOLDER_MAX_BOOKMARKS).toBeUndefined();
    expect(mergeWithDefaults(QAL_CONFIG_DEFAULTS, { FOLDER_MAX_BOOKMARKS: 100000 }).FOLDER_MAX_BOOKMARKS).toBe(100000);
  });
});

describe("mergeWithDefaults", () => {
  it("returns defaults when userConfig is empty", () => {
    const defaults = { MAX_TAB_RESULTS: 5, DEBOUNCE_MS: 80 };
    const result = mergeWithDefaults(defaults, {});
    expect(result).toEqual({ MAX_TAB_RESULTS: 5, DEBOUNCE_MS: 80 });
  });

  it("overrides existing keys with userConfig values", () => {
    const defaults = { MAX_TAB_RESULTS: 5, DEBOUNCE_MS: 80 };
    const result = mergeWithDefaults(defaults, { MAX_TAB_RESULTS: 10 });
    expect(result.MAX_TAB_RESULTS).toBe(10);
    expect(result.DEBOUNCE_MS).toBe(80);
  });

  it("ignores unknown keys from userConfig", () => {
    const defaults = { MAX_TAB_RESULTS: 5 };
    const result = mergeWithDefaults(defaults, { UNKNOWN_KEY: 999 });
    expect(result).not.toHaveProperty("UNKNOWN_KEY");
    expect(result.MAX_TAB_RESULTS).toBe(5);
  });

  it("does not mutate the defaults object", () => {
    const defaults = { MAX_TAB_RESULTS: 5 };
    mergeWithDefaults(defaults, { MAX_TAB_RESULTS: 10 });
    expect(defaults.MAX_TAB_RESULTS).toBe(5);
  });
});

// ---------------------------------------------------------------------------
// loadUserConfig
// ---------------------------------------------------------------------------

describe("loadUserConfig", () => {
  beforeEach(() => {
    globalThis.browser = {
      storage: {
        local: {
          get: vi.fn(),
          set: vi.fn(),
        },
      },
    };
  });

  it("returns empty object when storage has no config", async () => {
    globalThis.browser.storage.local.get.mockResolvedValue({});
    const result = await loadUserConfig();
    expect(result).toEqual({});
  });

  it("returns stored config when present", async () => {
    const stored = { MAX_TAB_RESULTS: 8 };
    globalThis.browser.storage.local.get.mockResolvedValue({
      [CONFIG_STORAGE_KEY]: stored,
    });
    const result = await loadUserConfig();
    expect(result).toEqual(stored);
  });

  it("queries storage with the correct key", async () => {
    globalThis.browser.storage.local.get.mockResolvedValue({});
    await loadUserConfig();
    expect(globalThis.browser.storage.local.get).toHaveBeenCalledWith(
      CONFIG_STORAGE_KEY
    );
  });
});

// ---------------------------------------------------------------------------
// saveUserConfig
// ---------------------------------------------------------------------------

describe("saveUserConfig", () => {
  beforeEach(() => {
    globalThis.browser = {
      storage: {
        local: {
          get: vi.fn(),
          set: vi.fn().mockResolvedValue(undefined),
        },
      },
    };
  });

  it("writes config under the correct storage key", async () => {
    const config = { MAX_TAB_RESULTS: 7 };
    await saveUserConfig(config);
    expect(globalThis.browser.storage.local.set).toHaveBeenCalledWith({
      [CONFIG_STORAGE_KEY]: config,
    });
  });
});

// ---------------------------------------------------------------------------
// applyConfigToGlobal
// ---------------------------------------------------------------------------

describe("applyConfigToGlobal", () => {
  it("overwrites QAL_CONFIG_DEFAULTS values on the target object", () => {
    const target = { MAX_TAB_RESULTS: 5, DEBOUNCE_MS: 80 };
    const patch = { MAX_TAB_RESULTS: 12 };
    applyConfigToGlobal(target, patch);
    expect(target.MAX_TAB_RESULTS).toBe(12);
    expect(target.DEBOUNCE_MS).toBe(80);
  });
});

// ---------------------------------------------------------------------------
// QAL_CONFIG_DEFAULTS shape
// ---------------------------------------------------------------------------

describe("QAL_CONFIG_DEFAULTS", () => {
  const EXPECTED_KEYS = [
    "MAX_TAB_RESULTS",
    "MAX_BOOKMARK_RESULTS",
    "FOLDER_MAX_BOOKMARKS",
    "OPEN_ALL_CONFIRM_THRESHOLD",
    "MAX_HISTORY_RESULTS",
    "DEBOUNCE_MS",
    "HISTORY_DAYS",
    "MIN_QUERY_LENGTH_EXTENDED",
    "LOADING_THRESHOLD_MS",
  ];

  it("contains all required config keys", () => {
    for (const key of EXPECTED_KEYS) {
      expect(QAL_CONFIG_DEFAULTS).toHaveProperty(key);
    }
  });

  it("pins the folder mode defaults to their documented values", () => {
    expect(QAL_CONFIG_DEFAULTS.FOLDER_MAX_BOOKMARKS).toBe(50);
    expect(QAL_CONFIG_DEFAULTS.OPEN_ALL_CONFIRM_THRESHOLD).toBe(10);
  });

  it("keeps a folder mode override and ignores a wrong-typed one", () => {
    const merged = mergeWithDefaults(QAL_CONFIG_DEFAULTS, {
      FOLDER_MAX_BOOKMARKS: 20,
      OPEN_ALL_CONFIRM_THRESHOLD: "5",
    });
    expect(merged.FOLDER_MAX_BOOKMARKS).toBe(20);
    expect(merged.OPEN_ALL_CONFIRM_THRESHOLD).toBe(10);
  });

  it("has positive numeric values for all keys", () => {
    for (const key of EXPECTED_KEYS) {
      expect(typeof QAL_CONFIG_DEFAULTS[key]).toBe("number");
      expect(QAL_CONFIG_DEFAULTS[key]).toBeGreaterThan(0);
    }
  });
});


describe("shared config application", () => {
  it("loads valid overrides and keeps defaults for invalid and unknown keys", async () => {
    globalThis.browser = { storage: { local: { get: vi.fn().mockResolvedValue({
      [CONFIG_STORAGE_KEY]: { MAX_TAB_RESULTS: 12, DEBOUNCE_MS: "invalid", UNKNOWN: 1 },
    }) } } };
    const target = {};
    await loadStoredConfig(target);
    expect(target).toEqual({ ...QAL_CONFIG_DEFAULTS, MAX_TAB_RESULTS: 12 });
    expect(browser.storage.local.get).toHaveBeenCalledWith(CONFIG_STORAGE_KEY);
  });

  it("loads defaults when storage is empty and propagates storage failures", async () => {
    globalThis.browser = { storage: { local: { get: vi.fn().mockResolvedValue({}) } } };
    const target = {};
    await loadStoredConfig(target);
    expect(target).toEqual(QAL_CONFIG_DEFAULTS);
    browser.storage.local.get.mockRejectedValue(new Error("storage failed"));
    await expect(loadStoredConfig(target)).rejects.toThrow("storage failed");
  });

  it("applies changes, resets removed values, and preserves unrelated changes", () => {
    const target = { ...QAL_CONFIG_DEFAULTS };
    applyConfigChange(target, { unrelated: { newValue: 1 } });
    expect(target).toEqual(QAL_CONFIG_DEFAULTS);
    applyConfigChange(target, { [CONFIG_STORAGE_KEY]: { newValue: { MAX_TAB_RESULTS: 9, DEBOUNCE_MS: "bad" } } });
    expect(target).toEqual({ ...QAL_CONFIG_DEFAULTS, MAX_TAB_RESULTS: 9 });
    applyConfigChange(target, { [CONFIG_STORAGE_KEY]: {} });
    expect(target).toEqual(QAL_CONFIG_DEFAULTS);
  });
});
