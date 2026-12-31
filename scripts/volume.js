import { ID } from "./constants.js";

/**
 * The music's volume on the menu, for each person on their own computer. It is Foundry's
 * own setting, the one behind the Music slider in the Playlists sidebar, so the two always agree.
 */
const SETTING = "globalPlaylistVolume";

const { AudioHelper } = foundry.audio;

/** What is heard now. Foundry can also silence everything at once. */
const getVolume = () => (game.audio.globalMute ? 0 : game.settings.get("core", SETTING));

/** Foundry's own sound button, beside its macro bar. */
const foundryButton = () => ui.hotbar?.element?.querySelector("[data-action='mute']");

/** What makes that button look the way it does. Foundry's rules for it need not reach the menu. */
const LOOK = ["width", "height", "padding", "border", "border-radius", "background", "box-shadow", "font-size"];

/** Turn all of Foundry's sound off or on for this person, the way its own button does, so that button follows. */
export function toggleMute() {
  const button = foundryButton();
  if (button) button.click();
  else game.audio.globalMute = !game.audio.globalMute;
}

/** Make the control on the menu follow Foundry's. */
export function showVolume(menu) {
  const control = menu?.querySelector(`.${ID}-volume`);
  if (!control) return;
  const [button, slider] = control.children;
  slider.value = AudioHelper.volumeToInput(getVolume());
  const isMuted = game.audio.globalMute;
  button.setAttribute("aria-pressed", isMuted);
  const original = foundryButton();
  button.className = original?.className ?? `ui-control icon fa-solid ${isMuted ? "fa-volume-xmark" : "fa-volume-high"}`;
  if (!original) return;
  button.innerHTML = original.innerHTML;
  const look = getComputedStyle(original);
  for (const name of LOOK) button.style.setProperty(name, look.getPropertyValue(name));
}

/** Follow the slider while it moves. */
export async function onSlide({ target }) {
  if (!target.matches(`.${ID}-volume input`)) return;
  const volume = AudioHelper.inputToVolume(target.value);
  if (volume > 0 && game.audio.globalMute) toggleMute();
  await game.settings.set("core", SETTING, volume);
}
