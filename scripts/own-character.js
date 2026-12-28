import { hasWizard, startWizard } from "./wizard.js";
import { isWaiting } from "./new-character.js";

/**
 * The "My character" entry. Depending on the player, it opens their character,
 * lets them choose or create one, or tells them to ask the GM. In D&D, creating
 * one is the wizard, which any player may use. In other systems it is a blank
 * character, for those with Foundry's "Create New Actors" permission.
 */

const canCreate = () => hasWizard() || Actor.implementation.canUserCreate(game.user);

/** The type a new character gets, and the only type offered in the list. */
const characterType = () => (Actor.TYPES.includes("character") ? "character" : null);

function ownedCharacters() {
  const type = characterType();
  return game.actors
    .filter((actor) => actor.isOwner && (!type || actor.type === type))
    .sort((a, b) => a.name.localeCompare(b.name, game.i18n.lang));
}

/** What the entry shows for this user. Without `open` it is a line of text, not a button. */
export function ownCharacterTarget() {
  const text = (key, options) => ({ status: game.i18n.localize(key), ...options });
  if (game.user.character) {
    return { name: game.i18n.localize("SESSION_BOOKENDS.Target.OwnCharacter"), open: () => game.user.character.sheet.render(true) };
  }
  if (game.user.isGM) return text("SESSION_BOOKENDS.OwnCharacter.PlayersOnly");
  if (hasWizard() && isWaiting()) return text("SESSION_BOOKENDS.OwnCharacter.Waiting");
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

let creating = false;

/** Start the wizard, or make a blank character that this player owns. A second click while it saves does nothing. */
async function createCharacter() {
  if (hasWizard()) return startWizard();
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
