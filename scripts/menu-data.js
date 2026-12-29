import { ID, BORDERS, FADES, WASHES } from "./constants.js";

const COLORS = { background: "#140e12", text: "#f7e8c3", accent: "#dc9a48" };

/** The colours of the first version, which menus saved back then still hold. */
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
      // The frame while a book is open, the colour that shows through its art, and the glow behind it.
      border: new f.StringField({ required: true, blank: false, choices: BORDERS, initial: "carved" }),
      borderColor: new f.ColorField({ required: true, nullable: false, initial: "#7a2420" }),
      shadow: new f.ColorField({ required: true, nullable: false, initial: "#560a0c" }),
      wash: new f.StringField({ required: true, blank: false, choices: WASHES, initial: "picture" }),
      // The spot in the picture that the wash is made from, in percent.
      washX: new f.NumberField({ required: true, nullable: false, min: 0, max: 100, initial: 16 }),
      washY: new f.NumberField({ required: true, nullable: false, min: 0, max: 100, initial: 56 }),
      playlist: new f.StringField(),
      // The ids of the campaign journals, which open as the book.
      journals: new f.ArrayField(new f.StringField({ required: true, blank: false })),
      // Who is on the Characters page: the party, or the actors with these ids.
      useParty: new f.BooleanField({ initial: true }),
      characters: new f.ArrayField(new f.StringField({ required: true, blank: false })),
      entries: new f.ArrayField(new f.SchemaField({
        label: new f.StringField(),
        target: new f.StringField()
      }), { initial: () => [{ label: "", target: "actors" }, { label: "", target: "journal" }] })
    };
  }

  /** Move menus that never changed the first colours on to the current ones. */
  static migrateData(source) {
    if (Object.entries(FIRST_COLORS).every(([key, color]) => source[key] === color)) Object.assign(source, COLORS);
    return super.migrateData(source);
  }
}

/** The saved menu as plain data. */
export function getMenu() {
  return game.settings.get(ID, "menu").toObject();
}
