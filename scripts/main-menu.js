import { ID } from "./constants.js";
import { claim, release } from "./claim.js";
import { getMenu } from "./menu-data.js";
import { describeMenu, findTarget } from "./targets.js";
import { JournalView } from "./journal-view.js";
import { MenuEditor } from "./menu-editor.js";
import { ownCharacterTarget } from "./own-character.js";
import { describeParty, hasPartyPage } from "./party.js";
import { beginSession, isBeginning } from "./session.js";
import { applyLook, gameReady, hasCover, interfaceReady, removeCover } from "./startup.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const isMusicPlaying = () => game.playlists.some((playlist) => playlist.playing);

/** How long after entering the game a refresh still belongs to the same session. */
const SESSION_LENGTH = 12 * 60 * 60 * 1000;

const enteredKey = () => `${ID}.${game.world.id}.entered`;

/** Whether this browser went into the game not long ago, so refreshing it mid-game does not start the music. */
const enteredLately = () => Date.now() - Number(localStorage.getItem(enteredKey())) < SESSION_LENGTH;

/** The full-screen menu. It sits above Foundry's interface and below its windows. */
export class MainMenu extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-menu`,
    classes: [`${ID}-menu`],
    window: { frame: false, positioned: false },
    actions: {
      openEntry: MainMenu.#onOpenEntry,
      openCharacter: MainMenu.#onOpenCharacter,
      claimCharacter: MainMenu.#onClaimCharacter,
      releaseCharacter: MainMenu.#onReleaseCharacter,
      pickOwnCharacter: MainMenu.#onPickOwnCharacter,
      chooseParty: MainMenu.#onChooseParty,
      closeParty: MainMenu.#onCloseParty,
      toggleMusic: MainMenu.#onToggleMusic,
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

  /** The last click on an entry. While Foundry loads, only that one counts. */
  #lastClick = null;

  /** Whether the party's page covers the picture. */
  #showsParty = false;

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

  /** Show the party's page or go back to the picture. If a journal lies over the page, it only closes the journal. */
  async toggleParty(show) {
    const journalWasOpen = !!JournalView.close();
    this.#showsParty = show ?? (journalWasOpen || !this.#showsParty);
    await this.render({ parts: ["party"] });
    if (this.#showsParty) this.element?.querySelector(`.${ID}-party`).classList.add(`${ID}-arriving`);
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
    // The last character may have been deleted while the page was up.
    this.#showsParty &&= hasPartyPage();
    return {
      ...describeMenu(menu),
      party: this.#showsParty ? describeParty() : null,
      isGM: game.user.isGM,
      leaveLabel: MainMenu.#entered ? "SESSION_BOOKENDS.Menu.Return" : "SESSION_BOOKENDS.Menu.Enter",
      // Other music is left alone, so the button only shows when it can't play over any.
      hasMusic: !!playlist && (playlist.playing || !isMusicPlaying()),
      musicPlaying: !!playlist?.playing
    };
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    this.element.tabIndex = -1;
    this.element.setAttribute("role", "dialog");
    // Keep key presses from moving tokens or the map hidden behind the menu.
    this.element.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (event.key !== "Escape") return;
      if (this.#showsParty) this.toggleParty(false);
      else this.#enterGame();
    });
    this.element.focus();
    if (!hasCover()) return;
    // The cover shows the same picture, so only the words fade in. It goes once the menu's own copy is drawn.
    this.element.classList.add(`${ID}-covered`, `${ID}-words-arriving`);
    const pictures = [...this.element.querySelectorAll("img")].map((img) => img.decode());
    Promise.allSettled(pictures).then(removeCover);
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.setAttribute("aria-label", context.title);
    applyLook(this.element, context);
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
    this.#showsParty = false;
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
    await game.actors.get(button.dataset.id)?.sheet.render(true);
  }

  static async #onClaimCharacter() {
    await interfaceReady;
    await claim();
  }

  static async #onReleaseCharacter() {
    await interfaceReady;
    await release();
  }

  /** A player without a character chooses or creates one from the party's page. */
  static async #onPickOwnCharacter() {
    await interfaceReady;
    await ownCharacterTarget().open?.();
  }

  /** The GM's way from the page to the list of who is on it. */
  static async #onChooseParty() {
    await this.#openEditor("characters");
  }

  static #onCloseParty() {
    return this.toggleParty(false);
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

  static async #onEdit() {
    await this.#openEditor();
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
