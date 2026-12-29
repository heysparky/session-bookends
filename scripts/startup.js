import { ID } from "./constants.js";
import { getMenu } from "./menu-data.js";

/** Resolves once Foundry's own interface is up and its windows can open, while the scene may still be loading. */
export const interfaceReady = new Promise((resolve) => {
  Hooks.once("canvasInit", resolve);
  Hooks.once("ready", resolve);
});

/** Resolves once Foundry has finished loading. */
export const gameReady = new Promise((resolve) => Hooks.once("ready", resolve));

/** The longest the cover may stay without a menu on it, so a fault can never lock anyone out. */
const COVER_LIMIT = 15000;

let cover = null;

/** Hide the screen behind the menu's picture, until the menu itself is drawn. */
export function addCover() {
  const menu = getMenu();
  const addPicture = (className) => {
    const box = document.createElement("div");
    box.className = className;
    const img = document.createElement("img");
    img.alt = "";
    img.src = menu.image;
    box.append(img);
    cover.append(box);
  };
  cover = document.createElement("div");
  cover.className = `${ID}-menu ${ID}-cover`;
  applyLook(cover, menu);
  if (menu.image) {
    if (menu.wash === "picture") addPicture(`${ID}-wash`);
    addPicture(`${ID}-picture ${ID}-fade-${menu.fade}`);
  }
  document.body.append(cover);
  setTimeout(removeCover, COVER_LIMIT);
}

export const hasCover = () => !!cover;

export function removeCover() {
  cover?.remove();
  cover = null;
}

/** Pass the menu's colours, border, wash and picture framing to the stylesheet. */
export function applyLook(element, menu) {
  for (const name of ["background", "text", "accent", "shadow"]) element.style.setProperty(`--${ID}-${name}`, menu[name]);
  element.style.setProperty(`--${ID}-border-color`, menu.borderColor);
  element.setAttribute(`data-${ID}-border`, menu.border);
  element.style.setProperty(`--${ID}-wash-x`, `${menu.washX}%`);
  element.style.setProperty(`--${ID}-wash-y`, `${menu.washY}%`);
  element.style.setProperty(`--${ID}-picture-x`, `${menu.pictureX}%`);
  element.style.setProperty(`--${ID}-picture-y`, `${menu.pictureY}%`);
  element.style.setProperty(`--${ID}-picture-zoom`, menu.pictureZoom);
}
