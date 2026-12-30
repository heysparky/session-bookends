import { ID } from "./constants.js";
import { JournalView } from "./journal-view.js";
import { MainMenu } from "./main-menu.js";
import { getMenu } from "./menu-data.js";
import { applyLook } from "./startup.js";

/** How long the music takes to fade out before the intro track, in milliseconds. */
const MUSIC_FADE = 2000;

/** How long the screen takes to go dark and to come back, as in styles/main.css, and how long it stays dark. */
const SCREEN_FADE = 2500;
const DARK = 1000;

/** How far apart the clocks of two computers may be. */
const CLOCKS_DIFFER = 60000;

const wait = (time) => new Promise((resolve) => setTimeout(resolve, time));

const isActiveGM = () => !!game.users.activeGM?.isSelf;

/** Set what every client follows: when the screen goes dark, by the server's clock, or 0 after the GM cancels. */
const setStart = (startsAt) => game.settings.set(ID, "start", { startsAt, setAt: Date.now() });

/** How long the whole wait is, from the GM's click until the screen goes dark. */
const fullWait = () => Math.max(MUSIC_FADE, getMenu().countdown * 60000);

/**
 * Whether a session is about to begin. The server's clock starts over when the world is
 * launched, so the time of day tells a countdown from one left over from an earlier launch.
 */
export function isBeginning() {
  const { startsAt, setAt } = game.settings.get(ID, "start");
  const left = startsAt - game.time.serverTime;
  return startsAt > 0 && left > 0 && left <= fullWait() && Date.now() - setAt < fullWait() + CLOCKS_DIFFER;
}

/** What this client is counting down to, or null. */
let counting = null;

let isPlaying = false;

/** The GM begins the session. Without a countdown, it only waits for the music to fade. */
export function beginSession() {
  return setStart(game.time.serverTime + fullWait());
}

/** The GM has begun the session, cut the countdown short or canceled it. */
export function followSession({ startsAt }) {
  const wasCounting = !!counting;
  // Someone still loading joins a countdown as soon as they can.
  if (!game.ready && !wasCounting) return;
  if (!startsAt) {
    if (wasCounting) cancel();
    return;
  }
  count(startsAt);
  if (!wasCounting) switchMusic(playIntro);
}

/** Join a countdown that began before this user was here. This is tried a few times while Foundry loads. */
export function joinSession() {
  if (!counting && isBeginning()) count(game.settings.get(ID, "start").startsAt);
}

function count(startsAt) {
  clearTimeout(counting?.timer);
  counting = { startsAt, timer: null, element: counting?.element ?? null };
  if (!counting.element && getMenu().countdown > 0) counting.element = addCountdown();
  tick();
}

/** Show the time left, and wait for the next whole second. */
function tick() {
  const left = Math.max(0, counting.startsAt - game.time.serverTime);
  const seconds = Math.ceil(left / 1000);
  const clock = counting.element?.querySelector("strong");
  if (clock) clock.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
  if (!left) {
    const { element } = counting;
    counting = null;
    // Someone still loading keeps the menu, and enters when they are ready.
    if (!game.ready) {
      element?.remove();
      return;
    }
    playTransition().finally(() => element?.remove());
    return;
  }
  counting.timer = setTimeout(tick, left % 1000 || 1000);
}

function cancel() {
  clearTimeout(counting.timer);
  counting.element?.remove();
  counting = null;
  switchMusic(playMenuMusic);
}

/** The countdown, small and out of the way, so people can go on with what they are doing. Only the GM's buttons can be clicked. */
function addCountdown() {
  const element = document.createElement("div");
  element.className = `${ID}-countdown`;
  element.setAttribute("role", "timer");
  applyLook(element, getMenu());
  const label = document.createElement("span");
  label.textContent = game.i18n.localize("SESSION_BOOKENDS.Session.BeginsIn");
  element.append(label, document.createElement("strong"));
  if (game.user.isGM) {
    const buttons = document.createElement("div");
    buttons.append(
      addButton("SESSION_BOOKENDS.Session.StartNow", () => setStart(game.time.serverTime)),
      addButton("SESSION_BOOKENDS.Session.Cancel", () => setStart(0))
    );
    element.append(buttons);
  }
  document.body.append(element);
  return element;
}

function addButton(label, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = game.i18n.localize(label);
  button.addEventListener("click", onClick);
  return button;
}

/**
 * Take this user through black into the game. Open windows stay as they are, and a journal
 * that was being read in the menu opens in Foundry's own window.
 */
async function playTransition() {
  if (isPlaying) return;
  isPlaying = true;
  // The stylesheet leaves the dark out for people who turn motion off, so there is nothing to wait for.
  const isStill = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const pause = (time) => (isStill ? null : wait(time));
  const blackout = document.createElement("div");
  blackout.className = `${ID}-blackout`;
  document.body.append(blackout);
  // The browser only fades from a state that it has worked out before.
  getComputedStyle(blackout).opacity;
  blackout.classList.add(`${ID}-dark`);
  try {
    await pause(SCREEN_FADE);
    if (isActiveGM() && game.paused) game.togglePause(false, { broadcast: true });
    await JournalView.moveToFoundry();
    await MainMenu.enterGame();
    await pause(DARK);
  } finally {
    // Whatever goes wrong, nobody is left in the dark.
    blackout.classList.remove(`${ID}-dark`);
    wait(SCREEN_FADE).then(() => {
      blackout.remove();
      isPlaying = false;
    });
  }
}

let music = Promise.resolve();

/** Whether the menu's own music was playing when the session began, to bring it back if the GM cancels. */
let hadMenuMusic = false;

/** Fade out all music, then play something else. One switch at a time, so canceling at once can't mix two of them up. */
function switchMusic(play) {
  // Loaded while the old music fades, so that it starts for everyone together.
  if (play === playIntro) findIntro()?.load();
  music = music.then(async () => {
    fadeMusic();
    await wait(MUSIC_FADE);
    if (isActiveGM()) await play();
  }).catch((error) => console.error(`${ID} | The music could not change`, error));
}

const playingPlaylists = () => game.playlists.filter((playlist) => playlist.playing);

const stopMusic = () => Promise.all(playingPlaylists().map((playlist) => playlist.stopAll()));

/** Fade what this client hears. Foundry's own fade is a setting of each playlist, and usually off. */
function fadeMusic() {
  for (const { sounds } of playingPlaylists()) {
    for (const { sound } of sounds) if (sound?.playing) sound.fade(0, { duration: MUSIC_FADE });
  }
}

/** The track the GM chose, or null if there is none or it was deleted. */
function findIntro() {
  const { intro } = getMenu();
  return intro ? fromUuidSync(intro) : null;
}

async function playIntro() {
  hadMenuMusic = !!game.playlists.get(getMenu().playlist)?.playing;
  await stopMusic();
  const intro = findIntro();
  await intro?.parent.playSound(intro);
}

async function playMenuMusic() {
  await stopMusic();
  if (hadMenuMusic) await game.playlists.get(getMenu().playlist)?.playAll();
}
