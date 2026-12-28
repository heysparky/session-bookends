import { ID, ABILITIES, METHODS } from "./constants.js";
import { findBookTables } from "./score-traits.js";
import { startWizard } from "./wizard.js";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const TRAITS = {
  book: "SESSION_BOOKENDS.WizardOptions.Traits.Book",
  own: "SESSION_BOOKENDS.WizardOptions.Traits.Own",
  hidden: "SESSION_BOOKENDS.WizardOptions.Traits.Hidden"
};

/** What the GM allows in the character creation wizard, saved as one world setting. */
export class WizardOptions extends foundry.abstract.DataModel {
  static defineSchema() {
    const f = foundry.data.fields;
    const forEach = (keys, field) => new f.SchemaField(Object.fromEntries(keys.map((key) => [key, field()])));
    return {
      methods: forEach(Object.keys(METHODS), () => new f.BooleanField({ initial: true })),
      customize: new f.BooleanField(),
      traits: new f.StringField({ required: true, blank: false, choices: TRAITS, initial: "book" }),
      words: forEach(ABILITIES, () => new f.SchemaField({ high: new f.StringField(), low: new f.StringField() }))
    };
  }
}

/** The GM's window for those options. */
export class WizardOptionsWindow extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: `${ID}-wizard-options`,
    classes: ["dnd5e2", "advancement", "manager", `${ID}-wizard`, `${ID}-wizard-options`],
    tag: "form",
    position: { width: 620 },
    window: { title: "SESSION_BOOKENDS.WizardOptions.Title", icon: "fa-solid fa-user-gear" },
    form: { handler: WizardOptionsWindow.#onSave },
    actions: { preview: WizardOptionsWindow.#onPreview }
  };

  static PARTS = { manager: { template: `modules/${ID}/templates/wizard-options.hbs` } };

  async _prepareContext() {
    const saved = game.settings.get(ID, "wizard");
    return {
      methods: Object.entries(METHODS).map(([key, label]) => ({
        name: `methods.${key}`, label, hint: METHOD_HINTS[key], checked: saved.methods[key]
      })),
      customize: saved.customize,
      traits: Object.entries(TRAITS).map(([value, label]) => ({ value, label, checked: value === saved.traits })),
      book: await bookStatus(),
      words: ABILITIES.map((key) => ({ key, label: CONFIG.DND5E.abilities[key].label, ...saved.words[key] }))
    };
  }

  /** The options as they are in the window now, or null after telling the GM what is missing. */
  #read() {
    const { object } = new foundry.applications.ux.FormDataExtended(this.element);
    const options = foundry.utils.expandObject(object);
    if (Object.values(options.methods).some(Boolean)) return options;
    ui.notifications.warn("SESSION_BOOKENDS.WizardOptions.NoMethod", { localize: true });
    return null;
  }

  static async #onSave() {
    const options = this.#read();
    if (!options) return;
    await game.settings.set(ID, "wizard", options);
    await this.close();
  }

  static #onPreview() {
    const options = this.#read();
    if (options) startWizard({ preview: true, options: new WizardOptions(options) });
  }
}

const METHOD_HINTS = {
  best3: "SESSION_BOOKENDS.WizardOptions.Best3Hint",
  order3: "SESSION_BOOKENDS.WizardOptions.Order3Hint"
};

/** Tell the GM whether players will get words from a book. */
async function bookStatus() {
  const book = await findBookTables();
  if (!book) return { warning: true, text: game.i18n.localize("SESSION_BOOKENDS.WizardOptions.Traits.NotFound") };
  const player = game.users.find((user) => user.role === CONST.USER_ROLES.PLAYER);
  const hidden = player && !book.pack.testUserPermission(player, "OBSERVER");
  const key = hidden ? "SESSION_BOOKENDS.WizardOptions.Traits.NoAccess" : "SESSION_BOOKENDS.WizardOptions.Traits.Found";
  return { warning: hidden, text: game.i18n.format(key, { name: book.pack.title }) };
}
