import { ID } from "./constants.js";
import { getMenu } from "./menu-data.js";
import { characterType } from "./own-character.js";
import { characterOf, findPartyActor } from "./roster.js";

/**
 * Puts characters that players create on the Characters page, if the GM's setting is on. A player who
 * already has one, assigned and owned, may only be trying something out, so the GM adds those. Whoever
 * creates one marks it, and the active GM's client adds it, at once or at the next login. The mark
 * is a flag on the character: "new" until then, and "listed" if there is no list to add it to.
 */

/** Mark a character as it is created. Improved Chargen may have the GM's client create it for its player. */
export function markNewCharacter(actor) {
  if (actor.pack || !game.settings.get(ID, "addNewCharacters")) return;
  const type = characterType();
  if (type && actor.type !== type) return;
  // Asked before it is created, because it may be assigned to its player right after.
  const players = game.user.isGM ? game.users.filter((user) => !user.isGM && actor.testUserPermission(user, "OWNER")) : [game.user];
  if (!players.some((player) => !characterOf(player))) return;
  // A copy or an import was not created by a player.
  if (actor._stats?.duplicateSource || actor._stats?.compendiumSource) return;
  actor.updateSource({ [`flags.${ID}.arrival`]: "new" });
}

let queue = Promise.resolve();

/** Add every marked character. Only the active GM's client does this, one at a time, so none overwrites another. */
export function addNewCharacters() {
  if (!game.users.activeGM?.isSelf) return;
  queue = queue.then(add).catch((error) => console.error(`${ID} | A new character could not be added to the Characters page`, error));
}

async function add() {
  for (const actor of game.actors.filter((actor) => actor.getFlag(ID, "arrival") === "new")) {
    const { useParty, characters } = getMenu();
    const party = useParty ? findPartyActor() : null;
    if (party) await party.actor.system.addMember?.(actor);
    else if (!useParty && !characters.includes(actor.id)) {
      await game.settings.set(ID, "menu", { ...getMenu(), characters: [...characters, actor.id] });
    }
    // Without a party the page shows the assigned characters, and those that are "listed".
    await actor.setFlag(ID, "arrival", useParty && !party ? "listed" : null);
  }
}
