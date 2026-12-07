function buildFolderIndex(tree) {
  const index = new Map();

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
  module.exports = { buildFolderIndex, folderPathOf, isFolderMode, parseFolderQuery };
}
