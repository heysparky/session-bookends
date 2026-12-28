/**
 * What a menu entry can open. A target is one of the keys below, or the UUID of
 * a journal, actor or scene. Everything here already exists in Foundry, and
 * Foundry's own permissions decide who can see it.
 */
const BUILT_IN = {
  character: {
    label: "SESSION_BOOKENDS.Target.OwnCharacter",
    visible: () => !!game.user.character,
    open: () => game.user.character.sheet.render(true)
  },
  actors: {
    label: "SESSION_BOOKENDS.Target.Actors",
    visible: () => true,
    open: () => ui.actors.renderPopout()
  },
  journal: {
    label: "SESSION_BOOKENDS.Target.Journal",
    visible: () => true,
    open: () => ui.journal.renderPopout()
  }
};

/** Find a target. Null if it was deleted or this user may not see it. */
export function findTarget(target) {
  const builtIn = Object.hasOwn(BUILT_IN, target) ? BUILT_IN[target] : null;
  if (builtIn) {
    return builtIn.visible() ? { name: game.i18n.localize(builtIn.label), open: builtIn.open } : null;
  }
  const doc = target ? fromUuidSync(target) : null;
  if (!doc || !(doc.visible ?? doc.testUserPermission(game.user, "LIMITED"))) return null;
  const isScene = doc.documentName === "Scene";
  return {
    name: doc.name,
    leavesMenu: isScene,
    open: () => (isScene ? doc.view() : doc.sheet.render(true))
  };
}

/** Choices for the editor's "Opens" list, grouped, with the current one marked. */
export function targetGroups(current) {
  const option = (value, label) => ({ value, label, selected: value === current });
  const documents = (label, collection) => ({
    label,
    options: collection.contents
      .map((doc) => option(doc.uuid, doc.name))
      .sort((a, b) => a.label.localeCompare(b.label, game.i18n.lang))
  });
  return [
    {
      label: "SESSION_BOOKENDS.Target.BuiltIn",
      options: Object.entries(BUILT_IN).map(([key, { label }]) => option(key, game.i18n.localize(label)))
    },
    documents("SESSION_BOOKENDS.Target.Journals", game.journal),
    documents("SESSION_BOOKENDS.Target.Characters", game.actors),
    documents("SESSION_BOOKENDS.Target.Scenes", game.scenes)
  ].filter((group) => group.options.length);
}
