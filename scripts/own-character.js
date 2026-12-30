import { CHARGEN } from "./constants.js";
import { characterOf } from "./roster.js";

/**
 * The "My character" entry. Depending on the player, it opens their character,
 * lets them choose or create one, or tells them to ask the GM. With the Improved
 * Chargen module on, creating one is its wizard, which any player may use. Without
 * it, it is a blank character, for those with Foundry's "Create New Actors" permission.
 */

/** Improved Chargen's `startWizard` and `isWaiting`, or undefined if that module is not on. */
const chargen = () => game.modules.get(CHARGEN)?.api;

/** Whether a character this player made is waiting for a GM to add it. */
export const isWaitingForCharacter = () => !!chargen()?.isWaiting();

const canCreate = () => !!chargen() || Actor.implementation.canUserCreate(game.user);

/** The type a new character gets, and the only type offered in the list. */
export const characterType = () => (Actor.TYPES.includes("character") ? "character" : null);

function ownedCharacters() {
  const type = characterType();
  return game.actors
    .filter((actor) => actor.isOwner && (!type || actor.type === type))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

/** What the entry shows for this user. Without `open` there is nothing to click, and `status` says why. */
export function ownCharacterTarget() {
  const name = game.i18n.localize("SESSION_BOOKENDS.Target.OwnCharacter");
  const text = (key, options) => ({ name, status: game.i18n.localize(key), ...options });
  const character = characterOf(game.user);
  if (character) return { name, open: () => character.sheet.render(true) };
  if (game.user.isGM) return text("SESSION_BOOKENDS.OwnCharacter.PlayersOnly");
  if (isWaitingForCharacter()) return text("SESSION_BOOKENDS.OwnCharacter.Waiting");
  if (ownedCharacters().length) return text("SESSION_BOOKENDS.OwnCharacter.Choose", { open: chooseCharacter });
  if (canCreate()) return text("SESSION_BOOKENDS.OwnCharacter.Create", { open: createCharacter });
  return text("SESSION_BOOKENDS.OwnCharacter.AskGM");
}

async function chooseCharacter() {
  const select = document.createElement("select");
  select.name = "character";
  select.setAttribute("aria-label", game.i18n.localize("SESSION_BOOKENDS.OwnCharacter.Choose"));
  for (const { id, name } of ownedCharacters()) select.append(new Option(name, id));
  const content = document.createElement("div");
  content.append(select);

  const buttons = [{
    action: "choose",
    label: "SESSION_BOOKENDS.OwnCharacter.Play",
    icon: "fa-solid fa-check",
    default: true,
    callback: (event, button) => button.form.elements.character.value
  }];
  if (canCreate()) {
    buttons.push({ action: "create", label: "SESSION_BOOKENDS.OwnCharacter.CreateNew", icon: "fa-solid fa-plus", callback: () => "create" });
  }
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: "SESSION_BOOKENDS.OwnCharacter.Choose" },
    content,
    buttons,
    rejectClose: false
  });
  if (choice === "create") return createCharacter();
  const actor = game.actors.get(choice);
  if (actor) await assign(actor);
}

/**
 * Unassign a character from the players who no longer own it, so Foundry's own list of
 * players and the choice of a new character follow too. The active GM's client does this.
 */
export async function releaseFromFormerOwners(actor) {
  if (!game.users.activeGM?.isSelf) return;
  for (const user of game.users) {
    if (user.isGM || user.character?.id !== actor.id || characterOf(user)) continue;
    await user.update({ character: null });
  }
}

/**
 * Unassign a character that was deleted. Foundry keeps its id on the user, and its list of
 * players goes on showing the name until something else changes. The active GM's client does this.
 */
export async function releaseDeleted(actor) {
  if (!game.users.activeGM?.isSelf) return;
  for (const user of game.users) {
    if (user._source.character === actor.id) await user.update({ character: null });
  }
}

let creating = false;

/** Start the wizard, or make a blank character that this player owns. A second click while it saves does nothing. */
async function createCharacter() {
  if (chargen()) return chargen().startWizard();
  if (creating) return;
  creating = true;
  try {
    const actor = await Actor.implementation.create({
      name: game.i18n.format("SESSION_BOOKENDS.OwnCharacter.NewName", { player: game.user.name }),
      type: characterType() ?? Actor.implementation.defaultType,
      ownership: { [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }
    });
    if (actor) await assign(actor);
  } finally {
    creating = false;
  }
}

async function assign(actor) {
  await game.user.update({ character: actor.id });
  await actor.sheet.render(true);
}
