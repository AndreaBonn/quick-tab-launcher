import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createBrowserMock,
  loadLauncher,
  cleanupLauncher,
  settle,
  press,
  type,
} from "./helpers/load-launcher.js";

const { QAL_CONFIG } = require("../src/search-utils.js");
const { QAL_CONFIG_DEFAULTS } = require("../src/config-storage.js");

const FRESH_TAB = { muted: false, pinned: false };

async function open(replies = {}) {
  const browserMock = createBrowserMock(replies);
  const { shadowRoot, messageListener } = await loadLauncher(browserMock);
  messageListener({ action: "toggle" });
  await settle();
  return {
    browserMock,
    shadowRoot,
    messageListener,
    input: shadowRoot.querySelector(".qal-input"),
  };
}

function sentActions(browserMock) {
  return browserMock.runtime.sendMessage.mock.calls.map(([m]) => m);
}

function commandIds(shadowRoot) {
  return [...shadowRoot.querySelectorAll(".qal-command-item")].map((el) => el.dataset.id);
}

function sectionTitle(shadowRoot, key) {
  return shadowRoot
    .querySelector(`.qal-section[data-section="${key}"] .qal-section-title`)
    ?.textContent;
}

function showCommands(input, query) {
  input.value = query;
  input.dispatchEvent(new Event("input"));
}

beforeEach(() => {
  document.documentElement.innerHTML = "<head></head><body></body>";
});

afterEach(() => {
  cleanupLauncher();
  Object.assign(QAL_CONFIG, QAL_CONFIG_DEFAULTS);
});

describe("launcher.js - command mode", () => {
  const replies = {
    "get-active-tab-state": FRESH_TAB,
    "execute-command": { success: true },
  };

  it("shows command list when typing > prefix", async () => {
    const { shadowRoot, input } = await open(replies);
    showCommands(input, ">");
    await vi.waitFor(() =>
      expect(commandIds(shadowRoot)).toEqual([
        "close-other-tabs",
        "close-duplicates",
        "duplicate-tab",
        "sort-tabs-title",
        "mute-tab",
        "pin-tab",
      ]),
    );
  });

  it("filters commands by query after >", async () => {
    const { shadowRoot, input } = await open(replies);
    showCommands(input, ">chiudi");
    await vi.waitFor(() =>
      expect(commandIds(shadowRoot)).toEqual(["close-other-tabs", "close-duplicates"]),
    );
  });

  it("sends execute-command on Enter in command mode", async () => {
    const { shadowRoot, browserMock, input } = await open(replies);
    showCommands(input, ">silenzia");
    await vi.waitFor(() => expect(commandIds(shadowRoot)).toEqual(["mute-tab"]));

    press(input, "Enter");

    expect(sentActions(browserMock)).toContainEqual({
      action: "execute-command",
      commandId: "mute-tab",
    });
  });

  it("does not send search message in command mode, but does for a plain query", async () => {
    const { browserMock, input } = await open(replies);
    const searches = () => sentActions(browserMock).filter((m) => m.action === "search");

    await type(input, ">test");
    expect(searches()).toHaveLength(0);

    await type(input, "test");
    expect(searches()).toHaveLength(1);
  });

  it("shows commands section header", async () => {
    const { shadowRoot, input } = await open(replies);
    showCommands(input, ">");
    await vi.waitFor(() => expect(sectionTitle(shadowRoot, "command-tabs")).toBe("Schede"));
    expect(sectionTitle(shadowRoot, "command-current")).toBe("Scheda attuale");
  });

  it("uses one Actions section when the list is filtered", async () => {
    const { shadowRoot, input } = await open(replies);
    showCommands(input, ">chiudi");
    await vi.waitFor(() => expect(sectionTitle(shadowRoot, "commands")).toBe("Azioni"));
    expect(shadowRoot.querySelector('.qal-section[data-section="command-tabs"]')).toBeNull();
  });
});

describe("launcher.js - recent tabs on empty state", () => {
  const recentReply = {
    recentActive: [{ id: 1, title: "Recent Tab", url: "https://recent.com" }],
    recentlyClosed: [
      { id: "s1", title: "Closed Tab", url: "https://closed.com", sessionId: "s1" },
    ],
  };
  const section = (shadowRoot, key) =>
    shadowRoot.querySelector(`.qal-section[data-section="${key}"]`);

  it("shows recent tabs when launcher opens", async () => {
    const { shadowRoot } = await open({ "get-recent-tabs": recentReply });
    expect(section(shadowRoot, "recent-active").textContent).toContain("Recent Tab");
    expect(sectionTitle(shadowRoot, "recent-active")).toBe("Schede recenti");
  });

  it("shows recently closed tabs section", async () => {
    const { shadowRoot } = await open({ "get-recent-tabs": recentReply });
    expect(section(shadowRoot, "recent-closed").textContent).toContain("Closed Tab");
    expect(sectionTitle(shadowRoot, "recent-closed")).toBe("Chiuse di recente");
  });

  it("navigates to recent-active tab on Enter and leaves the panel open", async () => {
    const { shadowRoot, browserMock, input } = await open({ "get-recent-tabs": recentReply });

    press(input, "Enter");

    expect(sentActions(browserMock)).toContainEqual({
      action: "navigate",
      type: "tab",
      tabId: 1,
    });
    expect(shadowRoot.querySelector(".qal-overlay").style.display).toBe("");
  });

  it("restores the session of a recently closed tab and closes the panel", async () => {
    const { shadowRoot, browserMock, input } = await open({ "get-recent-tabs": recentReply });

    press(input, "ArrowDown");
    press(input, "Enter");

    expect(sentActions(browserMock)).toContainEqual({
      action: "restore-session",
      sessionId: "s1",
    });
    expect(shadowRoot.querySelector(".qal-overlay").style.display).toBe("none");
  });

  it("replaces recent tabs with search results when typing", async () => {
    const { shadowRoot, input } = await open({
      "get-recent-tabs": recentReply,
      search: {
        tabs: [{ id: 2, title: "Search Result", url: "https://search.com" }],
        bookmarks: [],
        history: [],
      },
    });
    expect(section(shadowRoot, "recent-active")).not.toBeNull();

    await type(input, "search");

    expect(section(shadowRoot, "recent-active")).toBeNull();
    expect(section(shadowRoot, "tabs").textContent).toContain("Search Result");
  });
});

describe("launcher.js - grouped view toggle", () => {
  const replies = {
    search: {
      tabs: [
        { id: 1, title: "GH 1", url: "https://github.com/a", favIconUrl: null },
        { id: 2, title: "GH 2", url: "https://github.com/b", favIconUrl: null },
        { id: 3, title: "SO", url: "https://stackoverflow.com/q", favIconUrl: null },
      ],
      bookmarks: [],
      history: [],
    },
  };
  const altG = (input) =>
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "g", altKey: true, bubbles: true }),
    );

  it("sends the same navigation for Enter and Alt+Enter on a search result", async () => {
    const { browserMock, input } = await open(replies);
    await type(input, "g");
    press(input, "Enter");
    const enter = sentActions(browserMock).find((m) => m.action === "navigate");
    press(input, "Enter", { altKey: true });
    const navigations = sentActions(browserMock).filter((m) => m.action === "navigate");
    expect(enter).toEqual({ action: "navigate", type: "tab", tabId: 1 });
    expect(navigations).toEqual([enter, enter]);
  });

  it("toggles grouped view with Alt+G", async () => {
    const { shadowRoot, input } = await open(replies);
    await type(input, "g");
    expect(shadowRoot.querySelector(".qal-domain-group")).toBeNull();

    altG(input);

    expect(shadowRoot.querySelectorAll(".qal-domain-group")).toHaveLength(2);
  });

  it("shows domain headers in grouped view", async () => {
    const { shadowRoot, input } = await open(replies);
    await type(input, "g");
    altG(input);
    const labels = [...shadowRoot.querySelectorAll(".qal-domain-label")].map(
      (l) => l.textContent,
    );
    expect(labels).toEqual(["github.com", "stackoverflow.com"]);
  });

  it("toggles back to flat view with second Alt+G", async () => {
    const { shadowRoot, input } = await open(replies);
    await type(input, "g");
    altG(input);
    expect(shadowRoot.querySelector(".qal-domain-group")).not.toBeNull();
    altG(input);
    expect(shadowRoot.querySelector(".qal-domain-group")).toBeNull();
  });
});

describe("launcher.js - duplicate banner", () => {
  const summary = {
    count: 3,
    groups: [{ title: "Pull requests", url: "https://gh.com/p", extra: 2 }],
    more: 0,
  };

  it("shows duplicate banner when duplicates exist", async () => {
    const { shadowRoot } = await open({ "get-duplicate-count": summary });
    const banner = shadowRoot.querySelector(".qal-duplicate-banner");
    expect(banner.textContent).toContain("3 schede doppie");
  });

  it("sends close-duplicates on banner action click", async () => {
    const { shadowRoot, browserMock } = await open({
      "get-duplicate-count": summary,
      "close-duplicates": { closed: 3 },
    });
    shadowRoot.querySelector(".qal-duplicate-action").click();
    expect(sentActions(browserMock)).toContainEqual({ action: "close-duplicates" });
  });

  it("removes banner after action click", async () => {
    const { shadowRoot } = await open({
      "get-duplicate-count": summary,
      "close-duplicates": { closed: 3 },
    });
    expect(shadowRoot.querySelector(".qal-duplicate-banner")).not.toBeNull();
    shadowRoot.querySelector(".qal-duplicate-action").click();
    expect(shadowRoot.querySelector(".qal-duplicate-banner")).toBeNull();
  });

  it("reloads the recent list after the duplicates were closed", async () => {
    let recentCalls = 0;
    const { shadowRoot } = await open({
      "get-duplicate-count": summary,
      "close-duplicates": { closed: 2 },
      "get-recent-tabs": () => {
        recentCalls += 1;
        const title = recentCalls === 1 ? "Before cleanup" : "After cleanup";
        return {
          recentActive: [{ id: 1, title, url: "https://example.com" }],
          recentlyClosed: [],
        };
      },
    });
    const results = shadowRoot.querySelector(".qal-results");
    expect(results.textContent).toContain("Before cleanup");

    shadowRoot.querySelector(".qal-duplicate-action").click();

    await vi.waitFor(() => expect(results.textContent).toContain("After cleanup"));
    expect(results.textContent).not.toContain("Before cleanup");
  });
});

describe("launcher.js - footer hints", () => {
  const footerText = (shadowRoot) => shadowRoot.querySelector(".qal-footer").textContent;

  it("shows the actions hint while nothing is typed", async () => {
    const { shadowRoot } = await open();
    expect(footerText(shadowRoot)).toContain("azioni");
    expect(footerText(shadowRoot)).not.toContain("cerca nel testo");
  });

  it("switches to search hints once the user types", async () => {
    const { shadowRoot, input } = await open();
    await type(input, "git");
    expect(footerText(shadowRoot)).toContain("per sito");
    expect(footerText(shadowRoot)).toContain("apri");
  });

  it("switches to command hints in command mode", async () => {
    const { shadowRoot, input } = await open();
    await type(input, ">");
    expect(footerText(shadowRoot)).toContain("esegui");
  });

  it("? on an empty field lists every shortcut instead of typing", async () => {
    const { shadowRoot, input } = await open();
    const event = press(input, "?");
    expect(event.defaultPrevented).toBe(true);
    expect(footerText(shadowRoot)).toContain("cerca nel testo");
  });

  it("? inside a query is typed normally", async () => {
    const { shadowRoot, input } = await open();
    input.value = "what";
    const event = press(input, "?");
    expect(event.defaultPrevented).toBe(false);
    expect(footerText(shadowRoot)).not.toContain("cerca nel testo");
  });

  it("the help button in the footer expands and collapses the list", async () => {
    const { shadowRoot } = await open();
    const footer = shadowRoot.querySelector(".qal-footer");
    footer.querySelector('[data-qal-action="toggle-help"]').click();
    expect(footer.textContent).toContain("cerca nel testo");
    footer.querySelector('[data-qal-action="toggle-help"]').click();
    expect(footer.textContent).not.toContain("cerca nel testo");
  });
});

describe("launcher.js - panel chrome", () => {
  it("has no duplicate ESC hint and no branding row in the panel", async () => {
    const { shadowRoot } = await open();
    expect(shadowRoot.querySelector(".qal-shortcut-hint")).toBeNull();
    expect(shadowRoot.querySelector(".qal-branding")).toBeNull();
    expect(shadowRoot.querySelector(".qal-footer").textContent).toContain("azioni");
  });

  it("labels the search field for screen readers", async () => {
    const { input } = await open();
    expect(input.getAttribute("aria-label")).toBe("Cerca schede, segnalibri e cronologia");
    expect(input.getAttribute("aria-controls")).toBe("qal-results");
  });

  it("the By site button toggles grouped view and shows its state", async () => {
    const { shadowRoot, input } = await open();
    const btn = shadowRoot.querySelector(".qal-group-toggle");
    expect(btn.getAttribute("aria-pressed")).toBe("false");
    btn.click();
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    press(input, "g", { altKey: true });
    expect(btn.getAttribute("aria-pressed")).toBe("false");
  });

  it("draws the search icon as svg, not a glyph", async () => {
    const { shadowRoot } = await open();
    const icon = shadowRoot.querySelector(".qal-search-icon");
    expect(icon.querySelector("svg")).not.toBeNull();
    expect(icon.textContent).toBe("");
  });
});

describe("launcher.js - grouped view opens the highlighted row", () => {
  it("Enter on the second on-screen row opens that tab, not the second search hit", async () => {
    const { shadowRoot, browserMock, input } = await open({
      search: {
        tabs: [
          { id: 1, title: "GH a", url: "https://github.com/a" },
          { id: 2, title: "SO", url: "https://stackoverflow.com/q" },
          { id: 3, title: "GH b", url: "https://github.com/b" },
        ],
        bookmarks: [],
        history: [],
      },
    });
    press(input, "g", { altKey: true, code: "KeyG" });
    await type(input, "x");

    press(input, "ArrowDown");
    press(input, "Enter");

    const rows = shadowRoot.querySelectorAll(".qal-result-item");
    expect(rows[1].querySelector(".qal-result-title").textContent).toBe("GH b");
    expect(sentActions(browserMock)).toContainEqual({
      action: "navigate",
      type: "tab",
      tabId: 3,
    });
  });
});

describe("launcher.js - Option shortcuts on Mac", () => {
  it("Option+G toggles By site even though the key produces ©", async () => {
    const { shadowRoot, input } = await open();
    const btn = shadowRoot.querySelector(".qal-group-toggle");
    expect(btn.getAttribute("aria-pressed")).toBe("false");

    const event = press(input, "©", { code: "KeyG", altKey: true });

    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(event.defaultPrevented).toBe(true);
  });

  it("Option+C toggles text search even though the key produces ç", async () => {
    const { browserMock, input } = await open();
    expect(QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(false);

    press(input, "ç", { code: "KeyC", altKey: true });

    expect(QAL_CONFIG.ENABLE_FULLTEXT_SEARCH).toBe(true);
    // Let the async config save finish before the browser mock is removed.
    await vi.waitFor(() =>
      expect(browserMock.storage.local.set).toHaveBeenCalledWith({
        qal_user_config: { ENABLE_FULLTEXT_SEARCH: true },
      }),
    );
  });
});
