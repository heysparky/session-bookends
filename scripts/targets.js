import { claim, claimableCharacters } from "./claim.js";
import { JournalView, canOpen, canOpenAs } from "./journal-view.js";
import { groupByFolder } from "./folders.js";
import { ownCharacterTarget } from "./own-character.js";
import { getMenu } from "./menu-data.js";
import { findSessionNotes } from "./session-notes.js";

/**
 * What a menu entry can open. A target is one of the keys below, or the UUID of
 * a journal, actor or scene. Everything here already exists in Foundry, and
 * Foundry's own permissions decide who can see it. Journals
 * open beside the menu.
 */
const BUILT_IN = {
  character: { label: "SESSION_BOOKENDS.Target.OwnCharacter", find: characterTarget },
  actors: { label: "SESSION_BOOKENDS.Target.Actors", find: partyTarget },
  // Called "journal" because saved menus hold that key.
  journal: { label: "SESSION_BOOKENDS.Target.SessionNotes", find: sessionNotesTarget }
};

/** The player's own character. Getting one is in the sub menu of "Characters", and only here if the menu has no such entry. */
function characterTarget({ entries }) {
  const target = ownCharacterTarget();
  if (game.user.character) return target;
  if (entries.some((entry) => entry.target === "actors")) return { name: target.name };
  if (target.open || !claimableCharacters().length) return target;
  return { name: target.name, status: game.i18n.localize("SESSION_BOOKENDS.Claim.Any"), open: claim };
}

/** The party's page in the menu, and the sub menu for players. */
function partyTarget() {
  return { name: game.i18n.localize("SESSION_BOOKENDS.Target.Actors"), open: (menu) => menu.toggleParty() };
}

/** The session notes. They open for everyone, also before anything is written in them. */
function sessionNotesTarget() {
  const journal = findSessionNotes();
  return journal && canOpen(journal) ? journalTarget(journal) : null;
}

const journalTarget = (journal) => ({ name: journal.name, open: () => JournalView.open(journal.id) });

/**
 * Find a target. Null if it was deleted or this user may not see it. `open` is given
 * the menu, and a `status` replaces the entry's own name. A target without `open` is
 * grayed out under its own name.
 */
export function findTarget(target, menu = getMenu()) {
  const builtIn = Object.hasOwn(BUILT_IN, target) ? BUILT_IN[target] : null;
  if (builtIn) return builtIn.find(menu);
  const doc = target ? fromUuidSync(target) : null;
  if (!doc || !(doc.visible ?? doc.testUserPermission(game.user, "LIMITED"))) return null;
  if (doc.documentName === "JournalEntry") {
    return canOpen(doc) ? journalTarget(doc) : null;
  }
  const isScene = doc.documentName === "Scene";
  return {
    name: doc.name,
    leavesMenu: isScene,
    open: () => (isScene ? doc.view() : doc.sheet.render(true))
  };
}

/** What the menu's template needs to draw a menu, saved or still being edited. */
export function describeMenu(menu) {
  return {
    ...menu,
    title: menu.title || game.world.title,
    entries: menu.entries.flatMap((entry, index) => {
      const target = findTarget(entry.target, menu);
      if (!target) return [];
      const name = entry.label || target.name;
      return [{ index, isParty: entry.target === "actors", label: (target.open && target.status) || name, canOpen: !!target.open }];
    }),
    hasWash: !!menu.image && menu.wash === "picture"
  };
}

/** For the editor: a line naming the players an entry is missing for, or nothing if they all have it. */
export function describeMissing(target) {
  const chosen = target && !Object.hasOwn(BUILT_IN, target) ? fromUuidSync(target) : null;
  const doc = target === "journal" ? findSessionNotes() : chosen;
  const canSee = (user) => {
    if (!doc) return true;
    return doc.documentName === "JournalEntry" ? canOpenAs(doc, user) : doc.testUserPermission(user, "LIMITED");
  };
  const names = game.users.filter((user) => !user.isGM && !canSee(user)).map(({ name }) => name);
  if (!names.length) return "";
  return game.i18n.format("SESSION_BOOKENDS.Editor.Missing", { names: new Intl.ListFormat(game.i18n.lang).format(names) });
}

/** Choices for the editor's "Opens" list, grouped, with the current one marked. */
export function targetGroups(current) {
  const option = (value, label) => ({ value, label, selected: value === current });
  // One group for each folder, named after what is in it too, because a list can't have groups inside groups.
  const documents = (label, collection) => groupByFolder(collection, collection.contents).map((group) => ({
    label: [game.i18n.localize(label), group.name].filter(Boolean).join(": "),
    options: group.documents.map((doc) => option(doc.uuid, doc.name))
  }));
  return [
    {
      label: game.i18n.localize("SESSION_BOOKENDS.Target.BuiltIn"),
      options: Object.entries(BUILT_IN).map(([key, { label }]) => option(key, game.i18n.localize(label)))
    },
    ...documents("SESSION_BOOKENDS.Target.Journals", game.journal),
    ...documents("SESSION_BOOKENDS.Target.Characters", game.actors),
    ...documents("SESSION_BOOKENDS.Target.Scenes", game.scenes)
  ].filter((group) => group.options.length);
}
