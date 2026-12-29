import { ID } from "./constants.js";
import { findRoster } from "./roster.js";

/**
 * Each player character's personal journal. It is an ordinary Foundry journal that
 * the character's players own, with an opinion page about everyone else in the party.
 *
 * The journal's `personal` flag holds what the module last set (name, owners and
 * opinion pages), so changes that people make themselves are left alone. It also
 * holds the journal's own id, so a copy of a personal journal is an ordinary one.
 */

const personal = (journal) => journal.getFlag(ID, "personal");
const opinion = (page) => page.getFlag(ID, "opinion");

export const isPersonal = (journal) => personal(journal)?.id === journal.id;

/** A page about someone who has left the party. */
export const isArchived = (page) => !!opinion(page)?.archived;

/** The character that an opinion page is about, if it still exists. */
export const aboutActor = (page) => game.actors.get(opinion(page)?.about) ?? null;

/** This player's own journal: their character's, or the only one they own if they have no character assigned. */
export function ownJournal() {
  const journals = game.journal.filter((journal) => isPersonal(journal) && journal.isOwner);
  const { character } = game.user;
  if (character) return journals.find((journal) => personal(journal).actor === character.id) ?? null;
  return journals.length === 1 ? journals[0] : null;
}

/** What this player has written about others in their own journal, as plain text under each character's id. */
export function ownOpinions() {
  const pages = ownJournal()?.pages.filter((page) => opinion(page) && !isBlank(page)) ?? [];
  return new Map(pages.map((page) => [opinion(page).about, plainText(page.text?.content ?? "")]));
}

function plainText(html) {
  const breaks = html.replace(/<br\b[^>]*>|<\/(p|li|h\d|blockquote|tr)>/g, "$&\n");
  const { body } = new DOMParser().parseFromString(breaks, "text/html");
  return body.textContent.replace(/[^\S\n]+/g, " ").replace(/\s*\n\s*/g, "\n").trim();
}

/** The ids of the players who own a character or have it as theirs. */
const playersOf = (actor) => game.users
  .filter((user) => !user.isGM && (user.character?.id === actor.id || actor.testUserPermission(user, "OWNER")))
  .map((user) => user.id);

/** A character that a player owns, or whatever a player has as their character. */
const isPlayerCharacter = (actor) => (actor.type === "character" && playersOf(actor).length > 0)
  || game.users.some((user) => !user.isGM && user.character?.id === actor.id);

const playerCharacters = () => game.actors.filter(isPlayerCharacter);

/** Whether nobody has written on a page. An emptied editor leaves bare paragraphs behind. */
function isBlank(page) {
  if (page.type !== "text") return false;
  const text = `${page.text.content ?? ""}${page.text.markdown ?? ""}`;
  return !text.replace(/<\/?(p|br)\b[^>]*>|&nbsp;|\s/g, "");
}

/** Whether a player who can write in a journal is online. A page being typed on looks blank until it is saved. */
const mayBeInUse = (journal) => personal(journal).owners.some((id) => game.users.get(id)?.active);

const sameItems = (a, b) => a.length === b.length && a.every((item) => b.includes(item));

let queue = Promise.resolve();
let waiting = false;

/**
 * Bring every personal journal in line with the characters and the party. Only the
 * active GM's client does this, one run at a time, so nothing is made twice. It also
 * runs when a GM logs in, which catches whatever changed without one.
 */
export function syncPersonalJournals() {
  if (waiting || !game.users.activeGM?.isSelf) return;
  waiting = true;
  queue = queue.then(() => {
    waiting = false;
    return sync();
  }).catch((error) => console.error(`${ID} | Personal journals could not be updated`, error));
}

async function sync() {
  for (const actor of playerCharacters()) await ensureJournal(actor);
  const roster = findRoster();
  for (const journal of game.journal.filter(isPersonal)) {
    const actor = game.actors.get(personal(journal).actor);
    if (!actor) continue;
    await followCharacter(journal, actor);
    if (roster.members.length) await followParty(journal, roster);
  }
  const orphans = findOrphans();
  const blank = orphans.filter((journal) => journal.pages.contents.every(isBlank));
  const unused = blank.filter((journal) => !mayBeInUse(journal));
  if (unused.length) await JournalEntry.implementation.deleteDocuments(unused.map(({ id }) => id));
  // Not awaited, because an open question must not hold up everything else.
  askAboutOrphans(orphans.filter((journal) => !blank.includes(journal))).catch((error) => console.error(`${ID} | Personal journals could not be deleted`, error));
}

const journalName = (actor) => game.i18n.format("SESSION_BOOKENDS.Personal.Name", { name: actor.name });

/** Make a character's journal, once. The actor's flag names the actor, so a copy of a character gets its own, and a journal the GM deleted stays gone. */
async function ensureJournal(actor) {
  if (actor.getFlag(ID, "journalFor") === actor.id) return;
  if (!game.journal.some((journal) => isPersonal(journal) && personal(journal).actor === actor.id)) {
    const id = foundry.utils.randomID();
    const name = journalName(actor);
    const owners = playersOf(actor);
    const { NONE, OWNER } = CONST.DOCUMENT_OWNERSHIP_LEVELS;
    await JournalEntry.implementation.create({
      _id: id,
      name,
      ownership: { default: NONE, ...Object.fromEntries(owners.map((user) => [user, OWNER])) },
      pages: [{ name: game.i18n.localize("SESSION_BOOKENDS.Personal.Notes"), type: "text" }],
      flags: { [ID]: { personal: { id, actor: actor.id, name, owners, opinions: [] } } }
    }, { keepId: true });
  }
  await actor.setFlag(ID, "journalFor", actor.id);
}

/** Pass on a character's new name or new players to its journal. */
async function followCharacter(journal, actor) {
  const last = personal(journal);
  const name = journalName(actor);
  const owners = playersOf(actor);
  if (name === last.name && sameItems(owners, last.owners)) return;

  const { ownership, flags } = journal.toObject();
  for (const user of last.owners) if (!owners.includes(user)) delete ownership[user];
  for (const user of owners) if (!last.owners.includes(user)) ownership[user] = CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER;
  Object.assign(flags[ID].personal, { name, owners });
  // Not recursive, because merging would keep the players who were taken out.
  await journal.update({ name: journal.name === last.name ? name : journal.name, ownership, flags }, { recursive: false });
}

/** Give a journal a page for each new party member, and archive the pages of those who left, if the party is certain enough to tell. */
async function followParty(journal, { members, isChosen }) {
  const { actor: writer, opinions } = personal(journal);
  const others = members.filter((member) => member.id !== writer);
  const inParty = others.length < members.length;
  const pages = journal.pages.filter(opinion);
  let sort = Math.max(0, ...journal.pages.map((page) => page.sort));
  const atTheEnd = () => (sort += CONST.SORT_INTEGER_DENSITY);

  const updates = [];
  const blank = [];
  for (const page of pages) {
    const { about, name: lastName, archived } = opinion(page);
    const member = others.find((other) => other.id === about);
    if (!member && !archived && !isChosen) continue;
    if (!member && !archived && isBlank(page) && page.name === lastName) {
      // Someone may be typing on it, so it waits until they are offline.
      if (!mayBeInUse(journal)) blank.push(page.id);
      continue;
    }
    // Someone who was deleted keeps the name on their page.
    const person = member?.name ?? game.actors.get(about)?.name ?? opinion(page).person;
    const name = member ? person : game.i18n.format("SESSION_BOOKENDS.Personal.Left", { name: person });
    if (name === lastName && !member === !!archived) continue;
    updates.push({
      _id: page.id,
      name: page.name === lastName ? name : page.name,
      ...(!member && !archived ? { sort: atTheEnd() } : {}),
      flags: { [ID]: { opinion: { about, person, name, archived: !member } } }
    });
  }

  const added = inParty
    ? others.filter(({ id }) => !opinions.includes(id) && !pages.some((page) => opinion(page).about === id))
    : [];
  if (updates.length) await journal.updateEmbeddedDocuments("JournalEntryPage", updates);
  if (blank.length) await journal.deleteEmbeddedDocuments("JournalEntryPage", blank);
  if (added.length) {
    await journal.createEmbeddedDocuments("JournalEntryPage", added.map(({ id, name }) => ({
      name,
      type: "text",
      sort: atTheEnd(),
      flags: { [ID]: { opinion: { about: id, person: name, name, archived: false } } }
    })));
  }
  // Remembering who has had a page keeps one that the player deleted from coming back.
  const had = others.map(({ id }) => id).filter((id) => inParty || opinions.includes(id));
  if (!isChosen) had.push(...opinions.filter((id) => !had.includes(id)));
  if (!sameItems(had, opinions)) await journal.update({ [`flags.${ID}.personal.opinions`]: had });
}

/** The journals already asked about since this GM logged in. */
const asked = new Set();

/** The journals of deleted characters. A character that failed to load still exists. */
function findOrphans() {
  const exists = (id) => game.actors.has(id) || game.actors.invalidDocumentIds.has(id);
  return game.journal.filter((journal) => isPersonal(journal) && !exists(personal(journal).actor));
}

/** Ask the GM whether to delete the journals of deleted characters that have writing in them. */
async function askAboutOrphans(journals) {
  const written = journals.filter(({ id }) => !asked.has(id));
  if (!written.length) return;
  for (const { id } of written) asked.add(id);

  const content = document.createElement("div");
  const question = document.createElement("p");
  question.textContent = game.i18n.localize("SESSION_BOOKENDS.Personal.DeleteQuestion");
  const list = document.createElement("ul");
  for (const { name } of written) {
    const item = document.createElement("li");
    item.textContent = name;
    list.append(item);
  }
  content.append(question, list);
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: "SESSION_BOOKENDS.Personal.DeleteTitle" },
    content,
    buttons: [
      { action: "keep", label: "SESSION_BOOKENDS.Personal.Keep", icon: "fa-solid fa-book", default: true },
      { action: "delete", label: "SESSION_BOOKENDS.Personal.Delete", icon: "fa-solid fa-trash" }
    ],
    rejectClose: false
  });
  const remaining = written.filter(({ id }) => game.journal.has(id));
  if (choice === "delete") await JournalEntry.implementation.deleteDocuments(remaining.map(({ id }) => id));
  // A journal that is kept becomes an ordinary one. Closing the question asks again at the next login.
  if (choice === "keep") for (const journal of remaining) await journal.unsetFlag(ID, "personal");
}
