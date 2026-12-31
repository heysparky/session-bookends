import { ID } from "./constants.js";
import { MainMenu } from "./main-menu.js";

let button = null;

/**
 * Put the button that opens the menu above the list of players, where the D&D system has its
 * bastion button. It takes its own room in Foundry's column, so whatever else is there moves
 * over instead of ending up under it.
 */
export function placeMenuButton() {
  const players = ui.players?.element;
  if (!players?.isConnected) return;
  button ??= createButton();
  if (button.parentElement !== players.parentElement) players.before(button);
}

function createButton() {
  const element = document.createElement("button");
  element.type = "button";
  // Foundry's own class fades it like the list of players until it is pointed at.
  element.className = `${ID}-open faded-ui`;
  const icon = document.createElement("i");
  icon.className = "fa-solid fa-book-open";
  icon.inert = true;
  element.append(icon, game.i18n.localize("SESSION_BOOKENDS.MainMenu"));
  element.addEventListener("click", () => MainMenu.open());
  return element;
}
