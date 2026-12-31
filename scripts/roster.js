import { ID } from "./constants.js";
import { getMenu } from "./menu-data.js";

/**
 * Who the party is, for the Characters page and for the opinion pages in personal journals.
 */

/**
 * The character a user has both assigned and as an owner, or null. Only personal journals ask for
 * both, because they are private. Everything else goes by what is assigned, `user.character`.
 */
export function characterOf(user) {
  const { character } = user;
  return character?.testUserPermission(user, "OWNER") ? character : null;
}

/** The D&D system's primary party, or the world's only group. Null if there is no telling which group is the party. */
function findParty() {
  const hasSetting = game.settings.settings.has(`${game.system.id}.primaryParty`);
  const chosen = hasSetting ? game.settings.get(game.system.id, "primaryParty")?.actor : null;
  const party = typeof chosen === "string" ? game.actors.get(chosen) : chosen;
  if (party) return party;
  const groups = game.actors.filter((actor) => actor.type === "group");
  return groups.length === 1 ? groups[0] : null;
}

const membersOf = (party) => Array.from(party?.system.members ?? [], (member) => member?.actor ?? member)
  .map((actor) => (typeof actor === "string" ? game.actors.get(actor) : actor))
  .filter((actor) => actor?.id);

/** The party actor, its members and its name, or null without a party that has anyone in it. */
export function findPartyActor() {
  const party = findParty();
  const members = membersOf(party);
  return members.length ? { actor: party, name: party.name, members } : null;
}

/**
 * The characters the GM ticked, or the party actor's members. Without either, it is the
 * character assigned to each player and new ones that were put on the page, not ones they only own, and `isChosen` is false,
 * because being unassigned for a while is not the same as leaving the party.
 * The editor passes the menu it is working on, which is not saved yet.
 */
export function findRoster({ useParty, characters } = getMenu()) {
  if (!useParty) {
    return { members: characters.map((id) => game.actors.get(id)).filter(Boolean), isChosen: true };
  }
  const party = findPartyActor();
  if (party) return { members: party.members, isChosen: true };
  const isAssigned = (actor) => game.users.some((user) => !user.isGM && user.character?.id === actor.id);
  return { members: game.actors.filter((actor) => isAssigned(actor) || actor.getFlag(ID, "arrival") === "listed"), isChosen: false };
}
