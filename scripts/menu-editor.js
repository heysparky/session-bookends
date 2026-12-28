import { ID, FADES } from "./constants.js";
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

  static PARTS = {
    body: { template: `modules/${ID}/templates/menu-editor.hbs`, scrollable: [""] },
    footer: { template: "templates/generic/form-footer.hbs" }
  };

  #draft = getMenu();

  async _prepareContext() {
    const draft = this.#draft;
    return {
      ...draft,
      worldTitle: game.world.title,
      fades: Object.entries(FADES).map(([value, label]) => ({ value, label, selected: value === draft.fade })),
      playlists: game.playlists.contents.map(({ id, name }) => ({ id, name, selected: id === draft.playlist })),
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
    await game.settings.set(ID, "menu", menu);
    Hooks.callAll(`${ID}.menuSaved`);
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
  data.image ||= null;
  return data;
}
