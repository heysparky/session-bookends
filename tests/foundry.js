/**
 * Small stand-ins for the parts of Foundry that claiming and the personal journals use.
 * They keep documents in memory and merge updates the way Foundry does. They fire no hooks.
 */

import { ID } from "../scripts/constants.js";

const LEVELS = { NONE: 0, LIMITED: 1, OBSERVER: 2, OWNER: 3 };
const isObject = (value) => Object.prototype.toString.call(value) === "[object Object]";

class Collection extends Map {
  invalidDocumentIds = new Set();
  constructor(documents) { super(documents.map((doc) => [doc.id, doc])); }
  get contents() { return [...this.values()]; }
  [Symbol.iterator]() { return this.values(); }
  filter(test) { return this.contents.filter(test); }
  find(test) { return this.contents.find(test); }
  some(test) { return this.contents.some(test); }
  map(change) { return this.contents.map(change); }
  forEach(run) { this.contents.forEach((doc) => run(doc)); }
}

function merge(target, changes) {
  for (const [path, value] of Object.entries(changes)) {
    const keys = path.split(".");
    const last = keys.pop();
    const parent = keys.reduce((object, key) => (object[key] ??= {}), target);
    if (isObject(value) && isObject(parent[last])) merge(parent[last], value);
    else parent[last] = structuredClone(value);
  }
}

class Doc {
  constructor(data) { Object.assign(this, { flags: {}, ownership: { default: LEVELS.NONE } }, structuredClone(data)); }
  toObject() { return structuredClone({ name: this.name, flags: this.flags, ownership: this.ownership }); }
  getFlag(scope, key) { return this.flags[scope]?.[key]; }
  setFlag(scope, key, value) { return this.update({ [`flags.${scope}.${key}`]: value }); }
  async unsetFlag(scope, key) { delete this.flags[scope][key]; }
  async update(changes, { recursive = true } = {}) {
    if (recursive) merge(this, changes);
    else Object.assign(this, structuredClone(changes));
  }
  get isOwner() { return this.testUserPermission(game.user, "OWNER"); }
  testUserPermission(user, level) {
    return user.isGM || (this.ownership[user.id] ?? this.ownership.default) >= LEVELS[level];
  }
}

class User extends Doc {
  get character() { return game.actors.get(this.characterId) ?? null; }
  set character(id) { this.characterId = id; }
}

const newPage = (data) => new Doc({ id: foundry.utils.randomID(), type: "text", sort: 0, text: {}, ...data });

class Journal extends Doc {
  constructor({ pages, ...data }) {
    super(data);
    this.pages = new Collection(pages.map(newPage));
  }
  async createEmbeddedDocuments(type, pages) { pages.map(newPage).forEach((page) => this.pages.set(page.id, page)); }
  async updateEmbeddedDocuments(type, updates) {
    for (const { _id, ...changes } of updates) await this.pages.get(_id).update(changes);
  }
  async deleteEmbeddedDocuments(type, ids) { ids.forEach((id) => this.pages.delete(id)); }
}

let lastId = 0;

globalThis.CONST = { DOCUMENT_OWNERSHIP_LEVELS: LEVELS, SORT_INTEGER_DENSITY: 100000 };
globalThis.Hooks = { once() {}, on() {} };
globalThis.Actor = { TYPES: ["base", "character", "npc", "group"] };
globalThis.document = { createElement: () => ({ append() {} }) };
globalThis.foundry = {
  abstract: { DataModel: class { static migrateData(source) { return source; } } },
  utils: { randomID: () => `id${++lastId}` },
  applications: { api: { DialogV2: { wait: async () => {
    game.questions++;
    return game.answer;
  } } } }
};
globalThis.JournalEntry = { implementation: {
  create: async ({ _id, ...data }) => game.journal.set(_id, new Journal({ id: _id, ...data })),
  deleteDocuments: async (ids) => ids.forEach((id) => game.journal.delete(id))
} };

/** Start a world with a GM, who is this client, two players and two characters that the GM ticked for the page. */
export function startWorld() {
  const users = new Collection([
    new User({ id: "gm", name: "GM", isGM: true, active: true }),
    new User({ id: "ann", name: "Ann", isGM: false, active: false }),
    new User({ id: "bob", name: "Bob", isGM: false, active: false })
  ]);
  users.activeGM = { isSelf: true };
  globalThis.game = {
    users,
    user: users.get("gm"),
    actors: new Collection(["mira", "tor"].map((id) => new Doc({ id, name: id, type: "character" }))),
    journal: new Collection([]),
    modules: new Map(),
    system: { id: "dnd5e" },
    settings: {
      settings: new Map(),
      get: () => ({ toObject: () => ({ useParty: false, characters: ["mira", "tor"], entries: [{ label: "", target: "journal" }] }) })
    },
    i18n: {
      localize: (key) => key,
      format: (key, data) => `${key} ${Object.values(data).join(" ")}`
    },
    /** How often the GM was asked something, and what they answer. */
    questions: 0,
    answer: null
  };
}

/** Make a character a player's own, as Foundry's user settings and the ownership together do. */
export async function give(actorId, userId) {
  await game.actors.get(actorId).update({ [`ownership.${userId}`]: LEVELS.OWNER });
  await game.users.get(userId).update({ character: actorId });
}

export const flag = (userId, key) => game.users.get(userId).getFlag(ID, key);

/** Let everything that is queued finish. */
export const settle = () => new Promise((resolve) => setTimeout(resolve));
