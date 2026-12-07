import { describe, it, expect, beforeEach } from "vitest";

const {
  escapeHtml,
  highlightMatch,
  formatUrl,
} = require("../src/search-utils.js");
const { fuzzyMatch, highlightFuzzyMatch } = require("../src/fuzzy.js");
const { t, tCount, setLocaleFromStorage } = require("../src/i18n.js");

globalThis.escapeHtml = escapeHtml;
globalThis.highlightMatch = highlightMatch;
globalThis.formatUrl = formatUrl;
globalThis.fuzzyMatch = fuzzyMatch;
globalThis.highlightFuzzyMatch = highlightFuzzyMatch;
globalThis.t = t;
globalThis.tCount = tCount;

Object.assign(
  globalThis,
  require("../src/render-utils.js"),
  require("../src/render-states.js"),
);
const { renderFolderView } = require("../src/render-folders.js");

function bm(id) {
  return { id, title: `Title ${id}`, url: `https://site${id}.com/` };
}

function makeReply(overrides = {}) {
  return {
    recursive: false,
    segments: ["design"],
    matched: 2,
    groups: [
      { folderId: "f1", path: ["Design", "Color"], bookmarks: [bm("a"), bm("b")] },
      { folderId: "f2", path: ["Design", "Type"], bookmarks: [bm("c")] },
    ],
    hidden: 0,
    ...overrides,
  };
}

describe("renderFolderView", () => {
  let container;

  beforeEach(() => {
    container = document.createElement("div");
    setLocaleFromStorage("en");
  });

  it("renders one group per folder with a path header", () => {
    renderFolderView(container, makeReply(), "/design", 0);
    const groups = container.querySelectorAll(".qal-folder-group");
    expect(groups).toHaveLength(2);
    expect(groups[0].dataset.folderId).toBe("f1");
    expect(
      groups[0].querySelector(".qal-folder-header").textContent,
    ).toContain("Design › Color");
  });

  it("shows the count of shown bookmarks in the header", () => {
    renderFolderView(container, makeReply(), "/design", 0);
    const counts = [...container.querySelectorAll(".qal-folder-count")].map(
      (el) => el.textContent,
    );
    expect(counts).toEqual(["2", "1"]);
  });

  it("assigns contiguous data-index across groups in order", () => {
    renderFolderView(container, makeReply(), "/design", 0);
    const items = container.querySelectorAll('[role="option"]');
    expect([...items].map((el) => el.dataset.index)).toEqual(["0", "1", "2"]);
    expect(items[2].dataset.id).toBe("c");
  });

  it("marks the selected row", () => {
    renderFolderView(container, makeReply(), "/design", 2);
    const selected = container.querySelector('[aria-selected="true"]');
    expect(selected.dataset.index).toBe("2");
  });

  it("shows a non-selectable note with N when bookmarks are hidden", () => {
    renderFolderView(container, makeReply({ hidden: 40 }), "/design", 0);
    const note = container.querySelector(".qal-folder-more");
    expect(note.textContent).toContain("40");
    expect(note.getAttribute("role")).not.toBe("option");
    expect(note.hasAttribute("data-index")).toBe(false);
    expect(container.querySelectorAll('[role="option"]')).toHaveLength(3);
  });

  it("shows no note when nothing is hidden", () => {
    renderFolderView(container, makeReply(), "/design", 0);
    expect(container.querySelector(".qal-folder-more")).toBeNull();
  });

  it("does not inject folder names as markup", () => {
    const reply = makeReply({
      groups: [{ folderId: "x", path: ["<b>Bad</b>"], bookmarks: [bm("a")] }],
    });
    renderFolderView(container, reply, "/x", 0);
    expect(container.querySelector(".qal-folder-header b")).toBeNull();
    expect(container.querySelector(".qal-folder-header").textContent).toContain(
      "<b>Bad</b>",
    );
  });

  it("falls back safely on null or empty groups", () => {
    expect(() => renderFolderView(container, null, "/x", 0)).not.toThrow();
    expect(container.querySelectorAll(".qal-folder-group")).toHaveLength(0);
    renderFolderView(container, makeReply({ groups: [] }), "/x", 0);
    expect(container.querySelectorAll(".qal-folder-group")).toHaveLength(0);
  });

  describe("states", () => {
    it("shows the guide when there is no reply yet", () => {
      renderFolderView(container, null, "/", -1);
      const text = container.textContent;
      expect(text).toContain("/design/color");
      expect(text).toContain("//");
      expect(container.getAttribute("role")).toBe("status");
    });

    it("names the last segment when no folder matches", () => {
      const reply = makeReply({ matched: 0, groups: [], segments: ["design", "zzz"] });
      renderFolderView(container, reply, "/design/zzz", -1);
      expect(container.textContent).toBe("No folder contains \u00abzzz\u00bb");
    });

    it("names nothing when the reply carries no segments", () => {
      renderFolderView(container, makeReply({ matched: 0, groups: [], segments: undefined }), "/", -1);
      expect(container.textContent).toBe("No folder contains \u00ab\u00bb");
      renderFolderView(container, makeReply({ matched: 0, groups: [], segments: ["x"] }), "/x", -1);
      expect(container.textContent).toBe("No folder contains \u00abx\u00bb");
    });

    it("shows a dedicated message when folders match but hold no bookmarks", () => {
      renderFolderView(container, makeReply({ groups: [], matched: 2 }), "/design", -1);
      expect(container.textContent).toContain("no bookmarks");
      expect(container.textContent).not.toContain("No folder contains");
    });

    it("does not inject the term as markup", () => {
      const reply = makeReply({ matched: 0, groups: [], segments: ["<b>x</b>"] });
      renderFolderView(container, reply, "/<b>x</b>", -1);
      expect(container.querySelector("b")).toBeNull();
      expect(container.textContent).toContain("<b>x</b>");
    });
  });
});
