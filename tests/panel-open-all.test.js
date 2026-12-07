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
function wire(panel) {
  panel.elements.results.addEventListener("click", (e) => panel.controller.handleResultClick(e));
}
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
    expect(toast(panel)).toBe("Bookmarks opened: 1, not opened: 2");
  });

  it("agrees with a single skipped bookmark", async () => {
    const panel = setup({ "search-folders": replyOf(3), "open-bookmarks": { opened: 2, skipped: 1 } });
    await showFolders(panel);
    altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(toast(panel)).toBe("Bookmarks opened: 2, not opened: 1");
  });

  it("reports a failure when the background answers with an error", async () => {
    const panel = setup({ "search-folders": replyOf(3), "open-bookmarks": { error: "unavailable" } });
    await showFolders(panel);
    altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(toast(panel)).toBe(t("done.failed"));
    expect(toast(panel)).not.toContain("opened");
  });

  it("reports a failure when the background gives no answer", async () => {
    const panel = setup({ "search-folders": replyOf(3), "open-bookmarks": () => undefined });
    await showFolders(panel);
    altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(toast(panel)).toBe(t("done.failed"));
  });

  it("shows no toast when the panel closed before the reply, and can open again", async () => {
    let release;
    const pending = new Promise((resolve) => { release = resolve; });
    const panel = setup({ "search-folders": replyOf(3), "open-bookmarks": () => pending });
    await showFolders(panel);
    altEnter(panel);
    panel.hooks.isActive.mockReturnValue(false);
    release({ opened: 3, skipped: 0 });
    await vi.advanceTimersByTimeAsync(0);
    expect(toast(panel)).toBe("");
    expect(panel.state.isOpeningFolder).toBe(false);
    panel.hooks.isActive.mockReturnValue(true);
    altEnter(panel);
    await vi.advanceTimersByTimeAsync(0);
    expect(opens()).toHaveLength(2);
    expect(toast(panel)).toContain("Opened 3 bookmarks");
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

describe("open-all icon in the folder header", () => {
  beforeEach(() => { vi.useFakeTimers(); setLocaleFromStorage("en"); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); document.body.replaceChildren(); delete globalThis.browser; });
  const icons = (panel) => panel.elements.results.querySelectorAll(".qal-folder-open-all");
  const press = (el) => el.dispatchEvent(new MouseEvent("click", { bubbles: true }));

  it("renders one hidden-from-AT icon per group with a descriptive title", async () => {
    const panel = setup({ "search-folders": replyOf(2, 3) });
    await showFolders(panel);
    expect(icons(panel)).toHaveLength(2);
    expect(icons(panel)[1].getAttribute("aria-hidden")).toBe("true");
    expect(icons(panel)[1].title).toBe("Open all bookmarks in Folder 1");
    expect(icons(panel)[1].closest(".qal-folder-header")).not.toBeNull();
  });

  it("opens a small group from its first row and moves the selection there", async () => {
    const panel = setup({ "search-folders": replyOf(2, 3), "open-bookmarks": { opened: 3, skipped: 0 } });
    await showFolders(panel);
    wire(panel);
    press(icons(panel)[1]);
    await vi.advanceTimersByTimeAsync(0);
    expect(panel.state.selectedIndex).toBe(2);
    expect(opens()).toEqual([{ action: "open-bookmarks", urls: replyOf(2, 3).groups[1].bookmarks.map((b) => b.url) }]);
    expect(browser.runtime.sendMessage).not.toHaveBeenCalledWith(expect.objectContaining({ action: "navigate" }));
  });

  it("asks on the first click of a large group and opens on the second", async () => {
    const panel = setup({ "search-folders": replyOf(11), "open-bookmarks": { opened: 11, skipped: 0 } });
    await showFolders(panel);
    wire(panel);
    press(icons(panel)[0]);
    expect(opens()).toHaveLength(0);
    expect(panel.elements.results.querySelector(".qal-confirm")).not.toBeNull();
    press(icons(panel)[0]);
    await vi.advanceTimersByTimeAsync(0);
    expect(opens()).toHaveLength(1);
  });

  it("keeps the current row when it already belongs to the clicked group", async () => {
    const panel = setup({ "search-folders": replyOf(11) });
    await showFolders(panel);
    wire(panel);
    key(panel, "ArrowDown");
    press(icons(panel)[0]);
    expect(panel.state.selectedIndex).toBe(1);
    expect(panel.state.pendingConfirmId).toBe("open-folder:f0");
  });

  it("clicking the header text neither opens nor navigates", async () => {
    const panel = setup({ "search-folders": replyOf(3) });
    await showFolders(panel);
    wire(panel);
    browser.runtime.sendMessage.mockClear();
    press(panel.elements.results.querySelector(".qal-folder-label"));
    await vi.advanceTimersByTimeAsync(0);
    expect(browser.runtime.sendMessage).not.toHaveBeenCalled();
    expect(panel.state.pendingConfirmId).toBeNull();
  });
});
