import { ID, FADES, WASHES } from "./constants.js";

const COLORS = { background: "#140e12", text: "#f7e8c3", accent: "#dc9a48" };

/** The colors of the first version, which menus saved back then still hold. */
const FIRST_COLORS = { background: "#17110f", text: "#f0e4d0", accent: "#c98f5a" };

/** Where a new picture starts, before the GM moves it. */
export const FRAMING = { pictureX: 25, pictureY: 50, pictureZoom: 1 };

/** Everything the GM can change about the menu, saved as one world setting. */
export class MenuData extends foundry.abstract.DataModel {
  static defineSchema() {
    const f = foundry.data.fields;
    return {
      title: new f.StringField(),
      subtitle: new f.StringField(),
      image: new f.FilePathField({ categories: ["IMAGE"], initial: `modules/${ID}/assets/two-men-contemplating-the-moon.webp` }),
      // How the picture sits in its place: the spot that shows, in percent, and how far it is zoomed in.
      pictureX: new f.NumberField({ required: true, nullable: false, min: 0, max: 100, initial: FRAMING.pictureX }),
      pictureY: new f.NumberField({ required: true, nullable: false, min: 0, max: 100, initial: FRAMING.pictureY }),
      pictureZoom: new f.NumberField({ required: true, nullable: false, min: 1, max: 4, initial: FRAMING.pictureZoom }),
      fade: new f.StringField({ required: true, blank: false, choices: FADES, initial: "mist" }),
      background: new f.ColorField({ required: true, nullable: false, initial: COLORS.background }),
      text: new f.ColorField({ required: true, nullable: false, initial: COLORS.text }),
      accent: new f.ColorField({ required: true, nullable: false, initial: COLORS.accent }),
      wash: new f.StringField({ required: true, blank: false, choices: WASHES, initial: "picture" }),
      // The spot in the picture that the wash is made from, in percent.
      washX: new f.NumberField({ required: true, nullable: false, min: 0, max: 100, initial: 16 }),
      washY: new f.NumberField({ required: true, nullable: false, min: 0, max: 100, initial: 56 }),
      playlist: new f.StringField(),
      // The UUID of the track that plays when the GM begins the session.
      intro: new f.StringField(),
      // How many minutes everyone sees counting down before the session starts. 0 is no countdown.
      countdown: new f.NumberField({ required: true, nullable: false, min: 0, max: 60, initial: 2 }),
      // Who is on the Characters page: the party, or the actors with these ids.
      useParty: new f.BooleanField({ initial: true }),
      characters: new f.ArrayField(new f.StringField({ required: true, blank: false })),
      // How the GM placed the characters' portraits on the Characters page. `image` is the portrait it was done for,
      // so it no longer counts once the character gets another one.
      // `x` and `y` are where it sits in its strip, in percent. At zoom 1 it is as high as the strip.
      // `ratio` is its width divided by its height, or 0 if it was never moved or zoomed.
      portraits: new f.ArrayField(new f.SchemaField({
        actor: new f.StringField({ required: true, blank: false }),
        image: new f.FilePathField({ categories: ["IMAGE"] }),
        x: new f.NumberField({ required: true, nullable: false, min: 0, max: 100, initial: 50 }),
        y: new f.NumberField({ required: true, nullable: false, min: 0, max: 100, initial: 100 }),
        zoom: new f.NumberField({ required: true, nullable: false, min: 0.3, max: 4, initial: 1 }),
        ratio: new f.NumberField({ required: true, nullable: false, min: 0, initial: 0 }),
        flip: new f.BooleanField()
      })),
      entries: new f.ArrayField(new f.SchemaField({
        label: new f.StringField(),
        target: new f.StringField()
      }), { initial: () => ["actors", "journal"].map((target) => ({ label: "", target })) })
    };
  }

  /** Bring menus saved by an older version up to date. */
  static migrateData(source) {
    if (Object.entries(FIRST_COLORS).every(([key, color]) => source[key] === color)) Object.assign(source, COLORS);
    // "My character" and "My journal" were entries before the Characters page took over both.
    const isGone = ({ target }) => ["character", "ownJournal"].includes(target);
    if (Array.isArray(source.entries)) source.entries = source.entries.filter((entry) => !isGone(entry));
    return super.migrateData(source);
  }
}

/** The saved menu as plain data. */
export function getMenu() {
  return game.settings.get(ID, "menu").toObject();
}
