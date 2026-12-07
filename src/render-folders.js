/* global createElement, createSection, createResultItem, setResultsRole, updateSelection, t, tCount, FOLDER_PATH_SEPARATOR */

function createFolderGroup(group) {
  const folderGroup = createElement("div", "qal-folder-group");
  folderGroup.dataset.folderId = group.folderId;
  const header = createElement("div", "qal-folder-header");
  const label = createElement("span", "qal-folder-label");
  label.textContent = group.path.join(FOLDER_PATH_SEPARATOR);
  const count = createElement("span", "qal-folder-count");
  count.textContent = group.bookmarks.length;
  // Mouse-only like the per-domain close-all: the keyboard way is Alt+Enter.
  const openAll = createElement("span", "qal-folder-open-all");
  openAll.setAttribute("aria-hidden", "true");
  openAll.textContent = "\u2197";
  openAll.title = t("folders.openAll.title", { folder: label.textContent });
  header.append(label, count, openAll);
  folderGroup.appendChild(header);
  return folderGroup;
}

function createHiddenNote(hidden) {
  const note = createElement("div", "qal-folder-more");
  note.textContent = tCount("folders.more", hidden);
  return note;
}

function renderFolderStatus(container, lines) {
  setResultsRole(container, "status");
  const box = createElement("div", "qal-empty-state");
  for (const line of lines) {
    const paragraph = createElement("p", "qal-empty-message");
    paragraph.textContent = line;
    box.appendChild(paragraph);
  }
  container.appendChild(box);
}

// A null reply means "no term yet": nothing was asked, so teach the syntax.
function renderFolderEmptyState(container, reply) {
  if (!reply) {
    renderFolderStatus(container, [t("folders.guide.intro"), t("folders.guide.recursive")]);
  } else if (!reply.matched) {
    const segments = reply.segments || [];
    renderFolderStatus(container, [t("folders.noMatch", { term: segments[segments.length - 1] || "" })]);
  } else {
    renderFolderStatus(container, [t("folders.noBookmarks")]);
  }
}

// Rows are indexed globally in group order: the controller builds its flat
// result list in the same order, so data-index maps one to one.
function renderFolderView(container, reply, query, selectedIndex) {
  container.innerHTML = "";
  const groups = reply?.groups || [];
  const total = groups.reduce((sum, g) => sum + g.bookmarks.length, 0);
  if (total === 0) {
    renderFolderEmptyState(container, reply);
    return;
  }
  setResultsRole(container, "listbox");
  const section = createSection("bookmarks", total);
  let globalIndex = 0;
  for (const group of groups) {
    const folderGroup = createFolderGroup(group);
    for (const bookmark of group.bookmarks) {
      // The query is a folder path, not text to highlight in titles.
      folderGroup.appendChild(
        createResultItem(bookmark, "bookmarks", "", globalIndex),
      );
      globalIndex++;
    }
    section.appendChild(folderGroup);
  }
  if (reply.hidden > 0) section.appendChild(createHiddenNote(reply.hidden));
  container.appendChild(section);
  updateSelection(container, selectedIndex);
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { renderFolderView };
}
