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
