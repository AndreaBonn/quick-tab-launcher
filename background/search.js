/* global browser, QAL_CONFIG, fuzzyScore, deduplicateResults, isPrivilegedUrl, extractDomain, buildFolderIndex, folderPathOf, parseFolderQuery, matchFolders, collectFolderGroups */

async function handleSearch(query, senderWindowId) {
  const q = typeof query === "string" ? query.trim().toLowerCase() : "";
  if (!q) return { tabs: [], bookmarks: [], history: [] };

  const [tabs, bookmarks, history] = await Promise.all([
    searchTabs(q, senderWindowId),
    searchBookmarks(q),
    searchHistory(q),
  ]);

  return deduplicateResults(tabs, bookmarks, history);
}

function filterTabsByTitleUrl(tabs, query) {
  const results = [];

  for (const tab of tabs) {
    const match =
      typeof fuzzyScore === "function" ? fuzzyScore(tab, query) : null;

    if (match) {
      results.push({ tab, score: match.score });
    } else if (
      tab.title?.toLowerCase().includes(query) ||
      tab.url?.toLowerCase().includes(query)
    ) {
      results.push({ tab, score: 0 });
    }
  }

  results.sort((a, b) => b.score - a.score);
  return results.map((r) => r.tab);
}

function formatTabResult(tab, currentWindowId, isContentMatch) {
  return {
    id: tab.id,
    title: tab.title || extractDomain(tab.url),
    url: tab.url,
    favIconUrl: tab.favIconUrl || null,
    active: tab.active,
    windowId: tab.windowId,
    isCurrentWindow: tab.windowId === currentWindowId,
    ...(isContentMatch ? { isContentMatch: true } : {}),
  };
}

async function extractTabContent(tabId) {
  try {
    const results = await browser.tabs.executeScript(tabId, {
      file: "content/extract-content.js",
    });
    const raw = results[0] ? String(results[0]) : "";
    return raw.substring(0, QAL_CONFIG.FULLTEXT_MAX_LENGTH).toLowerCase();
  } catch (err) {
    console.warn("Quick TAB Launcher: content extraction failed", err);
    return "";
  }
}

async function fetchTabsContent(tabs) {
  const entries = await Promise.all(
    tabs.map(async (tab) => {
      if (isPrivilegedUrl(tab.url)) return [tab.id, ""];
      return [tab.id, await extractTabContent(tab.id)];
    }),
  );
  return new Map(entries);
}

async function searchTabs(query, currentWindowId) {
  const allTabs = await browser.tabs.query({});
  const titleUrlMatches = filterTabsByTitleUrl(allTabs, query);
  const titleUrlMatchIds = new Set(titleUrlMatches.map((t) => t.id));

  const primaryResults = titleUrlMatches
    .slice(0, QAL_CONFIG.MAX_TAB_RESULTS)
    .map((tab) => formatTabResult(tab, currentWindowId, false));

  if (!QAL_CONFIG.ENABLE_FULLTEXT_SEARCH) {
    return primaryResults;
  }

  const remaining =
    primaryResults.length < QAL_CONFIG.MAX_TAB_RESULTS
      ? allTabs.filter((t) => !titleUrlMatchIds.has(t.id))
      : [];

  if (remaining.length === 0) {
    return primaryResults;
  }

  const contentMap = await fetchTabsContent(remaining);
  const contentMatches = remaining
    .filter((tab) => {
      const content = contentMap.get(tab.id) || "";
      return content.includes(query);
    })
    .map((tab) => formatTabResult(tab, currentWindowId, true));

  return [...primaryResults, ...contentMatches].slice(0, QAL_CONFIG.MAX_TAB_RESULTS);
}

// The folder index is built once and reused until a bookmark event says the
// tree changed (user decision: cache without a prior measurement). The
// generation counter drops a tree read that an event overtook while in flight.
const BOOKMARK_CHANGE_EVENTS = [
  "onCreated", "onRemoved", "onChanged", "onMoved", "onChildrenReordered", "onImportEnded",
];
let cachedFolderIndex = null;
let folderIndexGeneration = 0;

function invalidateFolderIndex() {
  folderIndexGeneration += 1;
  cachedFolderIndex = null;
}

// Firefox does not implement every bookmarks event: missing ones are skipped.
function watchBookmarkChanges() {
  for (const name of BOOKMARK_CHANGE_EVENTS) {
    browser.bookmarks[name]?.addListener(invalidateFolderIndex);
  }
}

async function loadFolderIndex() {
  if (cachedFolderIndex) return cachedFolderIndex;
  const generation = folderIndexGeneration;
  const index = buildFolderIndex(await browser.bookmarks.getTree());
  if (generation === folderIndexGeneration) cachedFolderIndex = index;
  return index;
}

async function searchBookmarks(query) {
  if (query.length < QAL_CONFIG.MIN_QUERY_LENGTH_EXTENDED) return [];

  const results = await browser.bookmarks.search(query);
  let folderIndex = null;
  try {
    folderIndex = await loadFolderIndex();
  } catch (err) {
    console.warn("Quick TAB Launcher: bookmark tree unavailable", err);
  }
  return results
    .filter((bm) => bm.url)
    .slice(0, QAL_CONFIG.MAX_BOOKMARK_RESULTS)
    .map((bm) => ({
      id: bm.id,
      title: bm.title || extractDomain(bm.url),
      url: bm.url,
      ...(folderIndex ? { folderPath: folderPathOf(folderIndex, bm.id) } : {}),
    }));
}

async function searchBookmarkFolders(query) {
  const parsed = typeof query === "string" ? parseFolderQuery(query) : null;
  const { recursive, segments } = parsed || { recursive: false, segments: [] };
  if (!segments.length) return { recursive, segments, matched: 0, groups: [], hidden: 0 };
  let index;
  try {
    index = await loadFolderIndex();
  } catch (err) {
    console.warn("Quick TAB Launcher: bookmark tree unavailable", err);
    return { error: "unavailable" };
  }
  const folders = matchFolders(index, segments);
  const result = collectFolderGroups(index, folders, { recursive, limit: QAL_CONFIG.FOLDER_MAX_BOOKMARKS });
  for (const group of result.groups) {
    group.bookmarks = group.bookmarks.map((bookmark) => ({
      ...bookmark, title: bookmark.title || extractDomain(bookmark.url),
    }));
  }
  return { recursive, segments, matched: folders.length, ...result };
}

async function searchHistory(query) {
  if (query.length < QAL_CONFIG.MIN_QUERY_LENGTH_EXTENDED) return [];

  const msPerDay = 24 * 60 * 60 * 1000;
  const startTime = Date.now() - QAL_CONFIG.HISTORY_DAYS * msPerDay;

  const results = await browser.history.search({
    text: query,
    maxResults: QAL_CONFIG.MAX_HISTORY_RESULTS,
    startTime,
  });

  return results.map((h) => ({
    id: h.id,
    title: h.title || extractDomain(h.url),
    url: h.url,
    visitCount: h.visitCount,
    lastVisitTime: h.lastVisitTime,
  }));
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = {
    handleSearch, filterTabsByTitleUrl, formatTabResult, extractTabContent,
    fetchTabsContent, searchTabs, searchBookmarks, searchHistory, watchBookmarkChanges, invalidateFolderIndex, loadFolderIndex, searchBookmarkFolders,
  };
}
