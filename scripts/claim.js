import { ID } from "./constants.js";
import { characterType, isWaitingForCharacter } from "./own-character.js";
import { characterOf, findRoster } from "./roster.js";
import { interfaceReady } from "./startup.js";

/**
 * Claiming and releasing a character on the Characters page. Players may not change who
 * owns a character, so they note what they ask for in flags on their own user, and the
 * active GM's client does it. Without a GM online it waits there until one logs in.
 */

const requests = (user) => ({ claim: user.getFlag(ID, "claim") ?? null, release: user.getFlag(ID, "release") ?? [] });

const isPlayer = (user) => !user.isGM;

/** Whether nobody has a character as theirs, and it does not belong to another player. */
function isFree(actor, user) {
  const type = characterType();
  if (type && actor.type !== type) return false;
  const players = game.users.filter(isPlayer);
  if (players.some((player) => characterOf(player)?.id === actor.id)) return false;
  return actor.testUserPermission(user, "OWNER") || !players.some((player) => actor.testUserPermission(player, "OWNER"));
}

/** Whether this user can claim a character. */
const canClaim = (actor) => isPlayer(game.user) && !characterOf(game.user) && !isWaitingForCharacter()
  && requests(game.user).claim !== actor.id && isFree(actor, game.user);

/** Whether this user has claimed a character and it still waits for a GM. */
export const isClaiming = (actor) => !characterOf(game.user) && requests(game.user).claim === actor.id;

/** The character this user can release, or null. Only one that stays on the page, so that it can be claimed again. */
export function releasableCharacter() {
  const character = isPlayer(game.user) ? characterOf(game.user) : null;
  const { members, isChosen } = findRoster();
  return character && isChosen && members.some(({ id }) => id === character.id) ? character : null;
}

/** The characters on the page that this user can claim. */
export const claimableCharacters = () => findRoster().members.filter(canClaim);

/** Let the player pick one of the characters they can claim. */
export async function claim() {
  const select = document.createElement("select");
  select.name = "character";
  select.setAttribute("aria-label", game.i18n.localize("SESSION_BOOKENDS.Claim.Any"));
  for (const { id, name } of claimableCharacters()) select.append(new Option(name, id));
  const question = document.createElement("p");
  question.textContent = game.i18n.localize("SESSION_BOOKENDS.Claim.Question");
  const choice = await ask("SESSION_BOOKENDS.Claim.Any", [question, select], [{
    action: "claim",
    label: "SESSION_BOOKENDS.Claim.Claim",
    icon: "fa-solid fa-hand",
    default: true,
    callback: (event, button) => button.form.elements.character.value
  }]);
  if (!game.actors.has(choice)) return;
  // Someone else may have been quicker, while the question was open.
  const actor = claimableCharacters().find(({ id }) => id === choice);
  if (!actor) return tellRefused(choice);
  if (actor.isOwner) await game.user.update({ character: actor.id });
  else await game.user.setFlag(ID, "claim", actor.id);
}

/** Ask the player, and give up their character. It stops being theirs at once, and the GM's client takes away the ownership. */
export async function release() {
  const actor = releasableCharacter();
  if (!actor) return;
  const choice = await ask("SESSION_BOOKENDS.Claim.ReleaseTitle", [game.i18n.format("SESSION_BOOKENDS.Claim.ReleaseQuestion", { name: actor.name })], [
    { action: "keep", label: "SESSION_BOOKENDS.Claim.Keep", icon: "fa-solid fa-user", default: true },
    { action: "release", label: "SESSION_BOOKENDS.Claim.Release", icon: "fa-solid fa-hand-holding" }
  ]);
  if (choice !== "release" || releasableCharacter()?.id !== actor.id) return;
  const waiting = requests(game.user).release.filter((id) => id !== actor.id);
  await game.user.update({ character: null, [`flags.${ID}.release`]: [...waiting, actor.id] });
}

/** Foundry only takes a plain div as the content of a dialog, and with anything else it does not open. */
function ask(title, parts, buttons) {
  const content = document.createElement("div");
  content.append(...parts);
  return foundry.applications.api.DialogV2.wait({ window: { title }, position: { width: 420 }, content, buttons, rejectClose: false });
}

/** Tell this player if someone else got the character they claimed. The note waits on their user, so they hear of it at their next login too. */
export async function reportRefusal() {
  const refused = game.user.getFlag(ID, "refused");
  if (!refused) return;
  // Cleared first, so the message shows once.
  await game.user.setFlag(ID, "refused", null);
  await interfaceReady;
  await tellRefused(refused);
}

/** Say it the way Foundry says things, and in a window too, because the menu may cover Foundry's messages. */
async function tellRefused(id) {
  const actor = game.actors.get(id);
  const message = actor
    ? game.i18n.format("SESSION_BOOKENDS.Claim.Refused", { name: actor.name })
    : game.i18n.localize("SESSION_BOOKENDS.Claim.Gone");
  ui.notifications.warn(message);
  await ask("SESSION_BOOKENDS.Claim.RefusedTitle", [message], [
    { action: "ok", label: "SESSION_BOOKENDS.Claim.Understood", icon: "fa-solid fa-check", default: true }
  ]);
}

/** Take away what a player was given on a character. What all players may do with it stays as it is. */
async function removeOwner(id, user) {
  const actor = game.actors.get(id);
  if (!actor || !(user.id in actor.ownership)) return;
  const { [user.id]: removed, ...ownership } = actor.toObject().ownership;
  // Not recursive, because merging would keep the player.
  await actor.update({ ownership }, { recursive: false });
}

/** The character each user had last, because Foundry only tells what a user has now. */
const lastCharacters = new Map();

const noteCharacter = (user) => lastCharacters.set(user.id, user.character?.id ?? null);

export const noteCharacters = () => game.users.forEach(noteCharacter);

/**
 * When a GM leaves a player without a character, take away the ownership too. Foundry keeps
 * it, and then the character is neither the player's nor free for anyone else. Switching a
 * player to another character leaves it alone, because they may play both.
 */
export async function followUnassigned(user, changedBy) {
  const last = lastCharacters.get(user.id);
  noteCharacter(user);
  if (!last || user.character || user.isGM || !changedBy?.isGM || !game.users.activeGM?.isSelf) return;
  await removeOwner(last, user);
}

let queue = Promise.resolve();

/** Do what the players asked for. Only the active GM's client does this, one run at a time, so two players can't both get one character. */
export function answerClaims() {
  if (!game.users.activeGM?.isSelf) return;
  queue = queue.then(answer).catch((error) => console.error(`${ID} | A character could not be claimed or released`, error));
}

async function answer() {
  for (const user of game.users.filter(isPlayer)) {
    const { claim, release } = requests(user);
    for (const id of release) {
      // The player may have claimed it again since.
      if (characterOf(user)?.id !== id) await removeOwner(id, user);
    }
    if (release.length) await user.setFlag(ID, "release", []);
    if (!claim) continue;
    const actor = findRoster().members.find(({ id }) => id === claim);
    const changes = { [`flags.${ID}.claim`]: null };
    if (actor && !characterOf(user) && isFree(actor, user)) {
      await actor.update({ [`ownership.${user.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
      changes.character = actor.id;
    } else if (!characterOf(user)) {
      changes[`flags.${ID}.refused`] = claim;
    }
    await user.update(changes);
  }
}
