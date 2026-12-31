import { ID, FADES, WASHES } from "./constants.js";
import { FRAMING, getMenu } from "./menu-data.js";
import { choosableCharacters } from "./party.js";
import { findPartyActor, findRoster } from "./roster.js";
import { isPersonal } from "./personal-journal.js";
import { PortraitEditor } from "./portrait-editor.js";
import { applyLook } from "./startup.js";
import { describeMenu, explainTarget, targetGroups } from "./targets.js";

const STARTER = "starter";

/** Screens to preview the menu on, as width divided by height. */
const SCREENS = {
  own: { label: "SESSION_BOOKENDS.Editor.ScreenOwn" },
  ultrawide: { label: "SESSION_BOOKENDS.Editor.ScreenUltrawide", shape: 21 / 9 },
  laptop: { label: "SESSION_BOOKENDS.Editor.ScreenLaptop", shape: 16 / 10 },
  tablet: { label: "SESSION_BOOKENDS.Editor.ScreenTablet", shape: 4 / 3 }
};

/** The most room the preview takes, in pixels. */
const PREVIEW = { width: 570, height: 280 };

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
      moveEntry: MenuEditor.#onMoveEntry,
      resetFraming: MenuEditor.#onResetFraming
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
        { id: "characters", icon: "fa-solid fa-users" },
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

  #portraits = new PortraitEditor(this.#draft.portraits, () => this.#readFields());

  /** The screen in the preview. It is not saved. */
  #screen = "own";

  static get #openEditor() {
    return foundry.applications.instances.get(MenuEditor.DEFAULT_OPTIONS.id);
  }

  /** Open the editor, on one of its tabs if given. One that is already open comes forward with its unsaved changes. */
  static async open(tab) {
    const editor = this.#openEditor ?? new MenuEditor();
    if (!editor.rendered) {
      if (tab) editor.tabGroups.main = tab;
      return editor.render({ force: true });
    }
    if (editor.minimized) await editor.maximize();
    editor.bringToFront();
    if (tab) editor.changeTab(tab, "main");
  }

  /** Foundry's settings make a new editor each time, which would replace one with unsaved changes. */
  _canRender(options) {
    const editor = MenuEditor.#openEditor;
    if (editor && editor !== this) {
      MenuEditor.open();
      return false;
    }
    return super._canRender(options);
  }

  async _prepareContext(options) {
    const draft = this.#draft;
    return {
      ...await super._prepareContext(options),
      ...draft,
      worldTitle: game.world.title,
      fades: Object.entries(FADES).map(([value, label]) => ({ value, label, selected: value === draft.fade })),
      washes: Object.entries(WASHES).map(([value, label]) => ({ value, label, selected: value === draft.wash })),
      screens: Object.entries(SCREENS).map(([value, { label }]) => ({ value, label, selected: value === this.#screen })),
      playlists: game.playlists.contents.map(({ id, name }) => ({ id, name, selected: id === draft.playlist })),
      introGroups: game.playlists.filter(({ sounds }) => sounds.size).map(({ name, sounds }) => ({
        name,
        options: sounds.map((sound) => ({ value: sound.uuid, name: sound.name, selected: sound.uuid === draft.intro }))
      })),
      partySource: this.#partySource(),
      characterGroups: this.#characterGroups(),
      // The personal journals always open beside the menu, so they are not listed.
      journalGroups: groupByFolder(game.journal, game.journal.filter((journal) => !isPersonal(journal)), draft.journals),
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

  /** Where the party comes from now, so the GM knows where to take someone out of it. */
  #partySource() {
    const party = findPartyActor();
    if (!party) return game.i18n.localize("SESSION_BOOKENDS.Editor.PartyFromPlayers");
    return game.i18n.format("SESSION_BOOKENDS.Editor.PartyFromActor", { name: party.name });
  }

  /** The actors to tick. Until the GM has picked any, the party is ticked, as a start. */
  #characterGroups() {
    const { useParty, characters } = this.#draft;
    const chosen = useParty && !characters.length ? partyIds() : characters;
    return groupByFolder(game.actors, choosableCharacters(), chosen);
  }

  async _onFirstRender(context, options) {
    await super._onFirstRender(context, options);
    // Browsers silently refuse to save when the unfinished field is on a hidden tab, so bring that tab forward.
    this.element.addEventListener("invalid", (event) => {
      this.changeTab(event.target.closest(".tab").dataset.tab, "main");
    }, { capture: true });
    for (const type of ["input", "change"]) this.element.addEventListener(type, () => this.#drawPreview());
    this.element.addEventListener("change", () => this.#explainEntries());
    // The rest of the form decides who is on the Characters page, and in which colors.
    this.element.addEventListener("change", (event) => {
      if (!event.target.closest(".session-bookends-portraits")) this.#portraits.draw();
    });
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
    this.#explainEntries();
    this.#activateFraming();
    this.#portraits.activate(this.element);
    await Promise.all([this.#drawPreview(), this.#portraits.draw()]);
  }

  /** Say under each entry what it shows and where that comes from, for what is chosen in the form now. */
  #explainEntries() {
    const ticked = [...this.element.querySelectorAll('[name^="journals."]:checked')].map(({ name }) => name.slice("journals.".length));
    for (const row of this.element.querySelectorAll(`.${ID}-entry`)) {
      const { text, missing } = explainTarget(row.querySelector("select").value, ticked);
      const parts = [text];
      if (missing) {
        const warning = document.createElement("strong");
        warning.textContent = missing;
        parts.push(" ", warning);
      }
      row.querySelector(".hint").replaceChildren(...parts);
    }
  }

  changeTab(...args) {
    super.changeTab(...args);
    this.#portraits.fit();
  }

  /** Let the GM move and zoom the picture in the preview. */
  #activateFraming() {
    const preview = this.element.querySelector(".session-bookends-preview");
    const { pictureZoom } = this.element.elements;
    preview.addEventListener("pointerdown", (event) => {
      if (event.button !== 0) return;
      preview.setPointerCapture(event.pointerId);
    });
    preview.addEventListener("pointermove", (event) => {
      if (preview.hasPointerCapture(event.pointerId)) this.#movePicture(event.movementX, event.movementY);
    });
    preview.addEventListener("wheel", (event) => {
      event.preventDefault();
      pictureZoom.value = Number(pictureZoom.value) - Math.sign(event.deltaY) * 0.1;
      this.#showFraming();
    }, { passive: false });
    preview.addEventListener("keydown", (event) => {
      const step = { ArrowLeft: [-10, 0], ArrowRight: [10, 0], ArrowUp: [0, -10], ArrowDown: [0, 10] }[event.key];
      if (!step) return;
      event.preventDefault();
      event.stopPropagation();
      this.#movePicture(...step);
    });
    // A new picture has nothing to do with where the last one was.
    this.element.querySelector('[name="image"]').addEventListener("change", () => {
      MenuEditor.#onResetFraming.call(this);
      this.#drawPreview();
    });
    this.element.querySelector("#session-bookends-screen").addEventListener("change", (event) => {
      this.#screen = event.target.value;
    });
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

  /** Move the picture with the pointer, by a distance in the shrunken preview. It stops at its own edges. */
  #movePicture(right, down) {
    const img = this.element.querySelector(".session-bookends-preview .session-bookends-picture img");
    if (!img?.naturalWidth) return;
    const { pictureX, pictureY, pictureZoom } = this.element.elements;
    const { width, height } = img.parentElement.getBoundingClientRect();
    const size = Math.max(width / img.naturalWidth, height / img.naturalHeight) * pictureZoom.value;
    const move = (input, distance, spare) => {
      if (spare > 0.5) input.value = Math.clamp(input.value - (distance / spare) * 100, 0, 100).toFixed(2);
    };
    move(pictureX, right, img.naturalWidth * size - width);
    move(pictureY, down, img.naturalHeight * size - height);
    this.#showFraming();
  }

  #showFraming() {
    applyLook(this.element.querySelector(".session-bookends-preview .session-bookends-menu"), this.#readFields());
  }

  /** Draw the real menu, as it is in the form now, at the size of the chosen screen and shrunk to fit. */
  async #drawPreview() {
    const menu = this.#readFields();
    const html = await foundry.applications.handlebars.renderTemplate(`modules/${ID}/templates/main-menu.hbs`, {
      ...describeMenu(menu),
      leaveLabel: "SESSION_BOOKENDS.Menu.Enter"
    });
    const preview = this.element.querySelector(".session-bookends-preview");
    const screen = preview.querySelector(".session-bookends-menu");
    const height = window.innerHeight;
    const width = height * (SCREENS[this.#screen].shape ?? window.innerWidth / height);
    const scale = Math.min(PREVIEW.width / width, PREVIEW.height / height);
    Object.assign(preview.style, { width: `${width * scale}px`, height: `${height * scale}px` });
    Object.assign(screen.style, { width: `${width}px`, height: `${height}px`, transform: `scale(${scale})` });
    screen.innerHTML = html;
    applyLook(screen, menu);
    preview.classList.toggle("session-bookends-no-framing", !menu.image);
    this.element.querySelector(".session-bookends-framing").classList.toggle("session-bookends-no-picture", !menu.image);
  }

  #readFields() {
    return readFields(new foundry.applications.ux.FormDataExtended(this.element));
  }

  /** Keep what has been typed so far when the list of entries changes. */
  #readForm() {
    const { entries, ...rest } = this.#readFields();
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

  static #onResetFraming() {
    Object.entries(FRAMING).forEach(([name, value]) => (this.element.elements[name].value = value));
    this.#showFraming();
  }

  static async #onSave(event, form, formData) {
    const menu = readFields(formData);
    const exists = (id) => game.actors.has(id) || game.actors.invalidDocumentIds.has(id);
    menu.portraits = this.#draft.portraits.filter(({ actor }) => exists(actor));
    if (menu.playlist === STARTER) menu.playlist = (await createStarterPlaylist()).id;
    await this.#portraits.savePictures();
    const newMusic = menu.playlist !== getMenu().playlist;
    await game.settings.set(ID, "menu", menu);
    Hooks.callAll(`${ID}.menuSaved`, newMusic);
  }
}

let creatingStarter = null;

/** Make an ordinary Foundry playlist from the track that comes with the module, once, even if Save is pressed twice. */
async function createStarterPlaylist() {
  const existing = game.playlists.find((playlist) => playlist.flags[ID]?.starter);
  if (existing) return existing;
  creatingStarter ??= foundry.documents.Playlist.create({
    name: game.i18n.localize("SESSION_BOOKENDS.Starter.Playlist"),
    flags: { [ID]: { starter: true } },
    sounds: [{
      name: game.i18n.localize("SESSION_BOOKENDS.Starter.Track"),
      path: `modules/${ID}/assets/medieval-exploration.ogg`,
      repeat: true
    }]
  }).finally(() => (creatingStarter = null));
  return creatingStarter;
}

/** Documents to tick, under their folders' names. Those in no folder come first. */
function groupByFolder(collection, documents, chosen) {
  const byName = (a, b) => a.name.localeCompare(b.name, game.i18n.lang, { numeric: true });
  const groups = new Map([null, ...collection.folders.contents.sort(byName)].map((folder) => [folder, []]));
  for (const { id, name, folder } of documents.sort(byName)) {
    (groups.get(folder) ?? groups.get(null)).push({ id, name, chosen: chosen.includes(id) });
  }
  return [...groups].filter(([, options]) => options.length).map(([folder, options]) => ({ name: folder?.name, options }));
}

/** Turn the form's flat "entries.0.label" names into a list of entries. */
function readFields(formData) {
  const data = foundry.utils.expandObject(formData.object);
  data.entries = Object.values(data.entries ?? {}).map(({ label, target }) => ({ label, target: target ?? "" }));
  data.journals = Object.keys(data.journals ?? {}).filter((id) => data.journals[id]);
  data.characters = Object.keys(data.characters ?? {}).filter((id) => data.characters[id]);
  // The ticks are hidden while the party is used. If they only repeat the party, nobody was picked by hand,
  // and storing them would keep that party after it changes.
  if (data.useParty && isSameParty(data.characters)) data.characters = [];
  // The preview of the Characters page keeps its own list.
  delete data.portraitImage;
  data.image ||= null;
  return data;
}

/** The party's characters among those that can be ticked, whether or not the saved menu uses the party. */
function partyIds() {
  const { members } = findRoster({ useParty: true });
  return choosableCharacters().filter((actor) => members.includes(actor)).map(({ id }) => id);
}

function isSameParty(ids) {
  const party = partyIds();
  return ids.length === party.length && ids.every((id) => party.includes(id));
}
