import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";

const {
  escapeHtml,
  highlightMatch,
  formatUrl,
} = require("../src/search-utils.js");

const { t, setLocaleFromStorage } = require("../src/i18n.js");

// Expose globals required by render-utils.js
globalThis.escapeHtml = escapeHtml;
globalThis.highlightMatch = highlightMatch;
globalThis.formatUrl = formatUrl;
globalThis.t = t;

Object.assign(globalThis, require("../src/render-utils.js"), require("../src/render-states.js"));
const {
  hashCode,
  createInitialFavicon,
  createFavicon,
  createResultItem,
  createResultText,
  createElement,
  createSectionHeader,
  updateSelection,
  reindexItems,
} = require("../src/render-utils.js");
const {
  renderEmpty,
  renderLoading,
  renderError,
  renderNoResults,
} = require("../src/render-states.js");

beforeEach(() => setLocaleFromStorage("it"));

// ---------------------------------------------------------------------------
// hashCode
// ---------------------------------------------------------------------------

describe("hashCode", () => {
  it("is the 31-multiplier string hash: char code for one char, h*31+c after", () => {
    expect(hashCode("a")).toBe(97);
    expect(hashCode("ab")).toBe(97 * 31 + 98);
    expect(hashCode("ab")).toBe(3105);
  });

  it("returns 0 for empty string", () => {
    expect(hashCode("")).toBe(0);
  });

  it("returns the absolute value when the 32-bit hash overflows negative", () => {
    // Known Java String.hashCode() == Integer.MIN_VALUE.
    expect(hashCode("polygenelubricants")).toBe(2147483648);
  });

  it("returns different values for different inputs", () => {
    expect(hashCode("github.com")).not.toBe(hashCode("gitlab.com"));
  });
});

// ---------------------------------------------------------------------------
// createInitialFavicon
// ---------------------------------------------------------------------------

describe("createInitialFavicon", () => {
  it("creates a span with the first letter uppercased", () => {
    const el = createInitialFavicon("github.com");
    expect(el.tagName).toBe("SPAN");
    expect(el.textContent).toBe("G");
  });

  it("strips www. prefix before picking the letter", () => {
    const el = createInitialFavicon("www.example.com");
    expect(el.textContent).toBe("E");
  });

  it("uses ? for empty hostname", () => {
    const el = createInitialFavicon("");
    expect(el.textContent).toBe("?");
  });

  it("applies qal-favicon and qal-favicon-initial classes", () => {
    const el = createInitialFavicon("test.org");
    expect(el.className).toContain("qal-favicon");
    expect(el.className).toContain("qal-favicon-initial");
  });

  it("picks the palette color at hashCode(hostname) % 8", () => {
    // hashCode("a.com") = 91050612 -> 4 mod 8; hashCode("b.com") = 91974133 -> 5 mod 8.
    expect(createInitialFavicon("a.com").style.backgroundColor).toBe("rgb(86, 182, 194)");
    expect(createInitialFavicon("b.com").style.backgroundColor).toBe("rgb(152, 195, 121)");
  });

  it("keeps the same color for the same hostname across calls", () => {
    expect(createInitialFavicon("a.com").style.backgroundColor).toBe(
      createInitialFavicon("a.com").style.backgroundColor,
    );
  });
});

// ---------------------------------------------------------------------------
// createFavicon
// ---------------------------------------------------------------------------

describe("createFavicon", () => {
  it("returns an img for tabs with favIconUrl", () => {
    const el = createFavicon(
      { favIconUrl: "https://example.com/icon.png", url: "https://example.com" },
      "tabs",
    );
    expect(el.tagName).toBe("IMG");
    expect(el.src).toContain("icon.png");
  });

  it("returns an initial span for bookmarks", () => {
    const el = createFavicon(
      { url: "https://github.com/repo" },
      "bookmarks",
    );
    expect(el.tagName).toBe("SPAN");
    expect(el.textContent).toBe("G");
  });

  it("returns an initial span for history", () => {
    const el = createFavicon(
      { url: "https://docs.python.org/3/" },
      "history",
    );
    expect(el.tagName).toBe("SPAN");
    expect(el.textContent).toBe("D");
  });

  it("returns empty span for item without url", () => {
    const el = createFavicon({}, "bookmarks");
    expect(el.tagName).toBe("SPAN");
    expect(el.className).toBe("qal-favicon");
  });

  it("returns empty span for invalid url", () => {
    const el = createFavicon({ url: "not-a-url" }, "bookmarks");
    expect(el.tagName).toBe("SPAN");
    expect(el.className).toBe("qal-favicon");
  });

  it("returns initial span for tab without favIconUrl", () => {
    const el = createFavicon(
      { url: "https://example.com" },
      "tabs",
    );
    expect(el.tagName).toBe("SPAN");
    expect(el.textContent).toBe("E");
  });

  it.each([
    "javascript:x",
    "data:image/png;base64,AAAA",
    "file:///etc/passwd",
  ])("never builds an img from the favIconUrl %s: uses the initial", (favIconUrl) => {
    const el = createFavicon({ favIconUrl, url: "https://example.com" }, "tabs");
    expect(el.tagName).toBe("SPAN");
    expect(el.textContent).toBe("E");
    expect(el.className).toBe("qal-favicon qal-favicon-initial");
  });

  it("accepts a plain http favIconUrl as an img", () => {
    const el = createFavicon(
      { favIconUrl: "http://example.com/i.ico", url: "https://example.com" },
      "recent-closed",
    );
    expect(el.tagName).toBe("IMG");
  });

  it("hides the img when the icon fails to load, and not before", () => {
    const el = createFavicon(
      { favIconUrl: "https://example.com/broken.png", url: "https://example.com" },
      "tabs",
    );
    expect(el.style.display).toBe("");
    el.dispatchEvent(new Event("error"));
    expect(el.style.display).toBe("none");
  });
});

// ---------------------------------------------------------------------------
// createElement
// ---------------------------------------------------------------------------

describe("createElement", () => {
  it("creates element with given tag", () => {
    const el = createElement("div");
    expect(el.tagName).toBe("DIV");
  });

  it("assigns className when provided", () => {
    const el = createElement("span", "qal-test");
    expect(el.className).toBe("qal-test");
  });

  it("leaves className empty when not provided", () => {
    const el = createElement("p");
    expect(el.className).toBe("");
  });
});

// ---------------------------------------------------------------------------
// createSectionHeader
// ---------------------------------------------------------------------------

describe("createSectionHeader", () => {
  it("creates header with icon, title and count", () => {
    const header = createSectionHeader("tabs", 3);
    expect(header.querySelector(".qal-section-icon")).toBeTruthy();
    expect(header.querySelector(".qal-section-title").textContent).toBe("Schede aperte");
    expect(header.querySelector(".qal-section-count").textContent).toBe("3");
  });
});

// ---------------------------------------------------------------------------
// render functions
// ---------------------------------------------------------------------------

describe("renderEmpty", () => {
  it("renders the start-typing message and announces it as a status", () => {
    const container = document.createElement("div");
    renderEmpty(container);
    expect(container.querySelector(".qal-empty-state").textContent).toBe(
      "Inizia a digitare per cercare...",
    );
    expect(container.getAttribute("role")).toBe("status");
  });

  it("clears previous content", () => {
    const container = document.createElement("div");
    container.innerHTML = "<p>old</p>";
    renderEmpty(container);
    expect(container.querySelectorAll("p").length).toBe(0);
    expect(container.textContent).toBe("Inizia a digitare per cercare...");
  });
});

describe("renderLoading", () => {
  it("renders the loading message as a status", () => {
    const container = document.createElement("div");
    renderLoading(container);
    expect(container.querySelector(".qal-loading").textContent).toBe(
      "Ricerca in corso...",
    );
    expect(container.getAttribute("role")).toBe("status");
  });
});

describe("renderError", () => {
  it("renders the error message as a status", () => {
    const container = document.createElement("div");
    renderError(container);
    expect(container.querySelector(".qal-empty-state").textContent).toBe(
      "Errore durante la ricerca. Riprova.",
    );
    expect(container.getAttribute("role")).toBe("status");
  });
});

describe("renderNoResults", () => {
  it("echoes the query in the message and announces a status", () => {
    const container = document.createElement("div");
    renderNoResults(container, "react hooks");
    expect(container.querySelector(".qal-empty-message").textContent).toBe(
      "Nessun risultato per \u00abreact hooks\u00bb",
    );
    expect(container.getAttribute("role")).toBe("status");
  });

  it("renders a markup-looking query as literal text", () => {
    const container = document.createElement("div");
    renderNoResults(container, "<script>");
    const message = container.querySelector(".qal-empty-message");
    expect(message.innerHTML).toBe("Nessun risultato per \u00ab&lt;script&gt;\u00bb");
    expect(message.textContent).toBe("Nessun risultato per \u00ab<script>\u00bb");
    expect(container.querySelector("script")).toBeNull();
  });

  it("offers the full-text button only when full-text search is off (F35)", () => {
    const off = document.createElement("div");
    renderNoResults(off, "q", { fulltextEnabled: false, historyDays: 30 });
    const button = off.querySelector('[data-qal-action="enable-fulltext"]');
    expect(button.textContent).toBe("cerca anche nel testo");

    const on = document.createElement("div");
    renderNoResults(on, "q", { fulltextEnabled: true, historyDays: 30 });
    expect(on.querySelector('[data-qal-action="enable-fulltext"]')).toBeNull();
    const tips = [...on.querySelectorAll(".qal-tips li")].map((li) => li.textContent);
    expect(tips).toContain("La cronologia copre gli ultimi 30 giorni: cambia nelle impostazioni");
  });
});

// ---------------------------------------------------------------------------
// updateSelection
// ---------------------------------------------------------------------------

describe("updateSelection", () => {
  let container;

  beforeEach(() => {
    container = document.createElement("div");
    for (let i = 0; i < 3; i++) {
      const item = document.createElement("div");
      item.className = "qal-result-item";
      container.appendChild(item);
    }
  });

  it("sets aria-selected true on selected index", () => {
    updateSelection(container, 1);
    const items = container.querySelectorAll(".qal-result-item");
    expect(items[0].getAttribute("aria-selected")).toBe("false");
    expect(items[1].getAttribute("aria-selected")).toBe("true");
    expect(items[2].getAttribute("aria-selected")).toBe("false");
  });

  it("adds qal-selected class on selected index", () => {
    updateSelection(container, 0);
    const items = container.querySelectorAll(".qal-result-item");
    expect(items[0].classList.contains("qal-selected")).toBe(true);
    expect(items[1].classList.contains("qal-selected")).toBe(false);
  });

  describe("scrolling the selected row into view", () => {
    const original = Element.prototype.scrollIntoView;

    afterEach(() => {
      if (original) Element.prototype.scrollIntoView = original;
      else delete Element.prototype.scrollIntoView;
    });

    it("scrolls only the selected row, with block nearest", () => {
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      updateSelection(container, 2);
      expect(scroll).toHaveBeenCalledTimes(1);
      expect(scroll.mock.contexts[0]).toBe(container.querySelectorAll(".qal-result-item")[2]);
      expect(scroll).toHaveBeenCalledWith({ block: "nearest" });
    });

    it("does not scroll when nothing is selected (index -1)", () => {
      const scroll = vi.fn();
      Element.prototype.scrollIntoView = scroll;
      updateSelection(container, -1);
      expect(scroll).not.toHaveBeenCalled();
      const flags = [...container.querySelectorAll(".qal-result-item")].map((el) =>
        el.getAttribute("aria-selected"),
      );
      expect(flags).toEqual(["false", "false", "false"]);
    });
  });
});

// ---------------------------------------------------------------------------
// reindexItems
// ---------------------------------------------------------------------------

describe("reindexItems", () => {
  it("sets sequential data-index on all items", () => {
    const container = document.createElement("div");
    for (let i = 0; i < 3; i++) {
      const item = document.createElement("div");
      item.className = "qal-result-item";
      item.dataset.index = 99;
      container.appendChild(item);
    }
    reindexItems(container);
    const items = container.querySelectorAll(".qal-result-item");
    expect(items[0].dataset.index).toBe("0");
    expect(items[1].dataset.index).toBe("1");
    expect(items[2].dataset.index).toBe("2");
  });
});

describe("createResultItem - untitled folder subtitle", () => {
  it("shows the placeholder for a folder with an empty title, keeping real ones", () => {
    const el = createResultItem(
      { id: 1, title: "A", url: "https://a.com", folderPath: ["Imported", ""] },
      "bookmarks",
      "",
      0,
    );
    expect(el.querySelector(".qal-result-folder").textContent).toBe("Imported \u203A (senza nome)");
  });
});

describe("createResultItem - badges in words", () => {
  it("labels a tab from another window with readable text", () => {
    const el = createResultItem(
      { id: 1, title: "A", url: "https://a.com", isCurrentWindow: false },
      "tabs",
      "",
      0,
    );
    expect(el.querySelector(".qal-window-badge").textContent).toBe(
      "Altra finestra",
    );
  });

  it("labels a content match with readable text", () => {
    const el = createResultItem(
      { id: 1, title: "A", url: "https://a.com", isContentMatch: true },
      "tabs",
      "",
      0,
    );
    expect(el.querySelector(".qal-content-badge").textContent).toBe(
      "Nel testo",
    );
  });

  it("shows no window badge when the tab carries no isCurrentWindow field", () => {
    const el = createResultItem({ id: 1, title: "A", url: "https://a.com" }, "tabs", "", 0);
    expect(el.querySelector(".qal-window-badge")).toBeNull();
    expect(el.querySelector(".qal-result-text")).not.toBeNull();
  });

  it("gives a content match only its own badge, even from another window", () => {
    const el = createResultItem(
      { id: 1, title: "A", url: "https://a.com", isContentMatch: true, isCurrentWindow: false },
      "tabs",
      "",
      0,
    );
    expect(el.querySelector(".qal-content-badge").textContent).toBe("Nel testo");
    expect(el.querySelector(".qal-window-badge")).toBeNull();
  });

  it("shows no badge for a tab in the current window", () => {
    const el = createResultItem(
      { id: 1, title: "A", url: "https://a.com", isCurrentWindow: true },
      "tabs",
      "",
      0,
    );
    expect(el.querySelector(".qal-window-badge")).toBeNull();
    expect(el.querySelector(".qal-result-text")).not.toBeNull();
  });
});

describe("createResultText folder line", () => {
  it("bookmark row shows its folder path", () => {
    const el = createResultText(
      { title: "Page", url: "https://a.com", folderPath: ["Design", "Color"] },
      "",
    );
    const line = el.querySelector(".qal-result-folder");
    expect(line.textContent).toBe("Design › Color");
  });

  it("folder line is plain text, never markup", () => {
    const el = createResultText(
      { title: "P", url: "https://a.com", folderPath: ["<img src=x>"] },
      "",
    );
    const line = el.querySelector(".qal-result-folder");
    expect(line.querySelector("img")).toBeNull();
    expect(line.textContent).toBe("<img src=x>");
  });

  it("row without folderPath has no folder line", () => {
    const el = createResultText({ title: "P", url: "https://a.com" }, "");
    expect(el.querySelector(".qal-result-folder")).toBeNull();
  });

  it("row with empty folderPath has no folder line", () => {
    const el = createResultText(
      { title: "P", url: "https://a.com", folderPath: [] },
      "",
    );
    expect(el.querySelector(".qal-result-folder")).toBeNull();
  });
});

describe("createResultText with hostile titles and URLs (F28)", () => {
  const HOSTILE_TITLE = "<img src=x onerror=alert(1)>";

  it.each(["", "img", "alert"])(
    "renders a hostile title as literal text with query %j",
    (query) => {
      const el = createResultText({ title: HOSTILE_TITLE, url: "https://a.com" }, query);
      expect(el.querySelector("img")).toBeNull();
      expect(el.querySelector(".qal-result-title").textContent).toBe(HOSTILE_TITLE);
    },
  );

  it("keeps HTML entities in a URL path literal instead of decoding them", () => {
    const el = createResultText(
      { title: "T", url: "https://a.com/a&lt;b&gt;c<i>" },
      "",
    );
    const path = el.querySelector(".qal-url-path");
    expect(path.querySelector("b, i")).toBeNull();
    expect(path.textContent).toContain("/a&lt;b&gt;c");
    expect(path.textContent).not.toContain("a<b>c");
  });

  it("renders hostile URL characters as text when the query highlights them", () => {
    const el = createResultText(
      { title: "T", url: 'https://a.com/"><img src=x onerror=1>' },
      "img",
    );
    expect(el.querySelector(".qal-result-url img")).toBeNull();
    expect(el.querySelector(".qal-result-url").textContent).not.toContain("<img");
    expect(el.querySelector(".qal-result-url mark").textContent).toBe("img");
  });
});
