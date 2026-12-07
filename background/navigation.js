/* global browser, isPrivilegedUrl, QAL_CONFIG_DEFAULTS */

async function handleNavigate(message, senderTabId) {
  try {
    if (message.type === "tab") {
      await browser.tabs.update(message.tabId, { active: true });
      const tab = await browser.tabs.get(message.tabId);
      await browser.windows.update(tab.windowId, { focused: true });
    } else if (message.type === "bookmark" || message.type === "history") {
      if (isPrivilegedUrl(message.url)) return;
      if (message.openInCurrent) {
        await browser.tabs.update(senderTabId, { url: message.url });
      } else {
        await browser.tabs.create({ url: message.url, active: true });
      }
    }
    if (senderTabId) {
      await browser.tabs.sendMessage(senderTabId, { action: "close" });
    }
  } catch (err) {
    console.log("Quick TAB Launcher: navigazione fallita", err.message);
  }
}

// The list arrives from a content script message, so its shape is not trusted.
function isOpenableBookmarkUrl(url) {
  return typeof url === "string" && !isPrivilegedUrl(url) &&
    !url.toLowerCase().startsWith("place:");
}

async function openBookmarks(urls, windowId) {
  if (!Array.isArray(urls)) return { opened: 0, skipped: 0 };
  let opened = 0;
  let skipped = Math.max(0, urls.length - QAL_CONFIG_DEFAULTS.FOLDER_MAX_BOOKMARKS);
  for (const url of urls.slice(0, QAL_CONFIG_DEFAULTS.FOLDER_MAX_BOOKMARKS)) {
    if (!isOpenableBookmarkUrl(url)) {
      skipped++;
      continue;
    }
    const properties = { url, active: false };
    if (windowId !== undefined) properties.windowId = windowId;
    try {
      await browser.tabs.create(properties);
      opened++;
    } catch (err) {
      console.warn("Quick TAB Launcher: bookmark not opened", url, err);
      skipped++;
    }
  }
  return { opened, skipped };
}

const WEB_SEARCH_PERMISSION = { permissions: ["search"] };

// Optional permission: users turn web search on from the settings page.
async function hasWebSearchPermission() {
  try {
    return await browser.permissions.contains(WEB_SEARCH_PERMISSION);
  } catch {
    return false;
  }
}

/**
 * Searches the web with Firefox's default engine.
 *
 * @param {{query: string, newTab: boolean}} message - From the panel.
 * @param {number|undefined} senderTabId - Tab the overlay is on; absent from the popup.
 * @returns {Promise<boolean>} Whether a search was started.
 */
async function runWebSearch({ query, newTab }, senderTabId) {
  if (!query?.trim() || !(await hasWebSearchPermission())) return false;
  const target =
    newTab || !senderTabId
      ? { disposition: "NEW_TAB" }
      : { tabId: senderTabId };
  try {
    await browser.search.query({ text: query, ...target });
    return true;
  } catch (err) {
    console.log("Quick TAB Launcher: ricerca web fallita", err.message);
    return false;
  }
}

async function handleCloseTab(tabId) {
  try {
    await browser.tabs.remove(tabId);
    return true;
  } catch (err) {
    console.log("Quick TAB Launcher: chiusura tab fallita", err.message);
    return false;
  }
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { openBookmarks, handleNavigate, hasWebSearchPermission, runWebSearch, handleCloseTab };
}
