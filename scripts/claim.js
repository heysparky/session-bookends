import { ID } from "./constants.js";
import { characterType, isWaitingForCharacter } from "./own-character.js";
import { findRoster } from "./roster.js";
import { interfaceReady } from "./startup.js";

/**
 * Claiming, selecting and releasing a character on the Characters page. Players may not change who
 * owns a character, so they note a claim in a flag on their own user, and the active GM's client
 * carries it out. Without a GM online it waits there until one logs in.
 */

const claimOf = (user) => user.getFlag(ID, "claim") ?? null;

const isPlayer = (user) => !user.isGM;

/** Whether a character is assigned to nobody, and it does not belong to another player. */
function isFree(actor, user) {
  const type = characterType();
  if (type && actor.type !== type) return false;
  const players = game.users.filter(isPlayer);
  if (players.some((player) => player.character?.id === actor.id)) return false;
  return actor.testUserPermission(user, "OWNER") || !players.some((player) => actor.testUserPermission(player, "OWNER"));
}

/** Whether this user can claim a character. One they own already is theirs to select instead. */
const canClaim = (actor) => isPlayer(game.user) && !game.user.character && !isWaitingForCharacter()
  && claimOf(game.user) !== actor.id && !actor.isOwner && isFree(actor, game.user);

/** Whether this user has claimed a character and it still waits for a GM. */
export const isClaiming = (actor) => !game.user.character && claimOf(game.user) === actor.id;

/** The character this user can release, or null. */
export const releasableCharacter = () => (isPlayer(game.user) ? game.user.character : null);

/** The characters on the page that this user can claim. */
export const claimableCharacters = () => findRoster().members.filter(canClaim);

/** The characters on the page that this player owns and could have assigned instead of the one they have now. */
export const selectableCharacters = () => (isPlayer(game.user)
  ? findRoster().members.filter((actor) => actor.isOwner && actor.id !== game.user.character?.id && isFree(actor, game.user))
  : []);

/** Let the player pick one of the characters they own. It becomes the one assigned to them, and nobody's ownership changes. */
export async function select() {
  const choice = await pick("SESSION_BOOKENDS.Claim.SelectAny", "SESSION_BOOKENDS.Claim.SelectQuestion", selectableCharacters(), {
    action: "select",
    label: "SESSION_BOOKENDS.OwnCharacter.Play",
    icon: "fa-solid fa-check"
  });
  if (selectableCharacters().some(({ id }) => id === choice)) await game.user.update({ character: choice });
}

/** Let the player pick one of the characters they can claim. */
export async function claim() {
  const choice = await pick("SESSION_BOOKENDS.Claim.Any", "SESSION_BOOKENDS.Claim.Question", claimableCharacters(), {
    action: "claim",
    label: "SESSION_BOOKENDS.Claim.Claim",
    icon: "fa-solid fa-hand"
  });
  if (!game.actors.has(choice)) return;
  // Someone else may have been quicker, while the question was open.
  if (!claimableCharacters().some(({ id }) => id === choice)) return tellRefused(choice);
  await game.user.setFlag(ID, "claim", choice);
}

/** Ask which of these characters it is. The answer is an id, unless the question was closed. */
function pick(title, text, characters, button) {
  const list = document.createElement("select");
  list.name = "character";
  list.setAttribute("aria-label", game.i18n.localize(title));
  for (const { id, name } of characters) list.append(new Option(name, id));
  const question = document.createElement("p");
  question.textContent = game.i18n.localize(text);
  return ask(title, [question, list], [{ ...button, default: true, callback: (event, { form }) => form.elements.character.value }]);
}

/** Ask the player, and unassign their character. They still own it, so they can select it again. */
export async function release() {
  const actor = releasableCharacter();
  if (!actor) return;
  const choice = await ask("SESSION_BOOKENDS.Claim.ReleaseTitle", [game.i18n.format("SESSION_BOOKENDS.Claim.ReleaseQuestion", { name: actor.name })], [
    { action: "keep", label: "SESSION_BOOKENDS.Claim.Keep", icon: "fa-solid fa-user", default: true },
    { action: "release", label: "SESSION_BOOKENDS.Claim.Release", icon: "fa-solid fa-hand-holding" }
  ]);
  if (choice !== "release" || releasableCharacter()?.id !== actor.id) return;
  await game.user.update({ character: null });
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

let queue = Promise.resolve();

/** Give the players what they claimed. Only the active GM's client does this, one run at a time, so two players can't both get one character. */
export function answerClaims() {
  if (!game.users.activeGM?.isSelf) return;
  queue = queue.then(answer).catch((error) => console.error(`${ID} | A character could not be claimed`, error));
}

async function answer() {
  for (const user of game.users.filter(isPlayer)) {
    const claim = claimOf(user);
    if (!claim) continue;
    const actor = findRoster().members.find(({ id }) => id === claim);
    const changes = { [`flags.${ID}.claim`]: null };
    if (actor && !user.character && isFree(actor, user)) {
      await actor.update({ [`ownership.${user.id}`]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER });
      changes.character = actor.id;
    } else if (!user.character) {
      changes[`flags.${ID}.refused`] = claim;
    }
    await user.update(changes);
  }
}
