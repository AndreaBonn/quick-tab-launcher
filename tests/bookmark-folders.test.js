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
