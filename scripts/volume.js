import { ID } from "./constants.js";

/**
 * The music's volume on the menu, for each person on their own computer. It is Foundry's
 * own setting, the one behind the Music slider in the Playlists sidebar, so the two always agree.
 */
const SETTING = "globalPlaylistVolume";

/** The volume that turning the sound back on returns to. */
let lastVolume = 0;

const { AudioHelper } = foundry.audio;

/** What is heard now. Foundry can also silence everything at once. */
const getVolume = () => (game.audio.globalMute ? 0 : game.settings.get("core", SETTING));

async function setVolume(volume) {
  if (volume > 0) game.audio.globalMute = false;
  await game.settings.set("core", SETTING, volume);
}

/** Make the control on the menu follow the volume. */
export function showVolume(menu) {
  const control = menu?.querySelector(`.${ID}-volume`);
  if (!control) return;
  const volume = getVolume();
  if (volume > 0) lastVolume = volume;
  const [button, slider] = control.children;
  slider.value = AudioHelper.volumeToInput(volume);
  button.setAttribute("aria-pressed", volume === 0);
  button.firstElementChild.className = `fa-solid ${volume > 0 ? "fa-volume-high" : "fa-volume-xmark"}`;
}

/** Follow the slider while it moves. */
export async function onSlide({ target }) {
  if (target.matches(`.${ID}-volume input`)) await setVolume(AudioHelper.inputToVolume(target.value));
}

/** Silence the music, or bring it back as loud as it was. After a refresh in silence, it comes back at half. */
export async function toggleMute() {
  await setVolume(getVolume() > 0 ? 0 : lastVolume || game.settings.get("core", SETTING) || 0.5);
}
