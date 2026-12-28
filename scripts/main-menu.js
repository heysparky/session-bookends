import { ID } from "./constants.js";
import { getMenu } from "./menu-data.js";
import { findTarget } from "./targets.js";
import { JournalBook } from "./journal-book.js";
import { MenuEditor } from "./menu-editor.js";
import { applyLook, gameReady, hasCover, interfaceReady, removeCover } from "./startup.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const isMusicPlaying = () => game.playlists.some((playlist) => playlist.playing);

/** The full-screen menu. It sits above Foundry's interface and below its windows. */
export class MainMenu extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-menu`,
    classes: [`${ID}-menu`],
    window: { frame: false, positioned: false },
    actions: {
      openEntry: MainMenu.#onOpenEntry,
      toggleMusic: MainMenu.#onToggleMusic,
      edit: MainMenu.#onEdit,
      leave: MainMenu.#onLeave
    }
  };

  static PARTS = { menu: { template: `modules/${ID}/templates/main-menu.hbs` } };

  static #current = null;

  /** True once this user has gone from the menu into the game, until they refresh. */
  static #entered = false;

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
      if (!this.#entered) await this.#startMusic();
    } finally {
      if (!this.#current?.rendered) removeCover();
    }
  }

  /**
   * Open the menu. The active GM also starts its music, but only at the start of
   * the session, and never over anything that is already playing.
   */
  static async open({ music = !this.#entered } = {}) {
    await this.#instance.render({ force: true });
    if (music) await this.#startMusic();
  }

  static async #startMusic() {
    const playlist = game.playlists.get(getMenu().playlist);
    if (playlist && game.users.activeGM?.isSelf && !isMusicPlaying()) {
      await playlist.playAll();
    }
  }

  static toggle() {
    return this.#instance.rendered ? this.#instance.#enterGame() : this.open();
  }

  /** Redraw the menu if it is on screen. */
  static refresh() {
    if (!this.#instance.rendered) return;
    this.#instance.element.classList.remove(`${ID}-covered`);
    this.#instance.render();
  }

  #enterGame() {
    MainMenu.#entered = true;
    removeCover();
    return this.close();
  }

  async _prepareContext() {
    const menu = getMenu();
    const playlist = game.playlists.get(menu.playlist);
    return {
      ...menu,
      title: menu.title || game.world.title,
      entries: menu.entries.flatMap((entry, index) => {
        const target = findTarget(entry.target);
        return target ? [{ index, label: target.status ?? (entry.label || target.name), canOpen: !!target.open }] : [];
      }),
      isGM: game.user.isGM,
      hasWash: !!menu.image && menu.wash === "picture",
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
      if (event.key === "Escape") this.#enterGame();
    });
    this.element.focus();
    if (!hasCover()) return;
    // The cover shows the same picture, so only the words fade in. It goes once the menu's own copy is drawn.
    this.element.classList.add(`${ID}-covered`);
    const pictures = [...this.element.querySelectorAll("img")].map((img) => img.decode());
    Promise.allSettled(pictures).then(removeCover);
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.setAttribute("aria-label", context.title);
    applyLook(this.element, context);
  }

  /** Foundry's closing animation shrinks a window towards its title bar. Without one, that flashes at the top of the screen. */
  close(options = {}) {
    return super.close({ ...options, animate: false });
  }

  _onClose(options) {
    super._onClose(options);
    JournalBook.close();
  }

  static async #onOpenEntry(event, button) {
    const target = findTarget(getMenu().entries[button.dataset.index]?.target);
    if (!target?.open) return this.render();
    // The menu can be up before the thing it opens is ready.
    button.classList.add(`${ID}-waiting`);
    await (target.leavesMenu ? gameReady : interfaceReady);
    button.classList.remove(`${ID}-waiting`);
    await target.open();
    if (target.leavesMenu) await this.#enterGame();
  }

  static async #onToggleMusic() {
    await gameReady;
    const playlist = game.playlists.get(getMenu().playlist);
    if (playlist?.playing) await playlist.stopAll();
    else await playlist?.playAll();
  }

  static async #onEdit() {
    await gameReady;
    await this.close();
    await new MenuEditor().render({ force: true });
  }

  static async #onLeave() {
    await this.#enterGame();
  }
}
