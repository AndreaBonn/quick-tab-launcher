import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createBrowserMock,
  loadLauncher,
  cleanupLauncher,
  type,
} from "./helpers/load-launcher.js";

const { QAL_CONFIG } = require("../src/search-utils.js");
const { QAL_CONFIG_DEFAULTS, CONFIG_STORAGE_KEY } = require("../src/config-storage.js");

const tab = (id, title, url, extra = {}) => ({
  id,
  title,
  url,
  favIconUrl: null,
  ...extra,
});

const searchReply = ({ tabs = [], bookmarks = [], history = [] } = {}) => ({
  search: { tabs, bookmarks, history },
});

async function load(replies = {}) {
  const browserMock = createBrowserMock(replies);
  const loaded = await loadLauncher(browserMock);
  return { browserMock, ...loaded };
}

async function open(replies = {}) {
  const loaded = await load(replies);
  loaded.messageListener({ action: "toggle" });
  return { ...loaded, input: loaded.shadowRoot.querySelector(".qal-input") };
}

const classes = (el) => [...el.classList];

function arrow(input, key) {
  input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
}

beforeEach(() => {
  document.documentElement.innerHTML = "<head></head><body></body>";
});

afterEach(() => {
  cleanupLauncher();
  // Tests that push config through storage.onChanged mutate the shared object.
  Object.assign(QAL_CONFIG, QAL_CONFIG_DEFAULTS);
  vi.restoreAllMocks();
});

describe("launcher.js - initialization", () => {
  it("creates shadow host element in documentElement", async () => {
    await load();
    const host = document.getElementById("qal-shadow-host");
    expect(host.parentElement).toBe(document.documentElement);
  });

  it("does not create duplicate host on re-init", async () => {
    await load();
    delete require.cache[require.resolve("../content/launcher.js")];
    require("../content/launcher.js");
    await new Promise((r) => setTimeout(r, 0));
    expect(document.querySelectorAll("#qal-shadow-host")).toHaveLength(1);
  });

  it("loads CSS from extension URL", async () => {
    const { shadowRoot, browserMock } = await load();
    expect(browserMock.runtime.getURL).toHaveBeenCalledWith("content/launcher.css");
    const link = shadowRoot.querySelector('link[rel="stylesheet"]');
    expect(link.href).toBe("moz-extension://fake-id/content/launcher.css");
  });

  it("creates overlay initially hidden", async () => {
    const { shadowRoot } = await load();
    const overlay = shadowRoot.querySelector(".qal-overlay");
    expect(overlay.style.display).toBe("none");
  });

  it("creates all structural elements", async () => {
    const { shadowRoot } = await load();
    expect(shadowRoot.querySelector(".qal-backdrop")).not.toBeNull();
    expect(shadowRoot.querySelector(".qal-panel")).not.toBeNull();
    expect(shadowRoot.querySelector(".qal-input").placeholder).toBe(
      "Cerca, > azioni, / cartelle",
    );
    expect(shadowRoot.querySelector(".qal-results")).not.toBeNull();
    expect(shadowRoot.querySelector(".qal-footer").textContent).toContain("azioni");
  });
});

describe("launcher.js - toggle behavior", () => {
  it("shows overlay on toggle message when hidden", async () => {
    const { shadowRoot, messageListener } = await load();
    messageListener({ action: "toggle" });
    expect(shadowRoot.querySelector(".qal-overlay").style.display).toBe("");
  });

  it("hides overlay on toggle message when visible", async () => {
    const { shadowRoot, messageListener } = await load();
    messageListener({ action: "toggle" });
    messageListener({ action: "toggle" });
    expect(shadowRoot.querySelector(".qal-overlay").style.display).toBe("none");
  });

  it("hides overlay on close message", async () => {
    const { shadowRoot, messageListener } = await load();
    messageListener({ action: "toggle" });
    messageListener({ action: "close" });
    expect(shadowRoot.querySelector(".qal-overlay").style.display).toBe("none");
  });

  it("shows empty state message on open", async () => {
    const { shadowRoot } = await open();
    const empty = shadowRoot.querySelector(".qal-empty-state");
    expect(empty.textContent).toContain("Inizia a digitare");
  });
});

describe("launcher.js - keyboard navigation", () => {
  const replies = searchReply({
    tabs: [tab(1, "Tab 1", "https://a.com"), tab(2, "Tab 2", "https://b.com")],
    bookmarks: [{ id: "b1", title: "BM 1", url: "https://c.com" }],
  });

  async function openAndSearch() {
    const ctx = await open(replies);
    await type(ctx.input, "tab");
    return { ...ctx, items: () => ctx.shadowRoot.querySelectorAll(".qal-result-item") };
  }

  it("selects first result after search", async () => {
    const { items } = await openAndSearch();
    expect(items()).toHaveLength(3);
    expect(classes(items()[0])).toContain("qal-selected");
    expect(classes(items()[1])).not.toContain("qal-selected");
  });

  it("moves selection down with ArrowDown", async () => {
    const { input, items } = await openAndSearch();
    arrow(input, "ArrowDown");
    expect(classes(items()[1])).toContain("qal-selected");
    expect(classes(items()[0])).not.toContain("qal-selected");
  });

  it("wraps selection from last to first", async () => {
    const { input, items } = await openAndSearch();
    arrow(input, "ArrowDown");
    arrow(input, "ArrowDown");
    expect(classes(items()[2])).toContain("qal-selected");
    arrow(input, "ArrowDown");
    expect(classes(items()[0])).toContain("qal-selected");
  });

  it("moves selection up with ArrowUp", async () => {
    const { input, items } = await openAndSearch();
    arrow(input, "ArrowDown");
    arrow(input, "ArrowUp");
    expect(classes(items()[0])).toContain("qal-selected");
    expect(classes(items()[1])).not.toContain("qal-selected");
  });

  it("wraps selection from first to last with ArrowUp", async () => {
    const { input, items } = await openAndSearch();
    arrow(input, "ArrowUp");
    expect(classes(items()[2])).toContain("qal-selected");
    expect(classes(items()[0])).not.toContain("qal-selected");
  });

  it("closes overlay on Escape", async () => {
    const { shadowRoot, input } = await open();
    arrow(input, "Escape");
    expect(shadowRoot.querySelector(".qal-overlay").style.display).toBe("none");
  });

  it("navigates to tab on Enter", async () => {
    const { browserMock, input } = await openAndSearch();
    arrow(input, "Enter");
    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: "navigate", type: "tab", tabId: 1 }),
    );
  });

  it("Tab key selects next result like ArrowDown", async () => {
    const { input, items } = await openAndSearch();
    arrow(input, "Tab");
    expect(classes(items()[1])).toContain("qal-selected");
  });
});

describe("launcher.js - result rendering", () => {
  it("shows no-results message when search returns empty", async () => {
    const { shadowRoot, input } = await open();
    await type(input, "nonexistent");
    const empty = shadowRoot.querySelector(".qal-empty-state");
    expect(empty.textContent).toContain("Nessun risultato per «nonexistent»");
  });

  it("renders section headers with correct counts", async () => {
    const { shadowRoot, input } = await open(
      searchReply({
        tabs: [tab(1, "T1", "https://a.com")],
        bookmarks: [
          { id: "b1", title: "B1", url: "https://b.com" },
          { id: "b2", title: "B2", url: "https://c.com" },
        ],
      }),
    );
    await type(input, "test");

    expect(shadowRoot.querySelectorAll(".qal-section-header")).toHaveLength(2);
    const counts = [...shadowRoot.querySelectorAll(".qal-section-count")];
    expect(counts.map((c) => c.textContent)).toEqual(["1", "2"]);
  });

  it("shows close button only for tab results", async () => {
    const { shadowRoot, input } = await open(
      searchReply({
        tabs: [tab(1, "Tab", "https://a.com")],
        bookmarks: [{ id: "b1", title: "BM", url: "https://b.com" }],
      }),
    );
    await type(input, "test");

    expect(shadowRoot.querySelectorAll(".qal-result-item")).toHaveLength(2);
    const closeBtns = shadowRoot.querySelectorAll(".qal-close-tab");
    expect(closeBtns).toHaveLength(1);
    expect(closeBtns[0].closest(".qal-result-item").dataset.type).toBe("tabs");
  });

  it("shows empty state for cleared input", async () => {
    const { shadowRoot, input } = await open(
      searchReply({ tabs: [tab(1, "T1", "https://a.com")] }),
    );
    await type(input, "test");
    expect(shadowRoot.querySelector(".qal-empty-state")).toBeNull();

    input.value = "";
    input.dispatchEvent(new Event("input"));

    expect(shadowRoot.querySelector(".qal-empty-state").textContent).toContain(
      "Inizia a digitare",
    );
  });
});

describe("launcher.js - window badge", () => {
  it("shows window badge for tab from another window", async () => {
    const { shadowRoot, input } = await open(
      searchReply({
        tabs: [tab(5, "Other Window Tab", "https://other.com", { isCurrentWindow: false })],
      }),
    );
    await type(input, "other");
    expect(shadowRoot.querySelector(".qal-window-badge").textContent).toBe("Altra finestra");
  });

  it("does not show window badge for tab from current window", async () => {
    const { shadowRoot, input } = await open(
      searchReply({
        tabs: [tab(1, "Current Window Tab", "https://current.com", { isCurrentWindow: true })],
      }),
    );
    await type(input, "current");
    expect(shadowRoot.querySelectorAll(".qal-result-item")).toHaveLength(1);
    expect(shadowRoot.querySelector(".qal-window-badge")).toBeNull();
  });
});

describe("launcher.js - content match badge", () => {
  it("shows content badge for tab with isContentMatch true", async () => {
    const { shadowRoot, input } = await open(
      searchReply({
        tabs: [
          tab(1, "Some Page", "https://example.com", {
            isCurrentWindow: true,
            isContentMatch: true,
          }),
        ],
      }),
    );
    await type(input, "content");
    expect(shadowRoot.querySelector(".qal-content-badge").textContent).toBe("Nel testo");
  });

  it("does NOT show content badge for tab without isContentMatch", async () => {
    const { shadowRoot, input } = await open(
      searchReply({
        tabs: [tab(1, "Normal Tab", "https://example.com", { isCurrentWindow: true })],
      }),
    );
    await type(input, "normal");
    expect(shadowRoot.querySelectorAll(".qal-result-item")).toHaveLength(1);
    expect(shadowRoot.querySelector(".qal-content-badge")).toBeNull();
  });
});

describe("launcher.js - backdrop close", () => {
  it("closes overlay when clicking backdrop", async () => {
    const { shadowRoot, messageListener } = await load();
    messageListener({ action: "toggle" });
    expect(shadowRoot.querySelector(".qal-overlay").style.display).toBe("");
    shadowRoot.querySelector(".qal-backdrop").click();
    expect(shadowRoot.querySelector(".qal-overlay").style.display).toBe("none");
  });
});

describe("launcher.js - close tab via click", () => {
  const twoTabs = {
    ...searchReply({
      tabs: [tab(10, "Tab A", "https://a.com"), tab(11, "Tab B", "https://b.com")],
    }),
    "close-tab": { closed: 1 },
  };

  it("sends close-tab message and removes item from results on close button click", async () => {
    const { shadowRoot, browserMock, input } = await open(twoTabs);
    await type(input, "tab");

    shadowRoot.querySelector(".qal-close-tab").click();

    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: "close-tab", tabId: 10 }),
    );
    await vi.waitFor(() =>
      expect(shadowRoot.querySelectorAll(".qal-result-item")).toHaveLength(1),
    );
  });

  it("removes the tabs section when the last tab is closed", async () => {
    const { shadowRoot, input } = await open({
      ...searchReply({ tabs: [tab(10, "Only Tab", "https://a.com")] }),
      "close-tab": { closed: 1 },
    });
    await type(input, "tab");
    expect(shadowRoot.querySelector('.qal-section[data-section="tabs"]')).not.toBeNull();

    shadowRoot.querySelector(".qal-close-tab").click();

    await vi.waitFor(() =>
      expect(shadowRoot.querySelector('.qal-section[data-section="tabs"]')).toBeNull(),
    );
  });
});

describe("launcher.js - result item click navigation", () => {
  it("sends navigate message on result item click", async () => {
    const { shadowRoot, browserMock, input } = await open(
      searchReply({ tabs: [tab(5, "Click Me", "https://click.com")] }),
    );
    await type(input, "click");
    browserMock.runtime.sendMessage.mockClear();

    shadowRoot.querySelector(".qal-result-item").click();

    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: "navigate", type: "tab", tabId: 5 }),
    );
  });

  it("sends navigate with openInCurrent false when ctrlKey is pressed on a bookmark result", async () => {
    const { shadowRoot, browserMock, input } = await open(
      searchReply({
        bookmarks: [{ id: "b1", title: "Click Bookmark", url: "https://click.com" }],
      }),
    );
    await type(input, "click");
    browserMock.runtime.sendMessage.mockClear();

    shadowRoot
      .querySelector(".qal-result-item")
      .dispatchEvent(new MouseEvent("click", { bubbles: true, ctrlKey: true }));

    expect(browserMock.runtime.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ action: "navigate", openInCurrent: false }),
    );
  });

  it("does not send navigate message when clicking the results container outside an item", async () => {
    const { shadowRoot, browserMock, input } = await open(
      searchReply({ tabs: [tab(5, "Click Me", "https://click.com")] }),
    );
    await type(input, "click");
    browserMock.runtime.sendMessage.mockClear();

    shadowRoot
      .querySelector(".qal-results")
      .dispatchEvent(new MouseEvent("click", { bubbles: true }));

    expect(browserMock.runtime.sendMessage).not.toHaveBeenCalled();
  });
});

describe("launcher.js - renderError on sendMessage rejection", () => {
  it("shows error message when sendMessage rejects", async () => {
    const { shadowRoot, input } = await open({
      search: () => {
        throw new Error("network error");
      },
    });
    await type(input, "something");
    expect(shadowRoot.querySelector(".qal-empty-state").textContent).toContain(
      "Errore durante la ricerca. Riprova.",
    );
  });
});

describe("launcher.js - loadConfig catch path", () => {
  it("keeps the defaults and warns when storage.local.get rejects", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const browserMock = createBrowserMock();
    browserMock.storage.local.get = vi.fn().mockRejectedValue(new Error("storage unavailable"));

    await loadLauncher(browserMock);

    expect(document.getElementById("qal-shadow-host")).not.toBeNull();
    expect(QAL_CONFIG.DEBOUNCE_MS).toBe(80);
    expect(warn).toHaveBeenCalledWith("Quick TAB Launcher: config load failed", expect.any(Error));
  });
});

describe("launcher.js - storage.onChanged listener", () => {
  async function loadListener() {
    const { browserMock } = await load();
    return browserMock.storage.onChanged.addListener.mock.calls[0][0];
  }

  it("updates QAL_CONFIG when storage changes in local area with config key", async () => {
    const onChanged = await loadListener();
    expect(QAL_CONFIG.DEBOUNCE_MS).toBe(80);
    onChanged({ [CONFIG_STORAGE_KEY]: { newValue: { DEBOUNCE_MS: 999 } } }, "local");
    expect(QAL_CONFIG.DEBOUNCE_MS).toBe(999);
  });

  it("does not update QAL_CONFIG when area is sync", async () => {
    const onChanged = await loadListener();
    onChanged({ [CONFIG_STORAGE_KEY]: { newValue: { DEBOUNCE_MS: 999 } } }, "sync");
    expect(QAL_CONFIG.DEBOUNCE_MS).toBe(80);
  });

  it("ignores storage.onChanged for unrelated keys", async () => {
    const onChanged = await loadListener();
    onChanged({ other_key: { newValue: { DEBOUNCE_MS: 999 } } }, "local");
    expect(QAL_CONFIG.DEBOUNCE_MS).toBe(80);
  });
});

describe("launcher.js - createFavicon with invalid URL", () => {
  it("renders result without crash when item url is not a valid URL", async () => {
    const { shadowRoot, input } = await open(
      searchReply({ bookmarks: [{ id: "b1", title: "Invalid URL BM", url: "not-a-url" }] }),
    );
    await type(input, "invalid");

    const items = shadowRoot.querySelectorAll(".qal-result-item");
    expect(items).toHaveLength(1);
    expect(items[0].querySelector(".qal-favicon").tagName).toBe("SPAN");
  });
});

describe("launcher.js - loading indicator", () => {
  it("shows loading indicator after threshold when search is slow", async () => {
    const { shadowRoot, input } = await open({
      // Never answers: the loading state must show without a reply, and no timer outlives the test.
      search: () => new Promise(() => {}),
    });
    input.value = "slow";
    input.dispatchEvent(new Event("input"));

    await vi.waitFor(() =>
      expect(shadowRoot.querySelector(".qal-loading").textContent).toContain(
        "Ricerca in corso",
      ),
    );
  });
});
