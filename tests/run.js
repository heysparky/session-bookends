/**
 * Tests for the parts that could lose what a player wrote or give away their character.
 * Run with: node tests/run.js
 */

import { flag, give, settle, startWorld } from "./foundry.js";

// Loaded after the stand-ins, because these files use Foundry as they load.
const { answerClaims, claimableCharacters, release } = await import("../scripts/claim.js");
const { ownCharacterTarget, selectableCharacters } = await import("../scripts/own-character.js");
const { reportUnowned } = await import("../scripts/unowned.js");
const { addNewCharacters, markNewCharacter } = await import("../scripts/new-characters.js");
const { findRoster } = await import("../scripts/roster.js");
const { syncPersonalJournals } = await import("../scripts/personal-journal.js");
const { ensureSessionNotes, findSessionNotes } = await import("../scripts/session-notes.js");
const { MenuData } = await import("../scripts/menu-data.js");

const sync = () => (syncPersonalJournals(), settle());
const answer = () => (answerClaims(), settle());
const ask = (userId, key, value) => game.users.get(userId).setFlag("session-bookends", key, value);
const owns = (userId, actorId) => game.actors.get(actorId).testUserPermission(game.users.get(userId), "OWNER");
const journals = () => game.journal.contents;

function check(isTrue, what) {
  if (!isTrue) throw new Error(what);
}

/** Give Ann a character, change their journal, delete the character and see what happens to the journal. */
async function deleteCharacter(change = () => {}) {
  await give("mira", "ann");
  await sync();
  await change(journals()[0]);
  game.actors.delete("mira");
  await sync();
}

const firstPage = (journal) => journal.pages.contents[0];

const tests = {
  "the session notes are made once, for everyone to read": async () => {
    ensureSessionNotes();
    ensureSessionNotes();
    await settle();
    ensureSessionNotes();
    await settle();
    check(journals().length === 1 && findSessionNotes()?.pages.size === 1, "there should be one journal with one page");
    const canDo = (level) => findSessionNotes().testUserPermission(game.users.get("ann"), level);
    check(canDo("OBSERVER") && !canDo("OWNER"), "Ann should be able to read it, not write in it");
  },
  "the session notes are not made without an entry for them": async () => {
    game.settings.get = () => ({ toObject: () => ({ entries: [{ label: "", target: "actors" }] }) });
    ensureSessionNotes();
    await settle();
    check(!journals().length, "there should be no journal");
  },
  "a saved menu loses only its My journal entry": async () => {
    const { entries } = MenuData.migrateData({ entries: ["journal", "ownJournal", "actors"].map((target) => ({ label: "x", target })) });
    check(entries.map(({ target }) => target).join() === "journal,actors", "the other entries should stay");
  },
  "a player's character gets one journal, with a page about the other character": async () => {
    await give("mira", "ann");
    await sync();
    await sync();
    check(journals().length === 1, "there should be one journal");
    check(journals()[0].pages.size === 2, "it should have notes and one opinion page");
    check(journals()[0].testUserPermission(game.users.get("ann"), "OWNER"), "Ann should own it");
    check(!journals()[0].testUserPermission(game.users.get("bob"), "LIMITED"), "Bob should not see it");
  },
  "an untouched journal goes with its character, without a question": async () => {
    await deleteCharacter();
    check(!journals().length && !game.questions, "it should be deleted without asking");
  },
  "a journal with writing in it is asked about": async () => {
    await deleteCharacter((journal) => firstPage(journal).update({ text: { content: "<p>Hi</p>" } }));
    check(journals().length === 1 && game.questions === 1, "it should be kept until the GM answers");
  },
  "a journal with only a page title in it is asked about": async () => {
    await deleteCharacter((journal) => journal.createEmbeddedDocuments("JournalEntryPage", [{ name: "Ask the baron about the key" }]));
    check(journals().length === 1 && game.questions === 1, "it should be kept until the GM answers");
  },
  "a journal whose opinion page was renamed is asked about": async () => {
    await deleteCharacter((journal) => journal.pages.contents[1].update({ name: "Tor the liar" }));
    check(journals().length === 1 && game.questions === 1, "it should be kept until the GM answers");
  },
  "a journal goes when the GM says so": async () => {
    game.answer = "delete";
    await deleteCharacter((journal) => firstPage(journal).update({ text: { content: "<p>Hi</p>" } }));
    check(!journals().length, "it should be deleted");
  },
  "an untouched journal stays while its player is online": async () => {
    game.users.get("ann").active = true;
    await deleteCharacter();
    check(journals().length === 1, "someone may be typing in it");
  },
  "a new player does not get the page titles of the one before": async () => {
    await give("mira", "ann");
    await sync();
    await firstPage(journals()[0]).update({ name: "My secret plan" });
    await game.users.get("ann").update({ character: null });
    await give("mira", "bob");
    await sync();
    const bobs = journals().filter((journal) => journal.testUserPermission(game.users.get("bob"), "OWNER"));
    check(journals().length === 2 && bobs.length === 1, "Bob should get a journal of their own");
    check(firstPage(bobs[0]).name !== "My secret plan", "Bob should not see Ann's title");
    check(!journals()[0].testUserPermission(game.users.get("ann"), "OWNER"), "Ann's is for the GM only now");
  },
  "a new player gets an untouched journal left behind": async () => {
    await give("mira", "ann");
    await sync();
    await game.users.get("ann").update({ character: null });
    await give("mira", "bob");
    await sync();
    check(journals().length === 1, "there should be no second journal");
    check(journals()[0].testUserPermission(game.users.get("bob"), "OWNER"), "Bob should own it");
  },
  "a player gets the free character they claim": async () => {
    await ask("ann", "claim", "mira");
    await answer();
    check(game.users.get("ann").character?.id === "mira" && owns("ann", "mira"), "it should be Ann's");
    check(flag("ann", "claim") === null, "the claim should be cleared");
  },
  "only one of two players gets the same character": async () => {
    await ask("ann", "claim", "mira");
    await ask("bob", "claim", "mira");
    await answer();
    check(owns("ann", "mira") && !owns("bob", "mira"), "only Ann should own it");
    check(!game.users.get("bob").character && flag("bob", "refused") === "mira", "Bob should be told");
  },
  "a character that another player owns can't be claimed": async () => {
    await game.actors.get("mira").update({ "ownership.ann": 3 });
    await ask("bob", "claim", "mira");
    await answer();
    check(!owns("bob", "mira") && owns("ann", "mira"), "it should stay Ann's");
  },
  "a character assigned to a player who doesn't own it can't be claimed": async () => {
    await game.users.get("ann").update({ character: "mira" });
    await ask("bob", "claim", "mira");
    await answer();
    check(!owns("bob", "mira") && !owns("ann", "mira"), "it should stay assigned to Ann, and nobody should own it");
  },
  "a character that is not on the page can't be claimed": async () => {
    game.settings.get = () => ({ toObject: () => ({ useParty: false, characters: ["tor"] }) });
    await ask("bob", "claim", "mira");
    await answer();
    check(!owns("bob", "mira"), "Bob should not get it");
  },
  "a player claims only while they own nothing, and otherwise selects": async () => {
    game.user = game.users.get("ann");
    const ids = (list) => list().map(({ id }) => id).join();
    check(ids(claimableCharacters) === "mira,tor" && !ids(selectableCharacters), "with nothing, both can be claimed");
    await game.actors.get("mira").update({ "ownership.ann": 3 });
    check(!ids(claimableCharacters) && ids(selectableCharacters) === "mira", "owning Mira, only Mira can be selected");
    check(ownCharacterTarget().status === "SESSION_BOOKENDS.OwnCharacter.Choose", "My character should ask which one");
    await give("mira", "ann");
    await game.actors.get("tor").update({ "ownership.ann": 3 });
    check(!ids(claimableCharacters) && ids(selectableCharacters) === "tor", "with Mira assigned, Tor can be selected");
    await game.users.get("bob").update({ character: "tor" });
    check(!ids(selectableCharacters), "Tor is Bob's now");
  },
  "the GM is told once about a character its player doesn't own, until it is fixed": async () => {
    const up = new Map();
    globalThis.ui = { notifications: {
      warn: (text) => (up.set(up.size + 1, text), up.size),
      has: (id) => up.has(id),
      remove: (id) => up.delete(id)
    } };
    await game.users.get("ann").update({ character: "mira" });
    reportUnowned();
    reportUnowned();
    check(up.size === 1 && up.get(1).includes("Ann mira"), "there should be one notice that names both");
    check(!owns("ann", "mira"), "nothing should be changed");
    await give("mira", "ann");
    reportUnowned();
    check(!up.size, "the notice should be gone");
  },
  "a character a player creates is put on the page once, in the party or the list": async () => {
    const saved = { useParty: true, characters: ["mira"], entries: [] };
    let isOn = true;
    game.settings.get = (scope, key) => (key === "addNewCharacters" ? isOn : { toObject: () => structuredClone(saved) });
    game.settings.set = async (scope, key, value) => Object.assign(saved, value);
    const create = async (id, user, ownership) => {
      const actor = new game.actors.contents[0].constructor({ id, name: id, type: "character", ownership: { default: 0, ...ownership } });
      actor.updateSource = (changes) => actor.update(changes);
      game.user = game.users.get(user);
      markNewCharacter(actor);
      game.user = game.users.get("gm");
      game.actors.set(id, actor);
      addNewCharacters();
      addNewCharacters();
      await settle();
    };
    const page = () => findRoster().members.map(({ id }) => id).join();
    await create("one", "ann", { ann: 3 });
    check(page() === "one", "without a party, the page itself should have it");
    const party = { id: "party", name: "Party", type: "group", getFlag() {}, system: { members: [{ actor: "tor" }], addMember: async ({ id }) => party.system.members.push({ actor: id }) } };
    game.actors.set("party", party);
    await create("two", "gm", { ann: 3 });
    check(page() === "tor,two", "the party should have it, once");
    saved.useParty = false;
    await create("three", "ann", { ann: 3 });
    check(page() === "mira,three", "the list should have it, once");
    await create("npc", "gm");
    await give("mira", "ann");
    await create("concept", "ann", { ann: 3 });
    await create("wizard", "gm", { ann: 3 });
    check(page() === "mira,three", "a player who has a character should not get another on the page");
    await game.actors.get("mira").update({ "ownership.ann": 0 });
    await create("four", "gm", { ann: 3 });
    check(page() === "mira,three,four", "a character that is only assigned should not count");
    isOn = false;
    await create("off", "ann", { ann: 3 });
    check(page() === "mira,three,four", "the GM's own, and any with the setting off, should stay away");
    check(game.users.get("ann").character.id === "mira", "nobody's assigned character should change");
  },
  "a character a player released stays theirs, and nobody else can claim it": async () => {
    await give("mira", "ann");
    game.user = game.users.get("ann");
    game.answer = "release";
    await release();
    game.user = game.users.get("gm");
    await ask("bob", "claim", "mira");
    await answer();
    check(!game.users.get("ann").character && owns("ann", "mira"), "Ann should still own it, unassigned");
    check(!owns("bob", "mira"), "Bob should not get it");
  }
};

// The module catches its own errors and only logs them, so those count too.
let logged = [];
console.error = (...parts) => logged.push(parts.join(" "));

let failed = 0;
for (const [name, test] of Object.entries(tests)) {
  startWorld();
  logged = [];
  try {
    await test();
    check(!logged.length, logged.join("; "));
    console.log(`ok    ${name}`);
  } catch (error) {
    failed++;
    console.log(`FAIL  ${name}: ${error.message}`);
  }
}
console.log(failed ? `${failed} of ${Object.keys(tests).length} tests failed.` : `All ${Object.keys(tests).length} tests passed.`);
process.exitCode = failed ? 1 : 0;
