import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";

const { normalizeUrl } = require("../src/search-utils.js");

globalThis.normalizeUrl = normalizeUrl;

function createBrowserMock() {
  return {
    tabs: {
      query: vi.fn().mockResolvedValue([]),
      update: vi.fn().mockResolvedValue({}),
      remove: vi.fn().mockResolvedValue(undefined),
      duplicate: vi.fn().mockResolvedValue({}),
      move: vi.fn().mockResolvedValue({}),
    },
    sessions: {
      getRecentlyClosed: vi.fn().mockResolvedValue([]),
      restore: vi.fn().mockResolvedValue(undefined),
    },
  };
}

let browserMock;

function loadTabCommands() {
  browserMock = createBrowserMock();
  globalThis.browser = browserMock;
  delete require.cache[require.resolve("../background/tab-commands.js")];
  return require("../background/tab-commands.js");
}

const CURRENT_WINDOW_ID = 1;
const OTHER_WINDOW_ID = 2;

// tabs.query that honours currentWindow, active and pinned, like the real API
function queryHonouringFilter(tabs) {
  return vi.fn(async (filter = {}) =>
    tabs.filter((tab) => {
      const inCurrentWindow = tab.windowId === CURRENT_WINDOW_ID;
      if (filter.currentWindow !== undefined && filter.currentWindow !== inCurrentWindow) return false;
      if (filter.active !== undefined && filter.active !== Boolean(tab.active)) return false;
      if (filter.pinned !== undefined && filter.pinned !== Boolean(tab.pinned)) return false;
      return true;
    }),
  );
}

function givenTabs(tabs) {
  browserMock.tabs.query = queryHonouringFilter(tabs);
}

describe("executeCommand", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("returns success false for unknown command", async () => {
    const result = await mod.executeCommand("unknown");
    expect(result.success).toBe(false);
  });

  it("returns success true for valid command", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, active: true, pinned: false },
    ]);
    const result = await mod.executeCommand("close-other-tabs");
    expect(result.success).toBe(true);
  });
});

describe("executeCommand dispatch", () => {
  let mod;
  const activeInBothWindows = [
    { id: 5, windowId: CURRENT_WINDOW_ID, active: true },
    { id: 99, windowId: OTHER_WINDOW_ID, active: true },
  ];

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it.each([
    ["mute-tab", "update", [[5, { muted: true }]]],
    ["unmute-tab", "update", [[5, { muted: false }]]],
    ["pin-tab", "update", [[5, { pinned: true }]]],
    ["unpin-tab", "update", [[5, { pinned: false }]]],
    ["duplicate-tab", "duplicate", [[5]]],
  ])(
    "%s acts on the active tab of the current window via tabs.%s",
    async (commandId, method, expectedCalls) => {
      givenTabs(activeInBothWindows);

      await mod.executeCommand(commandId);

      expect(browserMock.tabs[method].mock.calls).toEqual(expectedCalls);
    },
  );

  it("sort-tabs-title moves the current window's unpinned tabs in title order", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, title: "Beta" },
      { id: 2, windowId: CURRENT_WINDOW_ID, title: "Alpha" },
    ]);

    await mod.executeCommand("sort-tabs-title");

    expect(browserMock.tabs.move.mock.calls).toEqual([
      [2, { index: 0 }],
      [1, { index: 1 }],
    ]);
  });

  it("close-other-tabs reports how many tabs it closed", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID },
    ]);

    const result = await mod.executeCommand("close-other-tabs");

    expect(result).toEqual({ success: true, closed: 1 });
  });

  it("close-duplicates reports how many copies it closed", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, url: "https://a.com", active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID, url: "https://a.com" },
    ]);

    const result = await mod.executeCommand("close-duplicates");

    expect(result).toEqual({ success: true, closed: 1 });
  });
});

describe("executeCommand error path", () => {
  let mod;
  let logSpy;

  beforeEach(() => {
    mod = loadTabCommands();
    logSpy = vi.spyOn(console, "log").mockImplementation(() => {});
  });

  afterEach(() => {
    logSpy.mockRestore();
  });

  it("returns the error message when tabs.remove rejects", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID },
    ]);
    browserMock.tabs.remove.mockRejectedValue(new Error("tab is gone"));

    const result = await mod.executeCommand("close-other-tabs");

    expect(result).toEqual({ success: false, error: "tab is gone" });
  });

  it("logs the failing command id and the error message", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID },
    ]);
    browserMock.tabs.remove.mockRejectedValue(new Error("tab is gone"));

    await mod.executeCommand("close-other-tabs");

    expect(logSpy.mock.calls[0]).toEqual(
      expect.arrayContaining(["close-other-tabs", "tab is gone"]),
    );
  });

  it("logs only for the command that fails, not for the one that succeeds", async () => {
    givenTabs([{ id: 1, windowId: CURRENT_WINDOW_ID, active: true }]);
    const ok = await mod.executeCommand("close-other-tabs");
    browserMock.tabs.remove.mockRejectedValue(new Error("tab is gone"));
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID },
    ]);
    const failed = await mod.executeCommand("close-other-tabs");

    expect([ok.success, failed.success, logSpy.mock.calls.length]).toEqual([
      true,
      false,
      1,
    ]);
  });
});

describe("closeOtherTabs", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("closes only tabs of the current window and leaves other windows alone", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID },
      { id: 10, windowId: OTHER_WINDOW_ID },
      { id: 11, windowId: OTHER_WINDOW_ID, pinned: true },
    ]);

    const result = await mod.closeOtherTabs();

    expect([browserMock.tabs.remove.mock.calls, result.closed]).toEqual([
      [[[2]]],
      1,
    ]);
  });

  it("queries the current window only", async () => {
    givenTabs([{ id: 1, windowId: CURRENT_WINDOW_ID, active: true }]);

    await mod.closeOtherTabs();

    expect(browserMock.tabs.query).toHaveBeenCalledWith({ currentWindow: true });
  });

  it("removes non-active non-pinned tabs", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, active: true, pinned: false },
      { id: 2, active: false, pinned: false },
      { id: 3, active: false, pinned: true },
      { id: 4, active: false, pinned: false },
    ]);

    const result = await mod.closeOtherTabs();
    expect(browserMock.tabs.remove).toHaveBeenCalledWith([2, 4]);
    expect(result.closed).toBe(2);
  });

  it("does not remove any tab when only active exists", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, active: true, pinned: false },
    ]);

    const result = await mod.closeOtherTabs();
    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
    expect(result.closed).toBe(0);
  });
});

describe("findDuplicateTabs", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("finds tabs with same normalized URL", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://example.com/page", active: false },
      { id: 2, url: "https://example.com/page?ref=1", active: false },
      { id: 3, url: "https://other.com", active: false },
    ]);

    const duplicates = await mod.findDuplicateTabs();
    expect(duplicates).toHaveLength(1);
    expect(duplicates[0].dupes).toHaveLength(1);
  });

  it("keeps active tab over non-active when finding duplicates", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://example.com", active: false },
      { id: 2, url: "https://example.com", active: true },
    ]);

    const duplicates = await mod.findDuplicateTabs();
    expect(duplicates[0].keep.id).toBe(2);
    expect(duplicates[0].dupes[0].id).toBe(1);
  });

  it("keeps the first tab of a group that has no active tab", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://example.com", active: false },
      { id: 2, url: "https://example.com", active: false },
      { id: 3, url: "https://example.com", active: false },
    ]);

    const [group] = await mod.findDuplicateTabs();

    expect([group.keep.id, group.dupes.map((t) => t.id)]).toEqual([1, [2, 3]]);
  });

  it("keeps a pinned copy and closes the unpinned one", async () => {
    givenTabs([
      { id: 1, url: "https://example.com", active: false, pinned: false, windowId: CURRENT_WINDOW_ID },
      { id: 2, url: "https://example.com", active: false, pinned: true, windowId: CURRENT_WINDOW_ID },
    ]);

    const [group] = await mod.findDuplicateTabs();

    expect([group.keep.id, group.dupes.map((t) => t.id)]).toEqual([2, [1]]);
  });

  it("never lists a pinned tab among the copies to close", async () => {
    givenTabs([
      { id: 1, url: "https://example.com", active: false, pinned: true, windowId: CURRENT_WINDOW_ID },
      { id: 2, url: "https://example.com", active: false, pinned: true, windowId: OTHER_WINDOW_ID },
      { id: 3, url: "https://example.com", active: false, pinned: false, windowId: CURRENT_WINDOW_ID },
    ]);

    const [group] = await mod.findDuplicateTabs();

    expect([group.keep.id, group.dupes.map((t) => t.id)]).toEqual([1, [3]]);
  });

  it("reports no duplicates when every other copy is pinned", async () => {
    givenTabs([
      { id: 1, url: "https://example.com", active: false, pinned: true, windowId: CURRENT_WINDOW_ID },
      { id: 2, url: "https://example.com", active: false, pinned: true, windowId: CURRENT_WINDOW_ID },
      { id: 3, url: "https://other.com", active: false, pinned: false, windowId: CURRENT_WINDOW_ID },
      { id: 4, url: "https://other.com", active: false, pinned: false, windowId: CURRENT_WINDOW_ID },
    ]);

    const duplicates = await mod.findDuplicateTabs();

    expect(duplicates.map((g) => g.keep.id)).toEqual([3]);
  });

  it("keeps the copy shown in the current window over one active elsewhere", async () => {
    givenTabs([
      { id: 1, url: "https://example.com", active: true, pinned: false, windowId: OTHER_WINDOW_ID },
      { id: 2, url: "https://example.com", active: true, pinned: false, windowId: CURRENT_WINDOW_ID },
    ]);

    const [group] = await mod.findDuplicateTabs();

    expect([group.keep.id, group.dupes.map((t) => t.id)]).toEqual([2, [1]]);
  });

  it("returns empty for no duplicates", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://a.com", active: false },
      { id: 2, url: "https://b.com", active: false },
    ]);

    const duplicates = await mod.findDuplicateTabs();
    expect(duplicates).toHaveLength(0);
  });
});

describe("closeDuplicateTabs", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("removes duplicate tabs", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://example.com", active: true },
      { id: 2, url: "https://example.com", active: false },
      { id: 3, url: "https://example.com", active: false },
    ]);

    const result = await mod.closeDuplicateTabs();
    expect(browserMock.tabs.remove).toHaveBeenCalledWith([2, 3]);
    expect(result.closed).toBe(2);
  });

  it("closes the copies of a group without active tab, keeping the first", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://example.com", active: false },
      { id: 2, url: "https://example.com", active: false },
    ]);

    await mod.closeDuplicateTabs();

    expect(browserMock.tabs.remove.mock.calls).toEqual([[[2]]]);
  });

  it("calls tabs.remove only when there is something to close", async () => {
    browserMock.tabs.query.mockResolvedValueOnce([
      { id: 1, url: "https://a.com", active: true },
      { id: 2, url: "https://b.com", active: false },
    ]);
    const withoutDuplicates = await mod.closeDuplicateTabs();
    const callsWithoutDuplicates = browserMock.tabs.remove.mock.calls.length;
    browserMock.tabs.query.mockResolvedValueOnce([
      { id: 3, url: "https://a.com", active: true },
      { id: 4, url: "https://a.com", active: false },
    ]);
    await mod.closeDuplicateTabs();

    expect([
      withoutDuplicates.closed,
      callsWithoutDuplicates,
      browserMock.tabs.remove.mock.calls,
    ]).toEqual([0, 0, [[[4]]]]);
  });
});

describe("getDuplicateCount", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("returns total number of duplicate tabs", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://a.com", active: true },
      { id: 2, url: "https://a.com", active: false },
      { id: 3, url: "https://b.com", active: false },
      { id: 4, url: "https://b.com", active: false },
    ]);

    const count = await mod.getDuplicateCount();
    expect(count).toBe(2);
  });

  it("counts every extra copy of a page that is open three times", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://a.com", active: true },
      { id: 2, url: "https://a.com", active: false },
      { id: 3, url: "https://a.com", active: false },
      { id: 4, url: "https://b.com", active: false },
      { id: 5, url: "https://b.com", active: false },
      { id: 6, url: "https://solo.com", active: false },
    ]);

    expect(await mod.getDuplicateCount()).toBe(3);
  });
});

describe("toggleMuteTab", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("mutes the active tab", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 5, active: true }]);
    await mod.toggleMuteTab(true);
    expect(browserMock.tabs.update).toHaveBeenCalledWith(5, { muted: true });
  });

  it("unmutes the active tab", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 5, active: true }]);
    await mod.toggleMuteTab(false);
    expect(browserMock.tabs.update).toHaveBeenCalledWith(5, { muted: false });
  });
});

describe("active tab commands without an active tab", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it.each([
    ["toggleMuteTab", "update", () => mod.toggleMuteTab(true)],
    ["togglePinTab", "update", () => mod.togglePinTab(true)],
    ["duplicateCurrentTab", "duplicate", () => mod.duplicateCurrentTab()],
  ])("%s does nothing when there is no active tab, and acts when there is one", async (_name, method, run) => {
    givenTabs([]);
    await run();
    const callsWithoutTab = browserMock.tabs[method].mock.calls.length;
    givenTabs([{ id: 5, windowId: CURRENT_WINDOW_ID, active: true }]);
    await run();

    expect([callsWithoutTab, browserMock.tabs[method].mock.calls.length]).toEqual([0, 1]);
  });
});

describe("togglePinTab", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("unpins the active tab", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 7, active: true }]);
    await mod.togglePinTab(false);
    expect(browserMock.tabs.update).toHaveBeenCalledWith(7, { pinned: false });
  });

  it("pins the active tab", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 7, active: true }]);
    await mod.togglePinTab(true);
    expect(browserMock.tabs.update).toHaveBeenCalledWith(7, { pinned: true });
  });
});

describe("duplicateCurrentTab", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("duplicates the active tab", async () => {
    browserMock.tabs.query.mockResolvedValue([{ id: 8, active: true }]);
    await mod.duplicateCurrentTab();
    expect(browserMock.tabs.duplicate).toHaveBeenCalledWith(8);
  });
});

describe("sortTabsByTitle", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("sorts tabs alphabetically by title", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, title: "Zeta" },
      { id: 2, title: "Alpha" },
      { id: 3, title: "Mu" },
    ]);

    await mod.sortTabsByTitle();

    const moveCalls = browserMock.tabs.move.mock.calls;
    expect(moveCalls[0]).toEqual([2, { index: 0 }]);
    expect(moveCalls[1]).toEqual([3, { index: 1 }]);
    expect(moveCalls[2]).toEqual([1, { index: 2 }]);
  });

  it("sorts only unpinned tabs of the current window", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, pinned: true, title: "Aardvark" },
      { id: 2, windowId: CURRENT_WINDOW_ID, title: "Zeta" },
      { id: 3, windowId: CURRENT_WINDOW_ID, title: "Alpha" },
      { id: 9, windowId: OTHER_WINDOW_ID, title: "Beta" },
    ]);

    await mod.sortTabsByTitle();

    expect(browserMock.tabs.move.mock.calls.map(([id]) => id)).toEqual([3, 2]);
  });

  it("queries pinned false in the current window", async () => {
    givenTabs([]);

    await mod.sortTabsByTitle();

    expect(browserMock.tabs.query).toHaveBeenCalledWith({
      currentWindow: true,
      pinned: false,
    });
  });

  it("puts a tab without title before titled ones", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, title: "Beta" },
      { id: 2 },
      { id: 3, title: "Alpha" },
    ]);

    await mod.sortTabsByTitle();

    expect(browserMock.tabs.move.mock.calls.map(([id]) => id)).toEqual([2, 3, 1]);
  });
});

describe("closeDomainTabs", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("closes non-active tabs from specified domain", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://github.com/a", active: true },
      { id: 2, url: "https://github.com/b", active: false },
      { id: 3, url: "https://other.com", active: false },
    ]);

    const result = await mod.closeDomainTabs("github.com");
    expect(browserMock.tabs.remove).toHaveBeenCalledWith([2]);
    expect(result.closed).toBe(1);
  });

  it("closes only the exact hostname, not look-alikes or subdomains", async () => {
    browserMock.tabs.query
      .mockResolvedValueOnce([
        { id: 1, url: "https://github.com/a" },
        { id: 2, url: "https://notgithub.com/a" },
        { id: 3, url: "https://gist.github.com/a" },
        { id: 4, url: "https://github.com/b" },
      ])
      .mockResolvedValueOnce([{ id: 99, url: "https://other.com", active: true }]);

    const result = await mod.closeDomainTabs("github.com");

    expect([browserMock.tabs.remove.mock.calls, result.closed]).toEqual([
      [[[1, 4]]],
      2,
    ]);
  });

  it("skips the active tab and still closes the other tabs of the domain", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, url: "https://github.com/a", active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID, url: "https://github.com/b" },
      { id: 3, windowId: CURRENT_WINDOW_ID, url: "https://notgithub.com" },
      { id: 4, windowId: CURRENT_WINDOW_ID, url: "https://gist.github.com" },
    ]);

    await mod.closeDomainTabs("github.com");

    expect(browserMock.tabs.remove.mock.calls).toEqual([[[2]]]);
  });

  it("ignores tabs with a missing or empty url and closes the rest", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, url: "https://github.com", active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID, url: undefined },
      { id: 3, windowId: CURRENT_WINDOW_ID, url: "" },
      { id: 4, windowId: CURRENT_WINDOW_ID, url: "https://github.com/b" },
    ]);

    const result = await mod.closeDomainTabs("github.com");

    expect([browserMock.tabs.remove.mock.calls, result.closed]).toEqual([
      [[[4]]],
      1,
    ]);
  });

  it("does not close active tab from domain", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://github.com", active: true },
    ]);

    const result = await mod.closeDomainTabs("github.com");
    expect(browserMock.tabs.remove).not.toHaveBeenCalled();
    expect(result.closed).toBe(0);
  });
});

describe("mapRecentlyClosedTabs", () => {
  it("filters window sessions and maps tab fields with their fallbacks in order", () => {
    const { mapRecentlyClosedTabs } = require("../background/tab-commands.js");
    const sessions = [
      { window: { sessionId: "window-1" } },
      {
        tab: {
          sessionId: "session-1",
          title: "Closed tab",
          url: "https://closed.com",
          favIconUrl: "https://closed.com/icon.png",
        },
      },
      { tab: { sessionId: "", url: "https://fallback.com" } },
      { tab: {} },
    ];

    expect(mapRecentlyClosedTabs(sessions)).toEqual([
      {
        id: "session-1",
        title: "Closed tab",
        url: "https://closed.com",
        favIconUrl: "https://closed.com/icon.png",
        sessionId: "session-1",
      },
      {
        id: "https://fallback.com",
        title: "",
        url: "https://fallback.com",
        favIconUrl: null,
        sessionId: "",
      },
      { id: undefined, title: "", url: "", favIconUrl: null, sessionId: undefined },
    ]);
  });
});

describe("getRecentTabs", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("returns recent active tabs sorted by lastAccessed", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, title: "Old", url: "https://old.com", lastAccessed: 100 },
      { id: 2, title: "New", url: "https://new.com", lastAccessed: 200 },
    ]);

    const result = await mod.getRecentTabs();
    expect(result.recentActive).toHaveLength(2);
    expect(result.recentActive[0].title).toBe("New");
  });

  it("lists the 8 most recently accessed of 9 tabs, newest first", async () => {
    const tabs = [];
    for (let id = 1; id <= 9; id++) {
      tabs.push({ id, title: `T${id}`, url: `https://t${id}.com`, lastAccessed: id * 100 });
    }
    browserMock.tabs.query.mockResolvedValue(tabs);

    const result = await mod.getRecentTabs();

    expect(result.recentActive.map((t) => t.id)).toEqual([9, 8, 7, 6, 5, 4, 3, 2]);
  });

  it("maps each recent tab to id, title, url and favicon with empty fallbacks", async () => {
    browserMock.tabs.query.mockResolvedValue([
      {
        id: 1,
        title: "Full",
        url: "https://full.com",
        favIconUrl: "https://full.com/icon.png",
        lastAccessed: 20,
      },
      { id: 2, lastAccessed: 10 },
    ]);

    const result = await mod.getRecentTabs();

    expect(result.recentActive).toEqual([
      { id: 1, title: "Full", url: "https://full.com", favIconUrl: "https://full.com/icon.png" },
      { id: 2, title: "", url: "", favIconUrl: null },
    ]);
  });

  it("treats a tab never accessed as the oldest", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1 },
      { id: 2, lastAccessed: 50 },
      { id: 3, lastAccessed: 10 },
    ]);

    const result = await mod.getRecentTabs();

    expect(result.recentActive.map((t) => t.id)).toEqual([2, 3, 1]);
  });

  it("returns recently closed tabs from sessions API", async () => {
    browserMock.sessions.getRecentlyClosed.mockResolvedValue([
      {
        tab: {
          sessionId: "s1",
          title: "Closed Tab",
          url: "https://closed.com",
          favIconUrl: null,
        },
      },
      { window: { sessionId: "w1" } },
    ]);

    const result = await mod.getRecentTabs();
    expect(result.recentlyClosed).toHaveLength(1);
    expect(result.recentlyClosed[0].title).toBe("Closed Tab");
    expect(result.recentlyClosed[0].sessionId).toBe("s1");
  });

  it("handles sessions API failure gracefully", async () => {
    browserMock.sessions.getRecentlyClosed.mockRejectedValue(
      new Error("not available"),
    );

    const result = await mod.getRecentTabs();
    expect(result.recentlyClosed).toHaveLength(0);
    expect(result.recentActive).toBeTruthy();
  });
});

describe("restoreSession", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("calls browser.sessions.restore with sessionId", async () => {
    await mod.restoreSession("session-123");
    expect(browserMock.sessions.restore).toHaveBeenCalledWith("session-123");
  });
});

describe("getRecentTabs - current tab left out (A2)", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("does not list the tab the user is on, so Enter goes back one tab", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, title: "Here", url: "https://here.com", lastAccessed: 300 },
      { id: 2, title: "Before", url: "https://before.com", lastAccessed: 200 },
    ]);

    const result = await mod.getRecentTabs(1);

    expect(result.recentActive.map((t) => t.id)).toEqual([2]);
  });

  it("keeps every tab when no current tab is given", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, title: "Here", url: "https://here.com", lastAccessed: 300 },
      { id: 2, title: "Before", url: "https://before.com", lastAccessed: 200 },
    ]);
    const result = await mod.getRecentTabs();
    expect(result.recentActive.map((t) => t.id)).toEqual([1, 2]);
  });
});

describe("getDuplicateSummary (A4)", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("names each duplicated page with how many extra copies it has", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, title: "PR", url: "https://gh.com/pr", active: true },
      { id: 2, title: "PR", url: "https://gh.com/pr" },
      { id: 3, title: "PR", url: "https://gh.com/pr" },
      { id: 4, title: "MDN", url: "https://mdn.org/q" },
      { id: 5, title: "MDN", url: "https://mdn.org/q" },
      { id: 6, title: "Solo", url: "https://solo.com" },
    ]);

    const summary = await mod.getDuplicateSummary();

    expect(summary.count).toBe(3);
    expect(summary.groups).toEqual([
      { title: "PR", url: "https://gh.com/pr", extra: 2 },
      { title: "MDN", url: "https://mdn.org/q", extra: 1 },
    ]);
    expect(summary.more).toBe(0);
  });

  it("lists at most three pages and counts the rest", async () => {
    const tabs = [];
    for (let i = 0; i < 5; i++) {
      tabs.push({ id: i * 2, title: `P${i}`, url: `https://p${i}.com` });
      tabs.push({ id: i * 2 + 1, title: `P${i}`, url: `https://p${i}.com` });
    }
    browserMock.tabs.query.mockResolvedValue(tabs);

    const summary = await mod.getDuplicateSummary();

    expect(summary.count).toBe(5);
    expect(summary.groups).toHaveLength(3);
    expect(summary.more).toBe(2);
  });

  it("falls back to the url as title, and to empty text when both are missing", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://untitled.com", active: true },
      { id: 2, url: "https://untitled.com" },
      { id: 3 },
      { id: 4 },
    ]);

    const summary = await mod.getDuplicateSummary();

    expect(summary.groups).toEqual([
      { title: "https://untitled.com", url: "https://untitled.com", extra: 1 },
      { title: "", url: "", extra: 1 },
    ]);
  });

  it("reports nothing when there are no duplicates", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, title: "A", url: "https://a.com" },
    ]);
    expect(await mod.getDuplicateSummary()).toEqual({
      count: 0,
      groups: [],
      more: 0,
    });
  });
});

describe("previewCommand (C1)", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("counts the tabs Close other tabs would close, skipping pinned ones", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, active: true },
      { id: 2 },
      { id: 3, pinned: true },
      { id: 4 },
    ]);
    expect(await mod.previewCommand("close-other-tabs")).toEqual({
      affected: 2,
    });
  });

  it("counts only the current window's unpinned inactive tabs for Close other tabs", async () => {
    givenTabs([
      { id: 1, windowId: CURRENT_WINDOW_ID, active: true },
      { id: 2, windowId: CURRENT_WINDOW_ID },
      { id: 3, windowId: CURRENT_WINDOW_ID, pinned: true },
      { id: 10, windowId: OTHER_WINDOW_ID },
      { id: 11, windowId: OTHER_WINDOW_ID },
      { id: 12, windowId: OTHER_WINDOW_ID },
    ]);

    expect(await mod.previewCommand("close-other-tabs")).toEqual({ affected: 1 });
  });

  it("counts the duplicate copies for Close duplicates", async () => {
    browserMock.tabs.query.mockResolvedValue([
      { id: 1, url: "https://a.com", active: true },
      { id: 2, url: "https://a.com" },
    ]);
    expect(await mod.previewCommand("close-duplicates")).toEqual({
      affected: 1,
    });
  });

  it("returns zero for commands that close nothing", async () => {
    expect(await mod.previewCommand("mute-tab")).toEqual({ affected: 0 });
  });
});

describe("undoClose (R6)", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("reopens as many tabs as were closed", async () => {
    browserMock.sessions.restore.mockResolvedValue({ tab: {} });
    expect(await mod.undoClose(3)).toEqual({ restored: 3 });
    expect(browserMock.sessions.restore).toHaveBeenCalledTimes(3);
  });

  it("stops when there is nothing left to reopen", async () => {
    browserMock.sessions.restore
      .mockResolvedValueOnce({ tab: {} })
      .mockResolvedValueOnce(undefined);
    expect(await mod.undoClose(3)).toEqual({ restored: 1 });
  });
});

describe("getActiveTabState (C4)", () => {
  let mod;

  beforeEach(() => {
    mod = loadTabCommands();
  });

  it("reads mute and pin state from the given tab", async () => {
    expect(
      await mod.getActiveTabState({ mutedInfo: { muted: true }, pinned: false }),
    ).toEqual({ muted: true, pinned: false });
  });

  it("falls back to the active tab, and to null when there is none", async () => {
    browserMock.tabs.query.mockResolvedValueOnce([{ id: 1, pinned: true }]);
    expect(await mod.getActiveTabState()).toEqual({
      muted: false,
      pinned: true,
    });
    browserMock.tabs.query.mockResolvedValueOnce([]);
    expect(await mod.getActiveTabState()).toBeNull();
  });
});
