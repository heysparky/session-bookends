import { ID, FADES, WASHES } from "./constants.js";
import { getMenu } from "./menu-data.js";
import { targetGroups } from "./targets.js";

const STARTER = "starter";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** The GM's window for changing the menu. Nothing is saved until Save is pressed. */
export class MenuEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-editor`,
    classes: [`${ID}-editor`, "standard-form"],
    tag: "form",
    position: { width: 640 },
    window: { title: "SESSION_BOOKENDS.Editor.Title", icon: "fa-solid fa-book-open", contentClasses: ["standard-form"] },
    form: { handler: MenuEditor.#onSave, closeOnSubmit: true },
    actions: {
      addEntry: MenuEditor.#onAddEntry,
      removeEntry: MenuEditor.#onRemoveEntry,
      moveEntry: MenuEditor.#onMoveEntry
    }
  };

  static TABS = {
    main: {
      initial: "look",
      labelPrefix: "SESSION_BOOKENDS.Editor.Tab",
      tabs: [
        { id: "look", icon: "fa-solid fa-image" },
        { id: "colors", icon: "fa-solid fa-palette" },
        { id: "entries", icon: "fa-solid fa-list" },
        { id: "journals", icon: "fa-solid fa-book" },
        { id: "music", icon: "fa-solid fa-music" }
      ]
    }
  };

  static PARTS = {
    tabs: { template: "templates/generic/tab-navigation.hbs" },
    body: { template: `modules/${ID}/templates/menu-editor.hbs`, scrollable: ['[data-tab="entries"]'] },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  #draft = getMenu();

  async _prepareContext(options) {
    const draft = this.#draft;
    return {
      ...await super._prepareContext(options),
      ...draft,
      worldTitle: game.world.title,
      fades: Object.entries(FADES).map(([value, label]) => ({ value, label, selected: value === draft.fade })),
      washes: Object.entries(WASHES).map(([value, label]) => ({ value, label, selected: value === draft.wash })),
      playlists: game.playlists.contents.map(({ id, name }) => ({ id, name, selected: id === draft.playlist })),
      journalGroups: this.#journalGroups(),
      offerStarter: !game.playlists.some((playlist) => playlist.flags[ID]?.starter),
      starterSelected: draft.playlist === STARTER,
      starter: STARTER,
      entries: draft.entries.map((entry, index) => ({
        ...entry,
        index,
        isFirst: index === 0,
        isLast: index === draft.entries.length - 1,
        groups: targetGroups(entry.target)
      })),
      buttons: [{ type: "submit", icon: "fa-solid fa-floppy-disk", label: "SESSION_BOOKENDS.Editor.Save" }]
    };
  }

  /** Every journal under its folder's name, with the campaign journals ticked. Loose ones come first. */
  #journalGroups() {
    const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang, { numeric: true });
    const groups = new Map([null, ...game.journal.folders.contents.sort(byName)].map((folder) => [folder, []]));
    for (const { id, name, folder } of game.journal.contents.sort(byName)) {
      (groups.get(folder) ?? groups.get(null)).push({ id, name, chosen: this.#draft.journals.includes(id) });
    }
    return [...groups].filter(([, journals]) => journals.length).map(([folder, journals]) => ({ name: folder?.name, journals }));
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // Browsers silently refuse to save when the unfinished field is on a hidden tab, so bring that tab forward.
    this.element.addEventListener("invalid", (event) => {
      this.changeTab(event.target.closest(".tab").dataset.tab, "main");
    }, { capture: true });
  }

  async _onRender(context, options) {
    await super._onRender(context, options);
    const picker = this.element.querySelector(".session-bookends-wash-picker");
    const { washX, washY } = this.element.elements;
    const place = (x, y) => {
      washX.value = Math.round(Math.clamp(x, 0, 100));
      washY.value = Math.round(Math.clamp(y, 0, 100));
      this.#showWash();
    };
    picker.addEventListener("click", (event) => {
      const box = picker.getBoundingClientRect();
      place(((event.clientX - box.left) / box.width) * 100, ((event.clientY - box.top) / box.height) * 100);
    });
    picker.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: [-5, 0], ArrowRight: [5, 0], ArrowUp: [0, -5], ArrowDown: [0, 5] }[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      place(Number(washX.value) + step[0], Number(washY.value) + step[1]);
    });
    for (const name of ["image", "background"]) {
      this.element.querySelector(`[name="${name}"]`).addEventListener("change", () => this.#showWash());
    }
    this.#showWash();
  }

  /** Match the preview of the wash to what is in the form. */
  #showWash() {
    const { image, background, washX, washY } = new foundry.applications.ux.FormDataExtended(this.element).object;
    const box = this.element.querySelector(".session-bookends-wash-choice");
    box.classList.toggle("session-bookends-no-picture", !image);
    if (image) box.querySelectorAll("img").forEach((img) => img.setAttribute("src", image));
    box.style.setProperty(`--${ID}-background`, background);
    box.style.setProperty(`--${ID}-wash-x`, `${washX}%`);
    box.style.setProperty(`--${ID}-wash-y`, `${washY}%`);
  }

  /** Keep what has been typed so far when the list of entries changes. */
  #readForm() {
    const { entries, ...rest } = readFields(new foundry.applications.ux.FormDataExtended(this.element));
    Object.assign(this.#draft, rest, { entries });
    return this.#draft.entries;
  }

  static #onAddEntry() {
    this.#readForm().push({ label: "", target: "" });
    this.render();
  }

  static #onRemoveEntry(event, button) {
    this.#readForm().splice(Number(button.dataset.index), 1);
    this.render();
  }

  static #onMoveEntry(event, button) {
    const entries = this.#readForm();
    const from = Number(button.dataset.index);
    const [entry] = entries.splice(from, 1);
    entries.splice(from + Number(button.dataset.by), 0, entry);
    this.render();
  }

  static async #onSave(event, form, formData) {
    const menu = readFields(formData);
    if (menu.playlist === STARTER) menu.playlist = (await createStarterPlaylist()).id;
    const newMusic = menu.playlist !== getMenu().playlist;
    await game.settings.set(ID, "menu", menu);
    Hooks.callAll(`${ID}.menuSaved`, newMusic);
  }
}

/** Make an ordinary Foundry playlist from the track that comes with the module. */
function createStarterPlaylist() {
  return foundry.documents.Playlist.create({
    name: game.i18n.localize("SESSION_BOOKENDS.Starter.Playlist"),
    flags: { [ID]: { starter: true } },
    sounds: [{
      name: game.i18n.localize("SESSION_BOOKENDS.Starter.Track"),
      path: `modules/${ID}/assets/medieval-exploration.ogg`,
      repeat: true
    }]
  });
}

/** Turn the form's flat "entries.0.label" names into a list of entries. */
function readFields(formData) {
  const data = foundry.utils.expandObject(formData.object);
  data.entries = Object.values(data.entries ?? {}).map(({ label, target }) => ({ label, target: target ?? "" }));
  data.journals = Object.keys(data.journals ?? {}).filter((id) => data.journals[id]);
  data.image ||= null;
  return data;
}
