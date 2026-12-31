import { ID } from "./constants.js";
import { characterActions } from "./character-actions.js";
import { claim, release } from "./claim.js";
import { getMenu } from "./menu-data.js";
import { describeMenu, findTarget } from "./targets.js";
import { JournalView } from "./journal-view.js";
import { MenuEditor } from "./menu-editor.js";
import { chooseCharacter, createCharacter } from "./own-character.js";
import { describeParty, findCharacters } from "./party.js";
import { ownJournal } from "./personal-journal.js";
import { redraw } from "./redraw.js";
import { beginSession, isBeginning } from "./session.js";
import { applyLook, gameReady, hasCover, interfaceReady, removeCover } from "./startup.js";
import { onSlide, showVolume } from "./volume.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const isMusicPlaying = () => game.playlists.some((playlist) => playlist.playing);

/** How long after entering the game a refresh still belongs to the same session. */
const SESSION_LENGTH = 12 * 60 * 60 * 1000;

const enteredKey = () => `${ID}.${game.world.id}.entered`;

/** Whether this browser went into the game not long ago, so refreshing it mid-game does not start the music. */
const enteredLately = () => Date.now() - Number(localStorage.getItem(enteredKey())) < SESSION_LENGTH;

/** Whether these are the keys that open the menu, which the user can change in Foundry's controls. */
function isMenuKey(event) {
  const held = { SHIFT: event.shiftKey, CONTROL: event.ctrlKey || event.metaKey, ALT: event.altKey };
  return game.keybindings.get(ID, "toggleMenu").some(({ key, modifiers }) => {
    const wanted = modifiers.map((name) => name.toUpperCase());
    return key === event.code && Object.entries(held).every(([name, isHeld]) => isHeld === wanted.includes(name));
  });
}

/** How far to the front a window is. Older windows hold their element in a list. */
function layerOf({ element }) {
  return Number(getComputedStyle(element instanceof HTMLElement ? element : element[0]).zIndex) || 0;
}

/** Foundry's windows that lie on top of the menu, the front one first. */
const openWindows = () => [...foundry.applications.instances.values(), ...Object.values(ui.windows)]
  .filter((app) => app.rendered && !app.minimized && (app.hasFrame ?? true))
  .sort((a, b) => layerOf(b) - layerOf(a));

/** The full-screen menu. It sits above Foundry's interface and below its windows. */
export class MainMenu extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-menu`,
    classes: [`${ID}-menu`],
    window: { frame: false, positioned: false },
    actions: {
      openEntry: MainMenu.#onOpenEntry,
      openCharacter: MainMenu.#onOpenCharacter,
      openOwnJournal: MainMenu.#onOpenOwnJournal,
      claimCharacter: MainMenu.#onClaimCharacter,
      selectCharacter: MainMenu.#onSelectCharacter,
      releaseCharacter: MainMenu.#onReleaseCharacter,
      createCharacter: MainMenu.#onCreateCharacter,
      closeParty: MainMenu.#onCloseParty,
      toggleMusic: MainMenu.#onToggleMusic,
      toggleVolume: MainMenu.#onToggleVolume,
      begin: MainMenu.#onBegin,
      edit: MainMenu.#onEdit,
      leave: MainMenu.#onLeave
    }
  };

  static PARTS = {
    menu: { template: `modules/${ID}/templates/main-menu.hbs` },
    party: { template: `modules/${ID}/templates/party.hbs` }
  };

  static #current = null;

  /** True once this user has gone from the menu into the game, until they refresh. */
  static #entered = false;

  /** Whether the GM went to the editor from the party's page, to come back there after saving. */
  static #cameFromParty = false;

  /** The last click on an entry. While Foundry loads, only that one counts. */
  #lastClick = null;

  /** Whether "Characters" is open: its sub menu, and the party's page over the picture if anyone is on it. */
  #showsParty = false;

  /** Whether the volume is out beside the music note. */
  #showsVolume = false;

  static get #instance() {
    return (this.#current ??= new MainMenu());
  }

  /**
   * Open the menu while Foundry is still loading. If it is too early for that, a
   * later call tries again.
   */
  static async openEarly() {
    if (this.#entered || this.#instance.rendered) return;
    try {
      await this.#instance.render({ force: true });
    } catch (error) {
      this.#current = null;
      if (game.ready) throw error;
    }
  }

  /** Foundry has loaded: open the menu if that has not worked yet, and start its music. */
  static async finishStartup() {
    try {
      await this.openEarly();
      // Other modules may only be ready now, and documents may have changed since the menu was drawn.
      this.refresh();
      if (!this.#entered && !enteredLately()) await this.#startMusic();
    } finally {
      if (!this.#current?.rendered) removeCover();
    }
  }

  /**
   * Open the menu. The active GM also starts its music, but only at the start of
   * the session, and never over anything that is already playing.
   */
  static async open({ music = !this.#entered && !enteredLately() } = {}) {
    this.#instance.#showsParty ||= this.#cameFromParty;
    this.#cameFromParty = false;
    await this.#instance.render({ force: true });
    if (music) await this.#startMusic();
  }

  static async #startMusic() {
    // During the countdown the music has already made way for the intro track.
    if (isBeginning()) return;
    const playlist = game.playlists.get(getMenu().playlist);
    if (playlist && game.users.activeGM?.isSelf && !isMusicPlaying()) {
      await playlist.playAll();
    }
  }

  static toggle() {
    return this.#instance.rendered ? this.#instance.#enterGame() : this.open();
  }

  /** Take this user from the menu into the game, or only note that they are in it if the menu is closed. */
  static async enterGame() {
    await this.#instance.#enterGame();
  }

  /** Redraw the menu if it is on screen. */
  static refresh() {
    if (!this.#instance.rendered) return;
    // The words fade in only once. The "covered" class stays, or the whole menu would fade in again and show the map.
    this.#instance.element.classList.remove(`${ID}-words-arriving`);
    this.#instance.render();
  }

  /** Follow the music's volume, without redrawing the menu while someone moves the slider. */
  static followVolume() {
    showVolume(this.#instance.element);
  }

  /** Show the party's page or go back to the picture. If a journal lies over the page, it only closes the journal. */
  async toggleParty(show) {
    const journalWasOpen = !!JournalView.close();
    this.#showsParty = show ?? (journalWasOpen || !this.#showsParty);
    await this.render();
    if (this.#showsParty) this.element?.querySelectorAll(`.${ID}-party, .${ID}-actions`).forEach((part) => part.classList.add(`${ID}-arriving`));
  }

  #enterGame() {
    MainMenu.#entered = true;
    localStorage.setItem(enteredKey(), Date.now());
    removeCover();
    return this.rendered ? this.close() : this;
  }

  async _prepareContext() {
    const menu = getMenu();
    const playlist = game.playlists.get(menu.playlist);
    const { entries, ...described } = describeMenu(menu);
    const actions = characterActions();
    const isOpen = this.#showsParty;
    return {
      ...described,
      entries: entries.map((entry) => (entry.isParty && actions.length ? { ...entry, hasActions: true, isOpen, actions } : entry)),
      // An empty page is only for the GM, who can fill it.
      party: isOpen && (game.user.isGM || findCharacters().length) ? describeParty() : null,
      isGM: game.user.isGM,
      leaveLabel: MainMenu.#entered ? "SESSION_BOOKENDS.Menu.Return" : "SESSION_BOOKENDS.Menu.Enter",
      // Other music is left alone, so the button only shows when it can't play over any.
      hasMusic: game.user.isGM && !!playlist && (playlist.playing || !isMusicPlaying()),
      musicPlaying: !!playlist?.playing,
      hasVolume: isMusicPlaying(),
      showsVolume: this.#showsVolume
    };
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.tabIndex = -1;
    this.element.setAttribute("role", "dialog");
    this.element.addEventListener("input", onSlide);
    window.addEventListener("keydown", this.#onKeyDown, { capture: true });
    this.element.focus();
    if (!hasCover()) return;
    // The cover shows the same picture, so only the words fade in. It goes once the menu's own copy is drawn.
    this.element.classList.add(`${ID}-covered`, `${ID}-words-arriving`);
    const pictures = [...this.element.querySelectorAll("img")].map((img) => img.decode());
    Promise.allSettled(pictures).then(removeCover);
  }

  /** Redraw what is already on screen in place, so a change elsewhere in the world does not make the page stutter. */
  _replaceHTML(result, content, options) {
    for (const [part, drawn] of Object.entries(result)) {
      const shown = content.querySelector(`[data-application-part="${part}"]`);
      if (!shown) continue;
      redraw(shown, drawn, [`${ID}-arriving`, `${ID}-waiting`]);
      delete result[part];
    }
    super._replaceHTML(result, content, options);
  }

  /**
   * Key presses for the menu and the journal beside it. They never reach Foundry, because they would
   * move tokens on the map behind the menu. After a click beside a button nothing has the focus, so
   * those count too. In Foundry's own windows, keys do what they always do.
   */
  #onKeyDown = (event) => {
    const { target } = event;
    const isOurs = target === document.body || this.element?.contains(target) || JournalView.contains(target);
    if (!isOurs) return;
    event.stopPropagation();
    if (event.key === "Escape") this.#goBack();
    else if (isMenuKey(event)) {
      if (!event.repeat) this.#enterGame();
    } else if (["Enter", " "].includes(event.key) && target.matches("[role='button']")) target.click();
    // The arrow keys move the volume while its slider has the focus.
    else if (target.matches("input") || !JournalView.handleKey(event)) return;
    event.preventDefault();
  };

  /** One step back: from a window on top of the menu, then the journal, the party's page, and at last the menu itself. */
  #goBack() {
    const [onTop] = openWindows();
    if (onTop) return onTop.close();
    if (JournalView.isOpen) return JournalView.close();
    if (this.#showsParty) return this.toggleParty(false);
    return this.#enterGame();
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.setAttribute("aria-label", context.title);
    applyLook(this.element, context);
    showVolume(this.element);
    this.element.classList.toggle(`${ID}-shows-party`, !!context.party);
    // Redrawing drops the focus, and without it key presses would reach the map.
    if (document.activeElement === document.body) this.element.focus();
  }

  /** Foundry's closing animation shrinks a window toward its title bar. Without one, that flashes at the top of the screen. */
  close(options = {}) {
    return super.close({ ...options, animate: false });
  }

  _onClose(options) {
    super._onClose(options);
    window.removeEventListener("keydown", this.#onKeyDown, { capture: true });
    this.#showsParty = false;
    this.#showsVolume = false;
    JournalView.close();
  }

  static async #onOpenEntry(event, button) {
    const target = findTarget(getMenu().entries[button.dataset.index]?.target);
    if (!target?.open) return this.render();
    // The menu can be up before the thing it opens is ready.
    const click = (this.#lastClick = {});
    button.classList.add(`${ID}-waiting`);
    await (target.leavesMenu ? gameReady : interfaceReady);
    button.classList.remove(`${ID}-waiting`);
    if (click !== this.#lastClick || !this.element?.isConnected) return;
    await target.open(this);
    if (target.leavesMenu) await this.#enterGame();
  }

  static async #onOpenCharacter(event, button) {
    await interfaceReady;
    const actor = game.actors.get(button.dataset.id);
    if (!actor) return;
    // Others only see the art. A sheet with limited permission shows little more than that.
    if (actor.testUserPermission(game.user, "OBSERVER")) await actor.sheet.render(true);
    else await new foundry.applications.apps.ImagePopout({ src: actor.img, window: { title: actor.name } }).render({ force: true });
  }

  /** The player's personal journal, from the button on their own character. */
  static async #onOpenOwnJournal() {
    await interfaceReady;
    const journal = ownJournal();
    if (journal) await JournalView.open(journal.id);
  }

  static async #onClaimCharacter() {
    await interfaceReady;
    await claim();
  }

  static async #onSelectCharacter() {
    await interfaceReady;
    await chooseCharacter();
  }

  static async #onReleaseCharacter() {
    await interfaceReady;
    await release();
  }

  static async #onCreateCharacter() {
    await interfaceReady;
    await createCharacter();
  }

  static #onCloseParty() {
    return this.toggleParty(false);
  }

  /** Slide the volume out from the music note, or back in. */
  static #onToggleVolume() {
    this.#showsVolume = !this.#showsVolume;
    return this.render({ parts: ["menu"] });
  }

  static async #onToggleMusic() {
    await gameReady;
    const playlist = game.playlists.get(getMenu().playlist);
    if (playlist?.playing) await playlist.stopAll();
    else await playlist?.playAll();
  }

  static async #onBegin(event, button) {
    button.disabled = true;
    await gameReady;
    await beginSession();
    button.disabled = false;
  }

  /** On the party's page, the editor opens where its characters are chosen. */
  static async #onEdit() {
    const showsParty = this.#showsParty;
    await this.#openEditor(showsParty ? "characters" : undefined);
    MainMenu.#cameFromParty = showsParty;
  }

  async #openEditor(tab) {
    await gameReady;
    await this.close();
    await MenuEditor.open(tab);
  }

  static async #onLeave() {
    await this.#enterGame();
  }
}
