import { ID } from "./constants.js";
import { getMenu } from "./menu-data.js";
import { findTarget } from "./targets.js";
import { MenuEditor } from "./menu-editor.js";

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
   * Open the menu. The active GM also starts its music, but only at the start of
   * the session, and never over anything that is already playing.
   */
  static async open({ music = !this.#entered } = {}) {
    await this.#instance.render({ force: true });
    const playlist = game.playlists.get(getMenu().playlist);
    if (music && playlist && game.users.activeGM?.isSelf && !isMusicPlaying()) {
      await playlist.playAll();
    }
  }

  static toggle() {
    return this.#instance.rendered ? this.#instance.#enterGame() : this.open();
  }

  /** Redraw the menu if it is on screen. */
  static refresh() {
    if (this.#instance.rendered) this.#instance.render();
  }

  #enterGame() {
    MainMenu.#entered = true;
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
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.setAttribute("aria-label", context.title);
    for (const name of ["background", "text", "accent"]) {
      this.element.style.setProperty(`--${ID}-${name}`, context[name]);
    }
    for (const axis of ["X", "Y"]) {
      this.element.style.setProperty(`--${ID}-wash-${axis.toLowerCase()}`, `${context[`wash${axis}`]}%`);
    }
  }

  static async #onOpenEntry(event, button) {
    const target = findTarget(getMenu().entries[button.dataset.index]?.target);
    if (!target?.open) return this.render();
    await target.open();
    if (target.leavesMenu) await this.#enterGame();
  }

  static async #onToggleMusic() {
    const playlist = game.playlists.get(getMenu().playlist);
    if (playlist?.playing) await playlist.stopAll();
    else await playlist?.playAll();
  }

  static async #onEdit() {
    await this.close();
    await new MenuEditor().render({ force: true });
  }

  static async #onLeave() {
    await this.#enterGame();
  }
}
