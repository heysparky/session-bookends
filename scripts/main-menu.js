import { ID } from "./constants.js";
import { getMenu } from "./menu-data.js";
import { findTarget } from "./targets.js";
import { MenuEditor } from "./menu-editor.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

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

  static get #instance() {
    return (this.#current ??= new MainMenu());
  }

  /** Open the menu. The active GM also starts its music, unless something is already playing. */
  static async open() {
    await this.#instance.render({ force: true });
    const playlist = game.playlists.get(getMenu().playlist);
    if (playlist && game.users.activeGM?.isSelf && !game.playlists.some((p) => p.playing)) {
      await playlist.playAll();
    }
  }

  static toggle() {
    return this.#instance.rendered ? this.#instance.close() : this.open();
  }

  /** Redraw the menu if it is on screen. */
  static refresh() {
    if (this.#instance.rendered) this.#instance.render();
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
      hasMusic: !!playlist,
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
      if (event.key === "Escape") this.close();
    });
    this.element.focus();
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    this.element.setAttribute("aria-label", context.title);
    for (const name of ["background", "text", "accent"]) {
      this.element.style.setProperty(`--${ID}-${name}`, context[name]);
    }
  }

  static async #onOpenEntry(event, button) {
    const target = findTarget(getMenu().entries[button.dataset.index]?.target);
    if (!target?.open) return this.render();
    await target.open();
    if (target.leavesMenu) await this.close();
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
    await this.close();
  }
}
