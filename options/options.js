/* global browser, QAL_CONFIG_DEFAULTS, CONFIG_NUMERIC_MIN, CONFIG_NUMERIC_MAX, CONFIG_STORAGE_KEY, mergeWithDefaults, t, loadLocale, setLocale, clearLocale, getLocalePreference, applyTranslations, onLocaleChange, setupShortcut, renderShortcut */

const WELCOME_PAGE = "welcome/welcome.html";
const WEB_SEARCH_PERMISSION = { permissions: ["search"] };
const AUTOSAVE_DELAY_MS = 400;

let autosaveTimeout = null;

const FIELD_MAP = [
  {
    inputId: "qal-max-tab-results",
    configKey: "MAX_TAB_RESULTS",
    min: CONFIG_NUMERIC_MIN.MAX_TAB_RESULTS,
    max: CONFIG_NUMERIC_MAX.MAX_TAB_RESULTS,
  },
  {
    inputId: "qal-max-bookmark-results",
    configKey: "MAX_BOOKMARK_RESULTS",
    min: CONFIG_NUMERIC_MIN.MAX_BOOKMARK_RESULTS,
    max: CONFIG_NUMERIC_MAX.MAX_BOOKMARK_RESULTS,
  },
  {
    inputId: "qal-max-history-results",
    configKey: "MAX_HISTORY_RESULTS",
    min: CONFIG_NUMERIC_MIN.MAX_HISTORY_RESULTS,
    max: CONFIG_NUMERIC_MAX.MAX_HISTORY_RESULTS,
  },
  { inputId: "qal-debounce-ms", configKey: "DEBOUNCE_MS", min: 0, max: CONFIG_NUMERIC_MAX.DEBOUNCE_MS },
  { inputId: "qal-history-days", configKey: "HISTORY_DAYS", min: CONFIG_NUMERIC_MIN.HISTORY_DAYS, max: CONFIG_NUMERIC_MAX.HISTORY_DAYS },
  {
    inputId: "qal-min-query-length",
    configKey: "MIN_QUERY_LENGTH_EXTENDED",
    min: CONFIG_NUMERIC_MIN.MIN_QUERY_LENGTH_EXTENDED,
    max: CONFIG_NUMERIC_MAX.MIN_QUERY_LENGTH_EXTENDED,
  },
  {
    inputId: "qal-loading-threshold-ms",
    configKey: "LOADING_THRESHOLD_MS",
    min: 0,
    max: CONFIG_NUMERIC_MAX.LOADING_THRESHOLD_MS,
  },
  {
    inputId: "qal-enable-fulltext-search",
    configKey: "ENABLE_FULLTEXT_SEARCH",
    type: "checkbox",
  },
];

function populateForm(config) {
  for (const field of FIELD_MAP) {
    const input = document.getElementById(field.inputId);
    if (!input) continue;
    if (field.type === "checkbox") {
      input.checked = !!config[field.configKey];
    } else {
      input.value = config[field.configKey];
    }
  }
}

function readFormValues() {
  const values = {};
  for (const field of FIELD_MAP) {
    const input = document.getElementById(field.inputId);
    if (!input) continue;
    if (field.type === "checkbox") {
      values[field.configKey] = input.checked;
    } else {
      // An emptied field reads as NaN, not 0, so validation rejects it.
      const raw = input.value.trim();
      values[field.configKey] = raw === "" ? NaN : Number(raw);
    }
  }
  return values;
}

function isValidFieldValue(field, val) {
  return Number.isInteger(val) && val >= field.min && val <= field.max;
}

function validateValues(values) {
  for (const field of FIELD_MAP) {
    if (field.type === "checkbox") continue;
    if (!isValidFieldValue(field, values[field.configKey])) return false;
  }
  return true;
}

function showFeedback(message, isError = false) {
  const el = document.getElementById("qal-feedback");
  if (!el) return;
  el.textContent = message;
  el.className = isError
    ? "qal-options-feedback qal-options-feedback--error"
    : "qal-options-feedback qal-options-feedback--success";
  setTimeout(() => {
    el.textContent = "";
    el.className = "qal-options-feedback";
  }, 3000);
}

function updateLocaleSelect() {
  const select = document.getElementById("qal-locale-select");
  if (select) select.value = getLocalePreference();
}

function setupLocaleSelect() {
  const select = document.getElementById("qal-locale-select");
  if (!select) return;
  select.addEventListener("change", async () => {
    if (select.value === "auto") await clearLocale();
    else await setLocale(select.value);
  });
  updateLocaleSelect();
}

function markInvalidFields(values) {
  for (const field of FIELD_MAP) {
    if (field.type === "checkbox") continue;
    const input = document.getElementById(field.inputId);
    if (!input) continue;
    const isValid = isValidFieldValue(field, values[field.configKey]);
    input.toggleAttribute("aria-invalid", !isValid);
  }
}

async function autosave() {
  const values = readFormValues();
  markInvalidFields(values);
  if (!validateValues(values)) {
    showFeedback(t("options.feedback.invalid"), true);
    return;
  }
  await browser.storage.local.set({ [CONFIG_STORAGE_KEY]: values });
  showFeedback(t("options.feedback.saved"));
}

function scheduleAutosave() {
  clearTimeout(autosaveTimeout);
  autosaveTimeout = setTimeout(autosave, AUTOSAVE_DELAY_MS);
}

async function setupWebSearch() {
  const toggle = document.getElementById("qal-web-search");
  if (!toggle) return;
  try {
    toggle.checked = await browser.permissions.contains(WEB_SEARCH_PERMISSION);
  } catch (err) {
    console.warn("Quick TAB Launcher: permission state unavailable", err);
  }
  // Follow changes made elsewhere, e.g. revoked from the add-ons manager.
  const sync = (change) => {
    if (change.permissions?.includes("search")) syncWebSearchToggle(toggle);
  };
  browser.permissions.onAdded?.addListener(sync);
  browser.permissions.onRemoved?.addListener(sync);

  toggle.addEventListener("change", async (event) => {
    // Not part of the saved settings: the permission itself is the state.
    event.stopPropagation();
    try {
      if (!toggle.checked) {
        await browser.permissions.remove(WEB_SEARCH_PERMISSION);
        return;
      }
      // request() must be the first call in the user's click handler.
      const granted = await browser.permissions.request(WEB_SEARCH_PERMISSION);
      toggle.checked = granted;
      if (!granted) showFeedback(t("options.feedback.webSearchDenied"), true);
    } catch (err) {
      console.warn("Quick TAB Launcher: permission change failed", err);
      showFeedback(t("options.feedback.webSearchDenied"), true);
      await syncWebSearchToggle(toggle);
    }
  });
}

async function syncWebSearchToggle(toggle) {
  try {
    toggle.checked = await browser.permissions.contains(WEB_SEARCH_PERMISSION);
  } catch {
    toggle.checked = false;
  }
}

async function loadSettings() {
  const result = await browser.storage.local.get(CONFIG_STORAGE_KEY);
  const userConfig = result[CONFIG_STORAGE_KEY] ?? {};
  const config = mergeWithDefaults(QAL_CONFIG_DEFAULTS, userConfig);
  populateForm(config);
}

async function saveSettings(event) {
  event.preventDefault();
  const values = readFormValues();
  if (!validateValues(values)) {
    showFeedback(t("options.feedback.invalid"), true);
    return;
  }
  await browser.storage.local.set({ [CONFIG_STORAGE_KEY]: values });
  showFeedback(t("options.feedback.saved"));
}

async function resetDefaults() {
  // A pending autosave would write the edited values back over the reset.
  clearTimeout(autosaveTimeout);
  await browser.storage.local.remove(CONFIG_STORAGE_KEY);
  populateForm(QAL_CONFIG_DEFAULTS);
  markInvalidFields(QAL_CONFIG_DEFAULTS);
  showFeedback(t("options.feedback.reset"));
}

document.addEventListener("DOMContentLoaded", async () => {
  await loadLocale();
  applyTranslations(document);
  setupLocaleSelect();
  setupShortcut();
  setupWebSearch();
  document.getElementById("qal-open-welcome")?.addEventListener("click", () => {
    browser.tabs.create({ url: browser.runtime.getURL(WELCOME_PAGE) });
  });
  loadSettings();

  const form = document.getElementById("qal-options-form");
  if (form) {
    form.addEventListener("submit", saveSettings);
    form.addEventListener("input", scheduleAutosave);
    form.addEventListener("change", scheduleAutosave);
  }

  const resetBtn = document.getElementById("qal-reset-btn");
  if (resetBtn) resetBtn.addEventListener("click", resetDefaults);

  onLocaleChange(() => {
    applyTranslations(document);
    updateLocaleSelect();
    renderShortcut();
  });
});
