import { claimableCharacters } from "./claim.js";
import { JournalView, canOpen, canOpenAs, hasJournals, openJournals } from "./journal-view.js";
import { groupByFolder } from "./folders.js";
import { ownCharacterTarget } from "./own-character.js";
import { hasPartyPage } from "./party.js";
import { ownJournal } from "./personal-journal.js";

/**
 * What a menu entry can open. A target is one of the keys below, or the UUID of
 * a journal, actor or scene. Everything here already exists in Foundry, and
 * Foundry's own permissions decide who can see it. Journals
 * open beside the menu.
 */
const BUILT_IN = {
  character: { label: "SESSION_BOOKENDS.Target.OwnCharacter", find: characterTarget },
  actors: { label: "SESSION_BOOKENDS.Target.Actors", find: partyTarget },
  journal: { label: "SESSION_BOOKENDS.Target.Journal", find: journalTarget },
  ownJournal: { label: "SESSION_BOOKENDS.Target.OwnJournal", find: ownJournalTarget }
};

/** The player's own character. One who would have to ask the GM for a character goes to those they can claim, if there are any. */
function characterTarget() {
  const target = ownCharacterTarget();
  if (target.open || !claimableCharacters().length) return target;
  return { status: game.i18n.localize("SESSION_BOOKENDS.Claim.Any"), open: (menu) => menu.toggleParty(true) };
}

/** The party's page in the menu, or Foundry's own list for a player while there is nothing to show on it. */
function partyTarget() {
  const name = game.i18n.localize("SESSION_BOOKENDS.Target.Actors");
  if (!hasPartyPage()) return { name, open: () => ui.actors.renderPopout() };
  return { name, open: (menu) => menu.toggleParty() };
}

/** Foundry's journals, beside the menu. It is left out for someone who can't read any. */
function journalTarget() {
  if (!openJournals().length) return null;
  return { name: game.i18n.localize("SESSION_BOOKENDS.Target.Journal"), open: () => JournalView.open() };
}

/** The player's personal journal. It is grayed out until they have one. */
function ownJournalTarget() {
  const name = game.i18n.localize("SESSION_BOOKENDS.Target.OwnJournal");
  const journal = game.user.isGM ? null : ownJournal();
  return journal ? { name, open: () => JournalView.open(journal.id) } : { name };
}

/**
 * Find a target. Null if it was deleted or this user may not see it. `open` is given
 * the menu, and a `status` replaces the entry's own name. A target without `open` is
 * grayed out under its own name.
 */
export function findTarget(target) {
  const builtIn = Object.hasOwn(BUILT_IN, target) ? BUILT_IN[target] : null;
  if (builtIn) return builtIn.find();
  const doc = target ? fromUuidSync(target) : null;
  if (!doc || !(doc.visible ?? doc.testUserPermission(game.user, "LIMITED"))) return null;
  if (doc.documentName === "JournalEntry") {
    return canOpen(doc) ? { name: doc.name, open: () => JournalView.open(doc.id) } : null;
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
      const target = findTarget(entry.target);
      if (!target) return [];
      const name = entry.label || target.name;
      return [{ index, label: (target.open && target.status) || name, canOpen: !!target.open }];
    }),
    hasWash: !!menu.image && menu.wash === "picture"
  };
}

/** For the editor: a line naming the players an entry is missing for, or nothing if they all have it. */
export function describeMissing(target) {
  const doc = target && !Object.hasOwn(BUILT_IN, target) ? fromUuidSync(target) : null;
  const canSee = (user) => {
    if (target === "journal") return hasJournals(user);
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
