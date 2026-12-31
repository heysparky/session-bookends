import { claimableCharacters } from "./claim.js";
import { JournalView, belongsInView, campaignJournals, canOpen, canOpenAs } from "./journal-view.js";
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
      return [{ index, label: (target.open && target.status) || name, canOpen: !!target.open }];
    }),
    hasWash: !!menu.image && menu.wash === "picture"
  };
}

/**
 * For the editor: what an entry shows, where the GM changes that, and which players it is
 * missing for. `ticked` is the ids of the journals ticked in the editor, which may not be saved yet.
 */
export function explainTarget(target, ticked) {
  const say = (key, data) => game.i18n.format(`SESSION_BOOKENDS.Explain.${key}`, data);
  if (target === "journal") {
    const journals = ticked.map((id) => game.journal.get(id)).filter(Boolean);
    if (!journals.length) return { text: say("JournalList") };
    const names = listNames(journals);
    return { text: say("Journals", { names }), missing: missingFor((user) => journals.some((journal) => canOpenAs(journal, user))) };
  }
  if (Object.hasOwn(BUILT_IN, target)) {
    return { text: say({ character: "OwnCharacter", actors: "Characters", ownJournal: "OwnJournal" }[target]) };
  }
  const doc = target ? fromUuidSync(target) : null;
  if (!doc) return { text: target ? say("Deleted") : "" };
  if (doc.documentName === "JournalEntry" && ticked.includes(doc.id)) {
    return { text: say("JournalBeside"), missing: missingFor((user) => canOpenAs(doc, user)) };
  }
  return {
    text: say({ JournalEntry: "JournalWindow", Actor: "Character", Scene: "Scene" }[doc.documentName]),
    missing: missingFor((user) => doc.testUserPermission(user, "LIMITED"))
  };
}

const listNames = (documents) => new Intl.ListFormat(game.i18n.lang).format(documents.map(({ name }) => name));

/** A line naming the players who can't see an entry, or nothing if they all can. */
function missingFor(canSee) {
  const players = game.users.filter((user) => !user.isGM && !canSee(user));
  return players.length ? game.i18n.format("SESSION_BOOKENDS.Explain.Missing", { names: listNames(players) }) : "";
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
