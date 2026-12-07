/**
 * Footer keyboard hints: only the keys that matter in the current mode,
 * with the full list one keypress away. Key names follow the user's platform.
 */

/* global t */

const HINTS = {
  "enter-go": { keys: ["↵"], label: "hints.go" },
  "enter-open": { keys: ["↵"], label: "hints.open" },
  "enter-run": { keys: ["↵"], label: "hints.run" },
  navigate: { keys: ["↑↓"], label: "hints.navigate" },
  "new-tab": { keys: ["Ctrl", "↵"], label: "hints.newTab" },
  actions: { keys: [">"], label: "hints.actions" },
  group: { keys: ["Alt", "G"], label: "hints.group" },
  fulltext: { keys: ["Alt", "C"], label: "hints.fulltext" },
  folders: { keys: ["/"], label: "hints.folders" },
  "open-all": { keys: ["Alt", "↵"], label: "hints.openAll" },
  back: { keys: ["⌫"], label: "hints.back" },
  "close-tab": { keys: ["Alt", "W"], label: "hints.closeTab" },
  undo: { keys: ["Alt", "Z"], label: "hints.undo" },
  esc: { keys: ["Esc"], label: "hints.close" },
  help: { keys: ["?"], label: "hints.help", action: "toggle-help" },
  "help-less": { keys: ["?"], label: "hints.helpLess", action: "toggle-help" },
};

const HINT_SETS = {
  recent: ["enter-go", "navigate", "actions", "help"],
  search: ["enter-open", "new-tab", "group", "help"],
  commands: ["enter-run", "navigate", "back"],
  folders: ["enter-open", "open-all", "navigate", "help"],
  all: [
    "navigate",
    "enter-open",
    "new-tab",
    "actions",
    "group",
    "fulltext",
    "folders",
    "open-all",
    "close-tab",
    "undo",
    "esc",
    "help-less",
  ],
};

const MAC_KEY_NAMES = { Ctrl: "⌘", Alt: "⌥", Shift: "⇧" };

/**
 * Alt+letter shortcut, matched on the physical key: Option+letter on macOS
 * types a symbol (G gives ©). AltGr arrives as Ctrl+Alt on Windows and types
 * characters (ż, ć), so it is left alone.
 *
 * @param {KeyboardEvent} e - keydown event.
 * @param {string} letter - Lowercase letter.
 * @returns {boolean}
 */
function isAltShortcut(e, letter) {
  if (!e.altKey || e.ctrlKey || e.metaKey) return false;
  return (
    e.code === `Key${letter.toUpperCase()}` || e.key.toLowerCase() === letter
  );
}

function isMacPlatform(platform) {
  return /mac/i.test(platform || "");
}

function formatKey(key, isMac) {
  return isMac && MAC_KEY_NAMES[key] ? MAC_KEY_NAMES[key] : key;
}

/**
 * Returns the hints to show for a mode.
 *
 * @param {string} mode - "recent" | "search" | "commands" | "folders".
 * @param {boolean} expanded - True to list every shortcut.
 * @returns {Array<{id: string, keys: string[], label: string, action?: string}>}
 */
function getFooterHints(mode, expanded) {
  const ids = expanded ? HINT_SETS.all : HINT_SETS[mode] || HINT_SETS.recent;
  return ids.map((id) => ({ id, ...HINTS[id] }));
}

/**
 * Renders the hints into the footer element, replacing its content.
 *
 * @param {HTMLElement} footer - Footer container.
 * @param {object} options - { mode, expanded, isMac }.
 */
function renderFooterHints(footer, { mode, expanded, isMac }) {
  footer.textContent = "";
  for (const hint of getFooterHints(mode, expanded)) {
    const item = document.createElement(hint.action ? "button" : "span");
    item.className = "qal-hint";
    if (hint.action) {
      item.type = "button";
      item.dataset.qalAction = hint.action;
      item.setAttribute("aria-expanded", String(expanded));
    }
    for (const key of hint.keys) {
      const kbd = document.createElement("kbd");
      kbd.className = "qal-kbd";
      kbd.textContent = formatKey(key, isMac);
      item.appendChild(kbd);
    }
    item.appendChild(document.createTextNode(" " + t(hint.label)));
    footer.appendChild(item);
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    HINTS,
    HINT_SETS,
    isMacPlatform,
    isAltShortcut,
    formatKey,
    getFooterHints,
    renderFooterHints,
  };
}
