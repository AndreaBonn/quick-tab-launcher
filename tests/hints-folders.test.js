import { describe, it, expect, beforeEach } from "vitest";

const { getFooterHints, renderFooterHints } = require("../src/hints.js");
const { t, setLocaleFromStorage } = require("../src/i18n.js");

globalThis.t = t;

describe("folders mode footer hints", () => {
  beforeEach(() => setLocaleFromStorage("en"));

  it("has its own set instead of the recent fallback", () => {
    const ids = getFooterHints("folders", false).map((h) => h.id);
    expect(ids).toEqual(["enter-open", "open-all", "navigate", "help"]);
    expect(ids).not.toEqual(getFooterHints("recent", false).map((h) => h.id));
  });

  it("lists the slash in the full list", () => {
    const hint = getFooterHints("search", true).find((h) => h.id === "folders");
    expect(hint.keys).toEqual(["/"]);
    expect(getFooterHints("search", false).some((h) => h.id === "folders")).toBe(false);
  });

  it("shows Alt+Enter as open all in the folders set and the full list only", () => {
    const hint = getFooterHints("folders", false).find((h) => h.id === "open-all");
    expect(hint.keys).toEqual(["Alt", "↵"]);
    expect(getFooterHints("folders", true).some((h) => h.id === "open-all")).toBe(true);
    for (const mode of ["recent", "search", "commands"]) {
      expect(getFooterHints(mode, false).some((h) => h.id === "open-all")).toBe(false);
    }
  });

  it("renders the open all label with platform key names in both languages", () => {
    const footer = document.createElement("div");
    renderFooterHints(footer, { mode: "folders", expanded: false, isMac: true });
    expect(footer.textContent).toContain("⌥↵ open all");
    setLocaleFromStorage("it");
    renderFooterHints(footer, { mode: "folders", expanded: false, isMac: false });
    expect(footer.textContent).toContain("Alt↵ apri tutti");
  });

  it("renders the folders label in both languages", () => {
    const footer = document.createElement("div");
    renderFooterHints(footer, { mode: "search", expanded: true, isMac: false });
    expect(footer.textContent).toContain("folders");
    setLocaleFromStorage("it");
    renderFooterHints(footer, { mode: "search", expanded: true, isMac: false });
    expect(footer.textContent).toContain("cartelle");
  });
});
