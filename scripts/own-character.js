import { CHARGEN } from "./constants.js";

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

/** Whether this player may make a character. The wizard holds only one at a time for the GM to add. */
export const canCreate = () => !isWaitingForCharacter() && (!!chargen() || Actor.implementation.canUserCreate(game.user));

/** The type a new character gets, and the only type offered in the list. */
export const characterType = () => (Actor.TYPES.includes("character") ? "character" : null);

/** Whether a character is assigned to a player, other than this user. */
export const isAssignedToOther = (actor, user) => game.users.some((other) => !other.isGM && other.id !== user.id && other.character?.id === actor.id);

/** The characters this player owns and could have assigned instead of the one they have now, if any. */
export function selectableCharacters() {
  if (game.user.isGM) return [];
  const type = characterType();
  return game.actors
    .filter((actor) => actor.isOwner && (!type || actor.type === type)
      && actor.id !== game.user.character?.id && !isAssignedToOther(actor, game.user))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

/** What the entry shows for this user in a menu without "Characters". Without `open` there is nothing to click. */
export function ownCharacterTarget() {
  const name = game.i18n.localize("SESSION_BOOKENDS.Target.OwnCharacter");
  const text = (key, options) => ({ name, status: game.i18n.localize(key), ...options });
  const { character } = game.user;
  if (character) {
    // Foundry can assign a character to someone who may not see its sheet.
    return character.testUserPermission(game.user, "LIMITED") ? { name, open: () => character.sheet.render(true) } : { name };
  }
  if (game.user.isGM) return { name };
  if (selectableCharacters().length) return text("SESSION_BOOKENDS.OwnCharacter.Choose", { open: () => chooseCharacter({ isOnlyWay: true }) });
  if (isWaitingForCharacter()) return text("SESSION_BOOKENDS.OwnCharacter.Waiting");
  if (canCreate()) return text("SESSION_BOOKENDS.OwnCharacter.Create", { open: createCharacter });
  return text("SESSION_BOOKENDS.OwnCharacter.AskGM");
}

/**
 * Let the player pick one of the characters they own. It becomes the one assigned to them, and
 * nobody's ownership changes. In a menu without "Characters" this is the only way to get one,
 * so there it also offers to create one, and it opens the sheet.
 */
export async function chooseCharacter({ isOnlyWay = false } = {}) {
  const select = document.createElement("select");
  select.name = "character";
  select.setAttribute("aria-label", game.i18n.localize("SESSION_BOOKENDS.OwnCharacter.Choose"));
  for (const { id, name } of selectableCharacters()) select.append(new Option(name, id));
  const question = document.createElement("p");
  question.textContent = game.i18n.localize("SESSION_BOOKENDS.OwnCharacter.Question");
  const content = document.createElement("div");
  content.append(question, select);

  const buttons = [{
    action: "choose",
    label: "SESSION_BOOKENDS.OwnCharacter.Play",
    icon: "fa-solid fa-check",
    default: true,
    callback: (event, button) => button.form.elements.character.value
  }];
  if (isOnlyWay && canCreate()) {
    buttons.push({ action: "create", label: "SESSION_BOOKENDS.OwnCharacter.CreateNew", icon: "fa-solid fa-plus", callback: () => "create" });
  }
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: "SESSION_BOOKENDS.OwnCharacter.Choose" },
    position: { width: 420 },
    content,
    buttons,
    rejectClose: false
  });
  if (choice === "create") return createCharacter();
  // The GM may have changed something while the question was open.
  const actor = selectableCharacters().find(({ id }) => id === choice);
  if (!actor) return;
  await game.user.update({ character: actor.id });
  if (isOnlyWay) await actor.sheet.render(true);
}

let creating = false;

/** Start the wizard, or make a blank character that this player owns. A second click while it saves does nothing. */
export async function createCharacter() {
  if (chargen()) return chargen().startWizard();
  if (creating) return;
  creating = true;
  try {
    const actor = await Actor.implementation.create({
      name: game.i18n.format("SESSION_BOOKENDS.OwnCharacter.NewName", { player: game.user.name }),
      type: characterType() ?? Actor.implementation.defaultType,
      ownership: { [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }
    });
    if (!actor) return;
    // It never replaces a character the player already has.
    if (!game.user.character) await game.user.update({ character: actor.id });
    await actor.sheet.render(true);
  } finally {
    creating = false;
  }
}
