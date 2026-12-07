/* global browser */

const CONFIG_STORAGE_KEY = "qal_user_config";

const QAL_CONFIG_DEFAULTS = {
  MAX_TAB_RESULTS: 5,
  MAX_BOOKMARK_RESULTS: 5,
  FOLDER_MAX_BOOKMARKS: 50,
  OPEN_ALL_CONFIRM_THRESHOLD: 10,
  MAX_HISTORY_RESULTS: 5,
  DEBOUNCE_MS: 80,
  HISTORY_DAYS: 30,
  MIN_QUERY_LENGTH_EXTENDED: 2,
  LOADING_THRESHOLD_MS: 300,
  ENABLE_FULLTEXT_SEARCH: false,
  FULLTEXT_MAX_LENGTH: 10000,
};

// Smallest accepted value per numeric key; options.js reads its form limits
// from here. Keys not listed accept any integer >= 0.
const CONFIG_NUMERIC_MIN = {
  MAX_TAB_RESULTS: 1,
  MAX_BOOKMARK_RESULTS: 1,
  MAX_HISTORY_RESULTS: 1,
  HISTORY_DAYS: 1,
  MIN_QUERY_LENGTH_EXTENDED: 1,
  FOLDER_MAX_BOOKMARKS: 1,
};

// Largest accepted value per numeric key, the ones the options form enforces.
// Keys not listed have no maximum.
const CONFIG_NUMERIC_MAX = {
  MAX_TAB_RESULTS: 50,
  MAX_BOOKMARK_RESULTS: 50,
  MAX_HISTORY_RESULTS: 50,
  DEBOUNCE_MS: 2000,
  HISTORY_DAYS: 365,
  MIN_QUERY_LENGTH_EXTENDED: 10,
  LOADING_THRESHOLD_MS: 5000,
};

function isValidConfigValue(key, value, defaultValue) {
  if (typeof value !== typeof defaultValue) return false;
  if (typeof value !== "number") return true;
  return (
    Number.isInteger(value) &&
    value >= (CONFIG_NUMERIC_MIN[key] ?? 0) &&
    value <= (CONFIG_NUMERIC_MAX[key] ?? Infinity)
  );
}

/**
 * Merges userConfig into defaults, ignoring unknown keys.
 * Does not mutate the defaults object.
 *
 * @param {object} defaults - Reference config with all valid keys.
 * @param {object} userConfig - Partial user overrides from storage.
 * @returns {object} New merged config object.
 */
function mergeWithDefaults(defaults, userConfig) {
  const merged = { ...defaults };
  for (const key of Object.keys(defaults)) {
    if (Object.prototype.hasOwnProperty.call(userConfig, key)) {
      const value = userConfig[key];
      if (isValidConfigValue(key, value, defaults[key])) {
        merged[key] = value;
      }
    }
  }
  return merged;
}

/**
 * Reads user config from browser.storage.local.
 *
 * @returns {Promise<object>} Stored config or empty object if absent.
 */
async function loadUserConfig() {
  const result = await browser.storage.local.get(CONFIG_STORAGE_KEY);
  return result[CONFIG_STORAGE_KEY] ?? {};
}

/**
 * Persists config to browser.storage.local.
 *
 * @param {object} config - Config object to store.
 * @returns {Promise<void>}
 */
async function saveUserConfig(config) {
  await browser.storage.local.set({ [CONFIG_STORAGE_KEY]: config });
}

/**
 * Applies a config patch onto a target object in-place.
 *
 * @param {object} target - The global config object to update.
 * @param {object} patch - Partial config values to apply.
 */
function applyConfigToGlobal(target, patch) {
  Object.assign(target, patch);
}

async function loadStoredConfig(target) {
  const userConfig = await loadUserConfig();
  applyConfigToGlobal(target, mergeWithDefaults(QAL_CONFIG_DEFAULTS, userConfig));
}

function applyConfigChange(target, changes) {
  if (!changes[CONFIG_STORAGE_KEY]) return;
  const userConfig = changes[CONFIG_STORAGE_KEY].newValue ?? {};
  applyConfigToGlobal(target, mergeWithDefaults(QAL_CONFIG_DEFAULTS, userConfig));
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    loadStoredConfig,
    applyConfigChange,
    CONFIG_STORAGE_KEY,
    QAL_CONFIG_DEFAULTS,
    CONFIG_NUMERIC_MIN,
    CONFIG_NUMERIC_MAX,
    mergeWithDefaults,
    loadUserConfig,
    saveUserConfig,
    applyConfigToGlobal,
  };
}
