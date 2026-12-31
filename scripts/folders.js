/**
 * Group documents under their Foundry folders, in the order of Foundry's sidebar. A folder inside
 * another is named with its parents. Documents in no folder come first, in a group without a name.
 */
export function groupByFolder(collection, documents) {
  const groups = [];
  const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang, { numeric: true });
  // Foundry sorts each folder by name or by hand, as the GM chose.
  const inOrder = (items, sorting) => items.sort((a, b) => (sorting === "m" && a.sort - b.sort) || byName(a, b));
  const visit = (folder, path, sorting) => {
    const own = documents.filter((doc) => (doc.folder ?? null) === folder);
    if (own.length) groups.push({ name: path.join(" / "), documents: inOrder(own, sorting) });
    const inside = collection.folders.contents.filter((child) => (child.folder ?? null) === folder);
    for (const child of inOrder(inside, sorting)) visit(child, [...path, child.name], child.sorting);
  };
  visit(null, [], collection.sortingMode);
  return groups;
}
