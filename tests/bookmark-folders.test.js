import { describe, expect, it } from "vitest";

const { buildFolderIndex, folderPathOf } = require("../src/bookmark-folders.js");

const tree = [{
  id: "root", title: "", type: "folder", children: [
    { id: "toolbar", title: "Bookmarks Toolbar", type: "folder", children: [
      { id: "direct", title: "Direct", type: "bookmark", url: "https://example.com" },
      { id: "separator", title: "", type: "separator" },
      { id: "design", title: "Design", type: "folder", children: [
        { id: "color", title: "Color", type: "folder", children: [
          { id: "nested", title: "Nested", type: "bookmark", url: "https://example.org" },
        ] },
      ] },
    ] },
    { id: "menu", title: "Bookmarks Menu", type: "folder", children: [
      { id: "projects", title: "Projects", type: "folder", children: [] },
    ] },
  ],
}];

describe("bookmark folder paths", () => {
  it("returns the containing folder path for bookmarks and the folder path for folders", () => {
    const index = buildFolderIndex(tree);
    expect(folderPathOf(index, "nested")).toEqual(["Design", "Color"]);
    expect(folderPathOf(index, "color")).toEqual(["Design", "Color"]);
    expect(folderPathOf(index, "projects")).toEqual(["Projects"]);
  });

  it("shows a system folder itself but omits it from descendant paths", () => {
    const index = buildFolderIndex(tree);
    expect(folderPathOf(index, "toolbar")).toEqual(["Bookmarks Toolbar"]);
    expect(folderPathOf(index, "menu")).toEqual(["Bookmarks Menu"]);
    expect(folderPathOf(index, "direct")).toEqual(["Bookmarks Toolbar"]);
    expect(folderPathOf(index, "design")).toEqual(["Design"]);
  });

  it("returns an empty path for the root, separators, and unknown ids", () => {
    const index = buildFolderIndex(tree);
    expect(folderPathOf(index, "root")).toEqual([]);
    expect(folderPathOf(index, "separator")).toEqual([]);
    expect(folderPathOf(index, "missing")).toEqual([]);
    expect(folderPathOf(buildFolderIndex([]), "nested")).toEqual([]);
  });
});

describe("folder query parsing", () => {
  const { parseFolderQuery, isFolderMode } = require("../src/bookmark-folders.js");

  it.each([
    ["/des", false, ["des"]],
    ["//des/col", true, ["des", "col"]],
    ["  /x", false, ["x"]],
    ["/design/", false, ["design"]],
    ["///x", true, ["x"]],
    ["/", false, []],
    ["//", true, []],
    ["/  design / / color  ", false, ["design", "color"]],
  ])("parses %s as a folder query", (query, recursive, segments) => {
    expect(isFolderMode(query)).toBe(true);
    expect(parseFolderQuery(query)).toEqual({ recursive, segments });
  });

  it.each([">x", "a/b", "  >x", ""])("does not parse %s as a folder query", (query) => {
    expect(isFolderMode(query)).toBe(false);
    expect(parseFolderQuery(query)).toBeNull();
  });
});

describe("folder matching", () => {
  it("orders prefixes before substrings and follows descendant segments", () => {
    const { matchFolders } = require("../src/bookmark-folders.js");
    const sample = [{ id: "root", children: [{ id: "sys", title: "System", children: [
      { id: "codes", title: "Codes", children: [] },
      { id: "design", title: "Design", children: [{ id: "ui", title: "UI", children: [
        { id: "color", title: "Color", children: [] },
      ] }] },
    ] }] }];
    const index = buildFolderIndex(sample);
    expect(matchFolders(index, ["des"]).map((node) => node.id)).toEqual(["design", "codes"]);
    expect(matchFolders(index, ["DESIGN", "color"]).map((node) => node.id)).toEqual(["color"]);
    expect(matchFolders(index, ["color", "design"])).toEqual([]);
    expect(matchFolders(index, ["dsg"])).toEqual([]);
    const ordered = buildFolderIndex([{ id: "root", children: [
      { id: "a", title: "Codes", children: [{ id: "first", title: "Color", children: [] }] },
      { id: "b", title: "Design", children: [{ id: "second", title: "Color", children: [] }] },
    ] }]);
    expect(matchFolders(ordered, ["des", "color"]).map((node) => node.id)).toEqual(["first", "second"]);
  });
});

describe("folder groups", () => {
  it("collects direct or recursive bookmarks once, in display order", () => {
    const { collectFolderGroups } = require("../src/bookmark-folders.js");
    const index = buildFolderIndex(tree);
    const design = tree[0].children[0].children[2];
    const color = design.children[0];
    expect(collectFolderGroups(index, [design], { recursive: false, limit: 50 }))
      .toEqual({ groups: [], hidden: 0 });
    expect(collectFolderGroups(index, [design, color], { recursive: true, limit: 50 }))
      .toEqual({ groups: [{ folderId: "color", path: ["Design", "Color"], bookmarks: [
        { id: "nested", title: "Nested", url: "https://example.org" },
      ] }], hidden: 0 });
  });

  it("cuts the total at the limit across groups and counts hidden bookmarks", () => {
    const { collectFolderGroups } = require("../src/bookmark-folders.js");
    const folders = Array.from({ length: 3 }, (_, group) => ({ id: `f${group}`, title: `F${group}`,
      children: Array.from({ length: 30 }, (_, n) => ({ id: `${group}-${n}`, title: `${n}`, url: `https://${n}.example` })) }));
    const index = buildFolderIndex([{ id: "root", children: folders }]);
    const result = collectFolderGroups(index, folders, { recursive: false, limit: 50 });
    expect(result.groups.map((group) => group.bookmarks.length)).toEqual([30, 20]);
    expect(result.hidden).toBe(40);
  });
});

describe("folder groups on a tree with direct bookmarks at two levels (R3, R4)", () => {
  const { matchFolders, collectFolderGroups } = require("../src/bookmark-folders.js");
  const nested = [{ id: "root", children: [{ id: "toolbar", title: "Toolbar", children: [
    { id: "design", title: "Design", children: [
      { id: "figma", title: "Figma", url: "https://figma.com" },
      { id: "color", title: "Color", children: [
        { id: "coolors", title: "Coolors", url: "https://coolors.co" },
      ] },
    ] },
  ] }] }];

  it("lists parent then child as two groups for // and only the parent for /", () => {
    const index = buildFolderIndex(nested);
    const found = matchFolders(index, ["design"]);

    const recursive = collectFolderGroups(index, found, { recursive: true, limit: 50 });
    const direct = collectFolderGroups(index, found, { recursive: false, limit: 50 });

    expect(recursive.groups).toEqual([
      { folderId: "design", path: ["Design"], bookmarks: [
        { id: "figma", title: "Figma", url: "https://figma.com" },
      ] },
      { folderId: "color", path: ["Design", "Color"], bookmarks: [
        { id: "coolors", title: "Coolors", url: "https://coolors.co" },
      ] },
    ]);
    expect(direct.groups).toEqual([
      { folderId: "design", path: ["Design"], bookmarks: [
        { id: "figma", title: "Figma", url: "https://figma.com" },
      ] },
    ]);
  });

  it("matches only folders by title, never a bookmark or separator named like the term", () => {
    const withNoise = [{ id: "root", children: [
      { id: "docs", title: "Design docs", type: "bookmark", url: "https://docs.example" },
      { id: "sep", title: "Design", type: "separator" },
      { id: "folder", title: "Design", type: "folder", children: [
        { id: "inner", title: "Design docs", type: "bookmark", url: "https://inner.example" },
      ] },
    ] }];
    const index = buildFolderIndex(withNoise);

    expect(matchFolders(index, ["design"]).map((node) => node.id)).toEqual(["folder"]);
    expect(matchFolders(index, ["docs"])).toEqual([]);
  });
});

describe("untitled folders keep their true (empty) title", () => {
  const untitled = [{ id: "r", title: "", type: "folder", children: [
    { id: "tb", title: "Toolbar", type: "folder", children: [
      { id: "blank", title: "", type: "folder", children: [
        { id: "b1", title: "B", type: "bookmark", url: "https://b.example" },
      ] },
    ] },
  ] }];

  it("does not match a search term against a placeholder text", () => {
    const { matchFolders } = require("../src/bookmark-folders.js");
    const index = buildFolderIndex(untitled);
    expect(folderPathOf(index, "blank")).toEqual([""]);
    expect(matchFolders(index, ["senza"]).map((n) => n.id)).toEqual([]);
    expect(matchFolders(index, ["untitled"]).map((n) => n.id)).toEqual([]);
  });
});
