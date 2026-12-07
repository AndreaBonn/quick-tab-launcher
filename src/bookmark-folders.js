/**
 * Indexes a bookmarks tree by node id.
 *
 * @param {object[]} tree - Result of `browser.bookmarks.getTree()`.
 * @returns {Map<string, string[]>} Folder path of every node, keyed by id.
 *   The map also carries the source tree as `index.tree`, which
 *   `matchFolders` walks to find nested folders.
 */
function buildFolderIndex(tree) {
  const index = new Map();
  index.tree = tree;

  function visit(node, path, depth) {
    if (node.type === "separator") return;
    if (depth === 0) {
      index.set(node.id, []);
      for (const child of node.children || []) visit(child, [], 1);
      return;
    }
    const isFolder = node.type === "folder" || Array.isArray(node.children);
    const nodePath = isFolder ? [...path, node.title] : path;
    index.set(node.id, nodePath);
    const childPath = depth === 1 ? [] : nodePath;
    for (const child of node.children || []) {
      visit(child, child.url ? nodePath : childPath, depth + 1);
    }
  }

  for (const root of tree) visit(root, [], 0);
  return index;
}

function matchFolders(index, segments) {
  if (!segments.length) return [];
  let candidates = index.tree.flatMap((root) => root.children || []);
  for (const [segmentIndex, segment] of segments.entries()) {
    const matches = [];
    function visit(node) {
      if (node.type === "separator" || node.url) return;
      if ((node.title || "").toLowerCase().includes(segment.toLowerCase())) matches.push(node);
      for (const child of node.children || []) visit(child);
    }
    for (const node of candidates) visit(node);
    const unique = [...new Map(matches.map((node) => [node.id, node])).values()];
    const order = new Map([...index.keys()].map((id, position) => [id, position]));
    unique.sort((left, right) => order.get(left.id) - order.get(right.id));
    const term = segment.toLowerCase();
    candidates = unique.filter((node) => (node.title || "").toLowerCase().startsWith(term))
      .concat(unique.filter((node) => !(node.title || "").toLowerCase().startsWith(term)));
    if (segmentIndex < segments.length - 1) {
      candidates = candidates.flatMap((node) => node.children || []);
    }
  }
  return candidates;
}

function collectFolderGroups(index, folders, { recursive, limit }) {
  const groups = [];
  const seen = new Set();
  let count = 0;
  let hidden = 0;
  function visit(folder) {
    const bookmarks = [];
    for (const child of folder.children || []) {
      if (!child.url || child.type === "separator" || seen.has(child.id)) continue;
      seen.add(child.id);
      if (count >= limit) { hidden++; continue; }
      bookmarks.push({ id: child.id, title: child.title, url: child.url });
      count++;
    }
    if (bookmarks.length) groups.push({ folderId: folder.id, path: folderPathOf(index, folder.id), bookmarks });
    if (recursive) {
      for (const child of folder.children || []) {
        if (!child.url && child.type !== "separator") visit(child);
      }
    }
  }
  for (const folder of folders) visit(folder);
  return { groups, hidden };
}

function folderPathOf(index, id) {
  return [...(index.get(id) || [])];
}

function isFolderMode(query) {
  return query.trimStart().startsWith("/");
}

function parseFolderQuery(query) {
  if (!isFolderMode(query)) return null;
  const trimmed = query.trimStart();
  const recursive = trimmed.startsWith("//");
  const segments = trimmed.slice(recursive ? 2 : 1).split("/")
    .map((segment) => segment.trim()).filter(Boolean);
  return { recursive, segments };
}

if (typeof module !== "undefined" && module.exports) {
  module.exports = { buildFolderIndex, folderPathOf, isFolderMode, parseFolderQuery, matchFolders, collectFolderGroups };
}
