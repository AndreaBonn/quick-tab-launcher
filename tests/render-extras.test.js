import { describe, it, expect, beforeEach } from "vitest";

const {
  escapeHtml,
  highlightMatch,
  formatUrl,
  groupTabsByDomain,
} = require("../src/search-utils.js");

globalThis.escapeHtml = escapeHtml;
globalThis.highlightMatch = highlightMatch;
globalThis.formatUrl = formatUrl;
globalThis.groupTabsByDomain = groupTabsByDomain;

const { fuzzyMatch, highlightFuzzyMatch } = require("../src/fuzzy.js");

globalThis.fuzzyMatch = fuzzyMatch;
globalThis.highlightFuzzyMatch = highlightFuzzyMatch;

const { t, tCount, setLocaleFromStorage } = require("../src/i18n.js");

globalThis.tCount = tCount;

globalThis.t = t;

Object.assign(globalThis, require("../src/render-utils.js"), require("../src/render-states.js"));
const {
  fuzzyHighlightOrFallback,
  createResultText,
} = require("../src/render-utils.js");
const {
  renderCommandResults,
  renderRecentTabs,
  renderGroupedResults,
  renderResults,
} = require("../src/render-views.js");
const { renderDuplicateBanner } = require("../content/duplicates-banner.js");

beforeEach(() => setLocaleFromStorage("it"));

describe("fuzzyHighlightOrFallback", () => {
  it("marks each matched character of a scattered fuzzy match", () => {
    expect(fuzzyHighlightOrFallback("Facebook", "fbk")).toBe(
      '<mark class="qal-highlight">F</mark>ace<mark class="qal-highlight">b</mark>oo<mark class="qal-highlight">k</mark>',
    );
  });

  it("marks a contiguous match as one run, ignoring case", () => {
    expect(fuzzyHighlightOrFallback("Hello World", "world")).toBe(
      'Hello <mark class="qal-highlight">World</mark>',
    );
  });

  it("returns the text unmarked when the query matches nothing", () => {
    expect(fuzzyHighlightOrFallback("Hello", "xyz")).toBe("Hello");
  });

  it("returns escaped text for empty query", () => {
    const result = fuzzyHighlightOrFallback("<div>", "");
    expect(result).toContain("&lt;div&gt;");
  });
});

describe("createResultText", () => {
  it("creates container with title and url", () => {
    const container = createResultText(
      { title: "Test Page", url: "https://example.com/path" },
      "test",
    );
    expect(container.querySelector(".qal-result-title")).toBeTruthy();
    expect(container.querySelector(".qal-result-url")).toBeTruthy();
  });

  it("highlights fuzzy matches in title", () => {
    const container = createResultText(
      { title: "Facebook", url: "https://fb.com" },
      "fbk",
    );
    const title = container.querySelector(".qal-result-title");
    expect(title.innerHTML).toBe(
      '<mark class="qal-highlight">F</mark>ace<mark class="qal-highlight">b</mark>oo<mark class="qal-highlight">k</mark>',
    );
  });
});

describe("renderCommandResults", () => {
  let container;

  beforeEach(() => {
    container = document.createElement("div");
  });

  it("renders command items with icons and labels", () => {
    const commands = [
      {
        id: "mute-tab",
        icon: "\uD83D\uDD07",
        label: "Silenzia scheda",
        description: "Silenzia la scheda corrente",
        matchScore: 0,
        matchIndices: null,
      },
    ];
    renderCommandResults(container, commands, "", 0);

    const items = container.querySelectorAll(".qal-command-item");
    expect(items).toHaveLength(1);
    expect(items[0].dataset.type).toBe("command");
    expect(items[0].dataset.id).toBe("mute-tab");
  });

  it("renders section header with commands count", () => {
    const commands = [
      {
        id: "a",
        icon: "x",
        label: "A",
        description: "",
        matchScore: 0,
        matchIndices: null,
      },
      {
        id: "b",
        icon: "y",
        label: "B",
        description: "",
        matchScore: 0,
        matchIndices: null,
      },
    ];
    renderCommandResults(container, commands, "", 0);

    const count = container.querySelector(".qal-section-count");
    expect(count.textContent).toBe("2");
  });

  it("echoes the query in the empty state when no command matches", () => {
    renderCommandResults(container, [], "xyz", -1);
    expect(container.querySelector(".qal-empty-message").textContent).toBe(
      "Nessun risultato per \u00abxyz\u00bb",
    );
    expect(container.getAttribute("role")).toBe("status");
  });

  it("shows the > prompt in the empty state when the query is empty", () => {
    renderCommandResults(container, [], "", -1);
    expect(container.querySelector(".qal-empty-message").textContent).toBe(
      "Nessun risultato per \u00ab>\u00bb",
    );
  });

  describe("unfiltered grouped list", () => {
    const cmd = (id, group) => ({ id, group, icon: "x", label: id, description: "" });

    it("renders a single section when only the current-tab group is present", () => {
      renderCommandResults(container, [cmd("a", "current"), cmd("b", "current")], "", 0);
      const sections = [...container.querySelectorAll(".qal-section")];
      expect(sections.map((el) => el.dataset.section)).toEqual(["command-current"]);
      expect(sections[0].querySelector(".qal-section-title").textContent).toBe("Scheda attuale");
      expect(sections[0].querySelector(".qal-section-count").textContent).toBe("2");
    });

    it("lists the tabs group first and continues data-index into the second group", () => {
      renderCommandResults(
        container,
        [cmd("c1", "current"), cmd("t1", "tabs"), cmd("t2", "tabs")],
        "",
        0,
      );
      const sections = [...container.querySelectorAll(".qal-section")];
      expect(sections.map((el) => el.dataset.section)).toEqual(["command-tabs", "command-current"]);
      const rows = [...container.querySelectorAll(".qal-result-item")].map((el) => [
        el.dataset.id,
        el.dataset.index,
      ]);
      expect(rows).toEqual([["t1", "0"], ["t2", "1"], ["c1", "2"]]);
    });

    it("uses one flat section when a query is typed, even for grouped commands", () => {
      renderCommandResults(container, [cmd("t1", "tabs"), cmd("c1", "current")], "x", 0);
      const sections = [...container.querySelectorAll(".qal-section")];
      expect(sections.map((el) => el.dataset.section)).toEqual(["commands"]);
      expect(sections[0].querySelector(".qal-section-title").textContent).toBe("Azioni");
    });
  });

  it("highlights matching characters in label", () => {
    const commands = [
      {
        id: "test",
        icon: "x",
        label: "Chiudi schede",
        description: "",
        matchScore: 5,
        matchIndices: [0, 1, 2],
      },
    ];
    renderCommandResults(container, commands, "chi", 0);

    const title = container.querySelector(".qal-result-title");
    expect(title.innerHTML).toBe(
      '<mark class="qal-highlight">Chi</mark>udi schede',
    );
  });

  it("escapes a label without match indices", () => {
    const commands = [
      { id: "x", icon: "x", label: "<b>Raw</b>", description: "", matchIndices: null },
    ];
    renderCommandResults(container, commands, "", 0);
    const title = container.querySelector(".qal-result-title");
    expect(title.querySelector("b")).toBeNull();
    expect(title.textContent).toBe("<b>Raw</b>");
  });

  it("sets selection on specified index", () => {
    const commands = [
      {
        id: "a",
        icon: "x",
        label: "A",
        description: "",
        matchScore: 0,
        matchIndices: null,
      },
      {
        id: "b",
        icon: "y",
        label: "B",
        description: "",
        matchScore: 0,
        matchIndices: null,
      },
    ];
    renderCommandResults(container, commands, "", 1);

    const items = container.querySelectorAll(".qal-result-item");
    expect(items[1].classList.contains("qal-selected")).toBe(true);
    expect(items[0].classList.contains("qal-selected")).toBe(false);
  });
});

describe("renderRecentTabs", () => {
  let container;

  beforeEach(() => {
    container = document.createElement("div");
  });

  it("renders recent active tabs section", () => {
    renderRecentTabs(container, {
      recentActive: [
        { id: 1, title: "Tab A", url: "https://a.com", favIconUrl: null },
      ],
      recentlyClosed: [],
    });

    const section = container.querySelector(
      '.qal-section[data-section="recent-active"]',
    );
    expect(section).toBeTruthy();
    expect(section.querySelectorAll(".qal-result-item")).toHaveLength(1);
  });

  it("renders recently closed tabs section", () => {
    renderRecentTabs(container, {
      recentActive: [],
      recentlyClosed: [
        {
          id: "s1",
          title: "Closed",
          url: "https://closed.com",
          sessionId: "s1",
        },
      ],
    });

    const section = container.querySelector(
      '.qal-section[data-section="recent-closed"]',
    );
    expect(section).toBeTruthy();
  });

  it("renders both sections when both have data", () => {
    renderRecentTabs(container, {
      recentActive: [
        { id: 1, title: "Active", url: "https://a.com", favIconUrl: null },
      ],
      recentlyClosed: [
        { id: "s1", title: "Closed", url: "https://b.com", sessionId: "s1" },
      ],
    });

    const sections = container.querySelectorAll(".qal-section");
    expect([...sections].map((el) => el.dataset.section)).toEqual([
      "recent-active",
      "recent-closed",
    ]);
  });

  it("renders empty state when no data", () => {
    renderRecentTabs(container, {
      recentActive: [],
      recentlyClosed: [],
    });

    expect(container.querySelector(".qal-empty-state").textContent).toBe(
      "Inizia a digitare per cercare...",
    );
    expect(container.getAttribute("role")).toBe("status");
  });

  it("assigns sequential indices across sections", () => {
    renderRecentTabs(container, {
      recentActive: [
        { id: 1, title: "A", url: "https://a.com" },
        { id: 2, title: "B", url: "https://b.com" },
      ],
      recentlyClosed: [
        { id: "s1", title: "C", url: "https://c.com", sessionId: "s1" },
      ],
    });

    const items = container.querySelectorAll(".qal-result-item");
    expect(items[0].dataset.index).toBe("0");
    expect(items[1].dataset.index).toBe("1");
    expect(items[2].dataset.index).toBe("2");
  });
});

describe("renderDuplicateBanner", () => {
  let container;

  beforeEach(() => {
    container = document.createElement("div");
  });

  it("renders banner with count and action button", () => {
    renderDuplicateBanner(container, { count: 3 });
    const banner = container.querySelector(".qal-duplicate-banner");
    expect(banner).toBeTruthy();
    expect(banner.querySelector(".qal-duplicate-headline").textContent).toBe(
      "3 schede doppie",
    );
    expect(banner.querySelector(".qal-duplicate-action").textContent).toBe(
      "Chiudi le copie",
    );
    expect(banner.querySelector(".qal-duplicate-dismiss").textContent).toBe(
      "Non ora",
    );
    expect(banner.querySelector(".qal-duplicate-list")).toBeNull();
  });

  it("uses the singular headline for a single duplicate (F29)", () => {
    renderDuplicateBanner(container, { count: 1 });
    expect(container.querySelector(".qal-duplicate-headline").textContent).toBe(
      "1 scheda doppia",
    );
  });

  it("lists each duplicated page with its extra copies, then the remainder (F29)", () => {
    renderDuplicateBanner(container, {
      count: 5,
      groups: [
        { title: "A", url: "https://a.com", extra: 2 },
        { title: "B", url: "https://b.com", extra: 1 },
      ],
      more: 3,
    });
    const items = [...container.querySelectorAll(".qal-duplicate-list li")].map(
      (li) => li.textContent,
    );
    expect(items).toEqual(["A (2 in più)", "B (1 in più)", "e altre 3 pagine"]);
  });

  it("uses the singular for exactly one more page (F29)", () => {
    renderDuplicateBanner(container, {
      count: 3,
      groups: [{ title: "A", url: "https://a.com", extra: 2 }],
      more: 1,
    });
    const items = [...container.querySelectorAll(".qal-duplicate-list li")].map(
      (li) => li.textContent,
    );
    expect(items).toEqual(["A (2 in più)", "e un'altra pagina"]);
  });

  it("omits the remainder line when nothing is left out", () => {
    renderDuplicateBanner(container, {
      count: 2,
      groups: [{ title: "A", url: "https://a.com", extra: 2 }],
      more: 0,
    });
    expect(container.querySelectorAll(".qal-duplicate-list li")).toHaveLength(1);
  });

  it("inserts banner at top of container", () => {
    container.appendChild(document.createElement("div"));
    renderDuplicateBanner(container, { count: 2 });
    expect(container.firstChild.className).toBe("qal-duplicate-banner");
  });

  it("does not render for count <= 0", () => {
    renderDuplicateBanner(container, { count: 0 });
    expect(container.querySelector(".qal-duplicate-banner")).toBeNull();
  });

  it("removes existing banner before adding new one", () => {
    renderDuplicateBanner(container, { count: 2 });
    renderDuplicateBanner(container, { count: 5 });
    const banners = container.querySelectorAll(".qal-duplicate-banner");
    expect(banners).toHaveLength(1);
    expect(
      banners[0].querySelector(".qal-duplicate-headline").textContent,
    ).toBe("5 schede doppie");
  });
});

describe("renderGroupedResults", () => {
  let container;

  beforeEach(() => {
    container = document.createElement("div");
  });

  it("groups tabs by domain", () => {
    const results = {
      tabs: [
        { id: 1, title: "GH 1", url: "https://github.com/a", favIconUrl: null },
        { id: 2, title: "GH 2", url: "https://github.com/b", favIconUrl: null },
        { id: 3, title: "SO", url: "https://stackoverflow.com/q", favIconUrl: null },
      ],
      bookmarks: [],
      history: [],
    };

    renderGroupedResults(container, results, "", 0);

    const domainGroups = container.querySelectorAll(".qal-domain-group");
    expect(domainGroups).toHaveLength(2);
  });

  it("shows domain label in group header", () => {
    const results = {
      tabs: [
        { id: 1, title: "T", url: "https://github.com", favIconUrl: null },
      ],
      bookmarks: [],
      history: [],
    };

    renderGroupedResults(container, results, "", 0);

    const label = container.querySelector(".qal-domain-label");
    expect(label.textContent).toBe("github.com");
  });

  it("shows close-all button with domain data attribute", () => {
    const results = {
      tabs: [
        { id: 1, title: "T", url: "https://test.com", favIconUrl: null },
      ],
      bookmarks: [],
      history: [],
    };

    renderGroupedResults(container, results, "", 0);

    const closeBtn = container.querySelector(".qal-domain-close-all");
    expect(closeBtn).toBeTruthy();
    expect(closeBtn.dataset.domain).toBe("test.com");
  });

  it("keeps the listbox free of focusable controls (axe aria-required-children)", () => {
    const results = {
      tabs: [{ id: 1, title: "T", url: "https://test.com", favIconUrl: null }],
      bookmarks: [],
      history: [],
    };

    renderGroupedResults(container, results, "", 0);

    const closeAll = container.querySelector(".qal-domain-close-all");
    expect(closeAll.tagName).toBe("SPAN");
    expect(closeAll.getAttribute("aria-hidden")).toBe("true");
    expect(closeAll.title).toContain("test.com");
    expect(container.querySelectorAll("button, a[href], input, [tabindex]")).toHaveLength(0);
  });

  it("renders bookmarks and history sections normally", () => {
    const results = {
      tabs: [],
      bookmarks: [{ id: "b1", title: "BM", url: "https://bm.com" }],
      history: [{ id: "h1", title: "H", url: "https://h.com" }],
    };

    renderGroupedResults(container, results, "", 0);

    const sections = container.querySelectorAll(".qal-section");
    expect([...sections].map((el) => el.dataset.section)).toEqual([
      "bookmarks",
      "history",
    ]);
  });

  it("shows no-results with the query for empty results", () => {
    renderGroupedResults(
      container,
      { tabs: [], bookmarks: [], history: [] },
      "test",
      -1,
    );
    expect(container.querySelector(".qal-empty-message").textContent).toBe(
      "Nessun risultato per \u00abtest\u00bb",
    );
    expect(container.getAttribute("role")).toBe("status");
  });

  it("maintains correct global indexing across domain groups", () => {
    const results = {
      tabs: [
        { id: 1, title: "A", url: "https://a.com", favIconUrl: null },
        { id: 2, title: "B", url: "https://b.com", favIconUrl: null },
      ],
      bookmarks: [{ id: "b1", title: "C", url: "https://c.com" }],
      history: [],
    };

    renderGroupedResults(container, results, "", 0);

    const items = [...container.querySelectorAll(".qal-result-item")];
    expect(items.map((el) => [el.dataset.id, el.dataset.index])).toEqual([
      ["1", "0"],
      ["2", "1"],
      ["b1", "2"],
    ]);
  });
});

describe("groupTabsByDomain", () => {
  it("groups tabs by hostname", () => {
    const tabs = [
      { url: "https://github.com/a" },
      { url: "https://github.com/b" },
      { url: "https://google.com" },
    ];

    const groups = groupTabsByDomain(tabs);
    expect(groups).toHaveLength(2);
    expect(groups[0].domain).toBe("github.com");
    expect(groups[0].tabs).toHaveLength(2);
    expect(groups[1].domain).toBe("google.com");
  });

  it("handles invalid URLs", () => {
    const tabs = [{ url: "not-a-url" }];
    const groups = groupTabsByDomain(tabs);
    expect(groups[0].domain).toBe("other");
  });

  it("handles empty array", () => {
    expect(groupTabsByDomain([])).toHaveLength(0);
  });

  it("preserves tab order within groups", () => {
    const tabs = [
      { id: 1, url: "https://a.com/first" },
      { id: 2, url: "https://a.com/second" },
    ];
    const groups = groupTabsByDomain(tabs);
    expect(groups[0].tabs[0].id).toBe(1);
    expect(groups[0].tabs[1].id).toBe(2);
  });
});

describe("renderResults with fuzzy highlighting", () => {
  it("highlights fuzzy matches in tab titles", () => {
    const container = document.createElement("div");
    const results = {
      tabs: [
        { id: 1, title: "Facebook", url: "https://fb.com", favIconUrl: null },
      ],
      bookmarks: [],
      history: [],
    };

    renderResults(container, results, "fbk", 0);

    const title = container.querySelector(".qal-result-title");
    expect(title.innerHTML).toBe(
      '<mark class="qal-highlight">F</mark>ace<mark class="qal-highlight">b</mark>oo<mark class="qal-highlight">k</mark>',
    );
  });

  it("orders sections tabs, bookmarks, history whatever the key order of the results", () => {
    const container = document.createElement("div");
    const results = {
      history: [{ id: "h", title: "H", url: "https://h.com" }],
      bookmarks: [{ id: "b", title: "B", url: "https://b.com" }],
      tabs: [{ id: 1, title: "T", url: "https://t.com", favIconUrl: null }],
    };

    renderResults(container, results, "", 0);

    expect(
      [...container.querySelectorAll(".qal-section")].map((el) => el.dataset.section),
    ).toEqual(["tabs", "bookmarks", "history"]);
    expect(
      [...container.querySelectorAll(".qal-result-item")].map((el) => el.dataset.index),
    ).toEqual(["0", "1", "2"]);
  });

  it("echoes the query when nothing matches", () => {
    const container = document.createElement("div");
    renderResults(container, { tabs: [], bookmarks: [], history: [] }, "zzz", -1);
    expect(container.querySelector(".qal-empty-message").textContent).toBe(
      "Nessun risultato per \u00abzzz\u00bb",
    );
  });
});
