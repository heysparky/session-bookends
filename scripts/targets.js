import { claimableCharacters } from "./claim.js";
import { JournalView, belongsInView, campaignJournals, canOpen } from "./journal-view.js";
import { ownCharacterTarget } from "./own-character.js";
import { hasPartyPage } from "./party.js";
import { ownJournal } from "./personal-journal.js";

/**
 * What a menu entry can open. A target is one of the keys below, or the UUID of
 * a journal, actor or scene. Everything here already exists in Foundry, and
 * Foundry's own permissions decide who can see it. Campaign
 * and personal journals open beside the menu.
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

/** The campaign journals, or Foundry's own list while the GM has not chosen any campaign journals. */
function journalTarget() {
  const name = game.i18n.localize("SESSION_BOOKENDS.Target.Journal");
  const journals = campaignJournals();
  if (!journals.length) return { name, open: () => ui.journal.renderPopout() };
  return journals.some(canOpen) ? { name, open: () => JournalView.open() } : null;
}

/** The player's personal journal. It is grayed out until they have one. */
function ownJournalTarget() {
  const name = game.i18n.localize("SESSION_BOOKENDS.Target.OwnJournal");
  const journal = game.user.isGM ? null : ownJournal();
  if (journal) return { name, open: () => JournalView.open(journal.id) };
  return { name, status: game.i18n.localize(`SESSION_BOOKENDS.Personal.${game.user.isGM ? "PlayersOnly" : "None"}`) };
}

/**
 * Find a target. Null if it was deleted or this user may not see it. `open` is given
 * the menu, and a `status` replaces the entry's own name. A target without `open` is
 * grayed out under its own name, with the `status` below it to say why.
 */
export function findTarget(target) {
  const builtIn = Object.hasOwn(BUILT_IN, target) ? BUILT_IN[target] : null;
  if (builtIn) return builtIn.find();
  const doc = target ? fromUuidSync(target) : null;
  if (!doc || !(doc.visible ?? doc.testUserPermission(game.user, "LIMITED"))) return null;
  if (doc.documentName === "JournalEntry" && belongsInView(doc)) {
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
      if (!target.open) return [{ index, label: name, reason: target.status }];
      return [{ index, label: target.status ?? name, canOpen: true }];
    }),
    hasWash: !!menu.image && menu.wash === "picture"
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
