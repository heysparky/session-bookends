import { ID } from "./constants.js";

/**
 * The music's volume on the menu, for each person on their own computer. It is Foundry's
 * own setting, the one behind the Music slider in the Playlists sidebar, so the two always agree.
 */
const SETTING = "globalPlaylistVolume";

const { AudioHelper } = foundry.audio;

/** What is heard now. Foundry can also silence everything at once. */
const getVolume = () => (game.audio.globalMute ? 0 : game.settings.get("core", SETTING));

/** Undo Foundry's own silence, the way the button beside its macro bar does, so that button follows. */
function unmute() {
  const button = ui.hotbar?.element?.querySelector("[data-action='mute']");
  if (button) button.click();
  else game.audio.globalMute = false;
}

/** Make the control on the menu follow Foundry's. */
export function showVolume(menu) {
  const control = menu?.querySelector(`.${ID}-volume`);
  if (!control) return;
  const volume = getVolume();
  control.querySelector("input").value = AudioHelper.volumeToInput(volume);
  // The stylesheet crosses the note out.
  control.classList.toggle(`${ID}-silent`, volume === 0);
}

/** Follow the slider while it moves. All the way down is silence. */
export async function onSlide({ target }) {
  if (!target.matches(`.${ID}-volume input`)) return;
  const volume = AudioHelper.inputToVolume(Number(target.value));
  if (volume > 0 && game.audio.globalMute) unmute();
  await game.settings.set("core", SETTING, volume);
}
