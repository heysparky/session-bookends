import { ID, FADES } from "./constants.js";

/** Everything the GM can change about the menu, saved as one world setting. */
export class MenuData extends foundry.abstract.DataModel {
  static defineSchema() {
    const f = foundry.data.fields;
    return {
      title: new f.StringField(),
      subtitle: new f.StringField(),
      image: new f.FilePathField({ categories: ["IMAGE"], initial: `modules/${ID}/assets/two-men-contemplating-the-moon.webp` }),
      fade: new f.StringField({ required: true, blank: false, choices: FADES, initial: "mist" }),
      background: new f.ColorField({ required: true, nullable: false, initial: "#17110f" }),
      text: new f.ColorField({ required: true, nullable: false, initial: "#f0e4d0" }),
      accent: new f.ColorField({ required: true, nullable: false, initial: "#c98f5a" }),
      playlist: new f.StringField(),
      entries: new f.ArrayField(new f.SchemaField({
        label: new f.StringField(),
        target: new f.StringField()
      }), { initial: () => [{ label: "", target: "actors" }, { label: "", target: "journal" }] })
    };
  }
}

/** The saved menu as plain data. */
export function getMenu() {
  return game.settings.get(ID, "menu").toObject();
}
