import { ID } from "./constants.js";
import { hasWizard, startWizard } from "./wizard.js";
import { isWaiting } from "./new-character.js";

/** The Create Character buttons in Foundry's Actors tab and on a blank character sheet. */

function createButton(onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `${ID}-create`;
  const icon = document.createElement("i");
  icon.className = "fa-solid fa-user-plus";
  icon.inert = true;
  button.append(icon, ` ${game.i18n.localize("SESSION_BOOKENDS.Wizard.Title")}`);
  button.addEventListener("click", onClick);
  return button;
}

/** For a player with no character, or a line of text while their new one waits for a GM. */
export function addActorsTabButton(element) {
  element.querySelector(`.${ID}-create`)?.remove();
  if (!hasWizard() || game.user.isGM || game.user.character) return;
  const header = element.querySelector(".directory-header");
  if (!header) return;
  let entry;
  if (isWaiting()) {
    entry = document.createElement("p");
    entry.className = `${ID}-create`;
    entry.textContent = game.i18n.localize("SESSION_BOOKENDS.OwnCharacter.Waiting");
  } else entry = createButton(() => startWizard());
  const actions = header.querySelector(".header-actions");
  if (actions) actions.after(entry);
  else header.prepend(entry);
}

/** For whoever may edit a character that has no species, background or class yet. */
export function addSheetButton(sheet, element) {
  element.querySelector(`.${ID}-create`)?.remove();
  const { actor } = sheet;
  if (!sheet.isEditable || actor.pack || actor.isToken) return;
  if (actor.items.some((item) => ["race", "background", "class"].includes(item.type))) return;
  element.querySelector('[data-tab="details"] .pills-lg')?.before(createButton(() => startWizard({ actor })));
}
