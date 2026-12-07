import { beforeEach, afterEach, describe, expect, it, vi } from "vitest";
import { createBrowserMock } from "./helpers/load-launcher.js";

for (const file of ["config-storage", "search-utils", "fuzzy", "i18n", "icons", "hints", "render-utils", "render-states", "render-views", "render-folders", "panel-extras", "commands", "bookmark-folders", "panel-view", "panel-actions"]) {
  Object.assign(globalThis, require(`../src/${file}.js`));
}

const bookmarks = (prefix, count) => Array.from({ length: count }, (_, i) => ({ id: `${prefix}${i}`, title: `${prefix} ${i}`, url: `https://${prefix}${i}.example.com/` }));
const replyOf = (...sizes) => ({
  recursive: true, segments: ["d"], matched: sizes.length, hidden: 0,
  groups: sizes.map((size, i) => ({ folderId: `f${i}`, path: [`Folder ${i}`], bookmarks: bookmarks(`g${i}b`, size) })),
});

function setup(replies = {}) {
  const state = createPanelState();
  const elements = Object.fromEntries(["input", "results", "footer", "toastSlot", "groupToggle", "fulltextToggle"].map((name) => [name, document.createElement(name === "input" ? "input" : "div")]));
  document.body.append(elements.results);
  elements.results.activeDescendantOwner = elements.input;
  const hooks = Object.fromEntries(["close", "afterNavigate", "runCommand", "onNothingToConfirm", "onQueryChange", "onActiveTabState"].map((name) => [name, vi.fn()]));
  hooks.isActive = vi.fn(() => true);
  globalThis.browser = createBrowserMock({ "open-bookmarks": { opened: 0, skipped: 0 }, ...replies });
  const { createPanelController } = require("../src/panel-controller.js");
  return { state, elements, hooks, controller: createPanelController({ state, elements, hooks }) };
}
async function showFolders(panel) {
  panel.elements.input.value = "//d";
  panel.controller.handleInput();
  await vi.advanceTimersByTimeAsync(QAL_CONFIG.DEBOUNCE_MS);
}
function key(panel, value, extra = {}) {
  const event = new KeyboardEvent("keydown", { key: value, cancelable: true, ...extra });
  panel.controller.handleKeydown(event);
  return event;
}
const altEnter = (panel) => key(panel, "Enter", { altKey: true });
const opens = () => browser.runtime.sendMessage.mock.calls.map(([m]) => m).filter((m) => m.action === "open-bookmarks");
const toast = (panel) => panel.elements.toastSlot.textContent;

describe("open all bookmarks of a folder group (Alt+Enter)", () => {
  beforeEach(() => { vi.useFakeTimers(); setLocaleFromStorage("en"); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); delete globalThis.browser; });

  it("opens a group of 10 at once, only the group of the selected row, and keeps the panel open", async () => {
    const panel = setup({ "search-folders": replyOf(3, 10), "open-bookmarks": { opened: 10, skipped: 0 } });
    await showFolders(panel);
    panel.state.selectedIndex = 5;
    const event = altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(event.defaultPrevented).toBe(true);
    expect(opens()).toEqual([{ action: "open-bookmarks", urls: replyOf(3, 10).groups[1].bookmarks.map((b) => b.url) }]);
    expect(panel.hooks.close).not.toHaveBeenCalled();
    expect(panel.elements.results.querySelector(".qal-confirm")).toBeNull();
    expect(toast(panel)).toContain("Opened 10 bookmarks");
  });

  it("asks to confirm a group of 11, then opens on the second press", async () => {
    const panel = setup({ "search-folders": replyOf(11), "open-bookmarks": { opened: 11, skipped: 0 } });
    await showFolders(panel);
    altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(opens()).toHaveLength(0);
    expect(panel.state.pendingConfirmId).toBe("open-folder:f0");
    expect(panel.elements.results.querySelector(".qal-confirm").textContent).toContain("11 bookmarks");
    altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(opens()).toHaveLength(1);
    expect(opens()[0].urls).toHaveLength(11);
    expect(panel.state.pendingConfirmId).toBeNull();
    expect(panel.elements.results.querySelector(".qal-confirm")).toBeNull();
  });

  it.each([
    ["Escape", (panel) => key(panel, "Escape")],
    ["a selection change", (panel) => key(panel, "ArrowDown")],
    ["an input change", (panel) => { panel.elements.input.value = "//de"; panel.controller.handleInput(); }],
  ])("%s cancels the pending confirmation", async (_name, cancel) => {
    const panel = setup({ "search-folders": replyOf(11) });
    await showFolders(panel);
    altEnter(panel);
    expect(panel.state.pendingConfirmId).toBe("open-folder:f0");
    cancel(panel);
    expect(panel.state.pendingConfirmId).toBeNull();
    expect(panel.elements.results.querySelector(".qal-confirm")).toBeNull();
    await vi.advanceTimersByTimeAsync(QAL_CONFIG.DEBOUNCE_MS);
    expect(opens()).toHaveLength(0);
    expect(panel.hooks.close).not.toHaveBeenCalled();
  });

  it("reports skipped bookmarks in the toast with the right plural", async () => {
    const panel = setup({ "search-folders": replyOf(3), "open-bookmarks": { opened: 1, skipped: 2 } });
    await showFolders(panel);
    altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(toast(panel)).toBe("Opened 1 bookmark, 2 not opened");
  });

  it("tells the user when the request fails", async () => {
    const panel = setup({ "search-folders": replyOf(3), "open-bookmarks": () => { throw new Error("boom"); } });
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await showFolders(panel);
    altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(toast(panel)).toBe(t("done.failed"));
  });

  it("ignores a second press while the first request is in flight", async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const panel = setup({ "search-folders": replyOf(3), "open-bookmarks": () => pending });
    await showFolders(panel);
    altEnter(panel);
    altEnter(panel);
    release({ opened: 3, skipped: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(opens()).toHaveLength(1);
  });

  it("leaves Alt+Enter outside folder mode identical to Enter (I4)", async () => {
    const panel = setup({ search: () => ({ tabs: [], history: [], bookmarks: [{ id: "b", title: "Example", url: "https://example.com" }] }) });
    panel.elements.input.value = "exam";
    panel.controller.handleInput();
    await vi.advanceTimersByTimeAsync(QAL_CONFIG.DEBOUNCE_MS);
    altEnter(panel);
    expect(opens()).toHaveLength(0);
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ action: "navigate", url: "https://example.com", openInCurrent: true }));
  });

  it("plain Enter in folder mode still navigates and never opens the group", async () => {
    const panel = setup({ "search-folders": replyOf(3) });
    await showFolders(panel);
    key(panel, "Enter");
    expect(opens()).toHaveLength(0);
    expect(browser.runtime.sendMessage).toHaveBeenCalledWith(expect.objectContaining({ action: "navigate", type: "bookmark" }));
  });
});

