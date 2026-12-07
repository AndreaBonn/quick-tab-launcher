/* global createElement, createSection, createResultItem, setResultsRole, updateSelection, renderNoResults, tCount */
const FOLDER_PATH_SEPARATOR = " › ";

function createFolderGroup(group) {
  const folderGroup = createElement("div", "qal-folder-group");
  folderGroup.dataset.folderId = group.folderId;
  const header = createElement("div", "qal-folder-header");
  const label = createElement("span", "qal-folder-label");
  label.textContent = group.path.join(FOLDER_PATH_SEPARATOR);
  const count = createElement("span", "qal-folder-count");
  count.textContent = group.bookmarks.length;
  header.append(label, count);
  folderGroup.appendChild(header);
  return folderGroup;
}

function createHiddenNote(hidden) {
  const note = createElement("div", "qal-folder-more");
  note.textContent = tCount("folders.more", hidden);
  return note;
}

// Rows are indexed globally in group order: the controller builds its flat
// result list in the same order, so data-index maps one to one.
function renderFolderView(container, reply, query, selectedIndex) {
  container.innerHTML = "";
  setResultsRole(container, "listbox");
  const groups = reply?.groups || [];
  const total = groups.reduce((sum, g) => sum + g.bookmarks.length, 0);
  if (total === 0) {
    renderNoResults(container, query);
    return;
  }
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
