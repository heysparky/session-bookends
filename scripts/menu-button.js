import { ID } from "./constants.js";
import { MainMenu } from "./main-menu.js";

/** The D&D system's bastion button, which stands in the same column. Only GMs have it, but everyone has its styles. */
const BASTION = "#bastion-turn";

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
  if (copyBastionStyles()) element.classList.add("dnd5e2");
  const icon = document.createElement("i");
  icon.className = "fas fa-book-open";
  icon.inert = true;
  const label = document.createElement("span");
  label.textContent = game.i18n.localize("SESSION_BOOKENDS.MainMenu");
  element.append(icon, label);
  element.addEventListener("click", () => MainMenu.open());
  return element;
}

/**
 * Give this button every style the D&D system has for its bastion button, so the two match and
 * keep matching when the system changes. Where it stands is not copied. False if there are none.
 */
function copyBastionStyles() {
  const sheet = new CSSStyleSheet();
  for (const rule of bastionRules(document.styleSheets)) {
    sheet.insertRule(rule.cssText.replaceAll(BASTION, `.${ID}-open`), sheet.cssRules.length);
    const { style } = sheet.cssRules[sheet.cssRules.length - 1];
    for (const name of [...style]) {
      if (/^(position|top|right|bottom|left|inset|order|margin)(-|$)/.test(name)) style.removeProperty(name);
    }
  }
  if (!sheet.cssRules.length) return false;
  document.adoptedStyleSheets.push(sheet);
  return true;
}

/** The rules that name the bastion button, also in imported stylesheets and layers, which Foundry uses. */
function bastionRules(sheets) {
  return [...sheets].flatMap((sheet) => {
    let rules;
    try {
      rules = [...sheet.cssRules];
    } catch {
      // The browser does not let anyone read a stylesheet from another site.
      return [];
    }
    return rules.flatMap((rule) => {
      if (rule instanceof CSSImportRule) return rule.styleSheet ? bastionRules([rule.styleSheet]) : [];
      if (rule instanceof CSSLayerBlockRule) return bastionRules([rule]);
      return rule.selectorText?.includes(BASTION) ? [rule] : [];
    });
  });
}
