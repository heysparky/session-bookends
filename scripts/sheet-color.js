import { ID } from "./constants.js";

const CLASS = `${ID}-sheet-color`;
/** The D&D red, brightened, which a player's own colour starts from. */
const RED = "#c8202a";

export function registerSheetColor() {
  if (game.system.id !== "dnd5e") return;
  game.settings.register(ID, "sheetColor", {
    name: "SESSION_BOOKENDS.Setting.SheetColor.Name",
    hint: "SESSION_BOOKENDS.Setting.SheetColor.Hint",
    scope: "user",
    config: true,
    type: new foundry.data.fields.StringField({
      required: true,
      blank: false,
      initial: "system",
      choices: {
        system: "SESSION_BOOKENDS.Setting.SheetColor.System",
        player: "SESSION_BOOKENDS.Setting.SheetColor.Player",
        custom: "SESSION_BOOKENDS.Setting.SheetColor.Custom"
      }
    }),
    onChange: recolorSheets
  });
  game.settings.register(ID, "sheetCustomColor", {
    name: "SESSION_BOOKENDS.Setting.SheetCustomColor.Name",
    hint: "SESSION_BOOKENDS.Setting.SheetCustomColor.Hint",
    scope: "user",
    config: true,
    type: new foundry.data.fields.ColorField({ required: true, nullable: false, initial: RED }),
    onChange: recolorSheets
  });

  Hooks.on("renderActorSheetV2", colorSheet);
  Hooks.on("updateUser", (user, changes) => {
    if ("color" in changes || "character" in changes) recolorSheets();
  });
}

function recolorSheets() {
  for (const app of foundry.applications.instances.values()) {
    if (app instanceof foundry.applications.sheets.ActorSheetV2) colorSheet(app);
  }
}

/** Colour one open character sheet, or give it its red back. The rest is in styles/main.css. */
function colorSheet(sheet) {
  const element = sheet.element;
  if (sheet.document.type !== "character" || !element?.classList.contains("dnd5e2")) return;
  const color = chosenColor(sheet.document);
  element.classList.toggle(CLASS, !!color);
  if (!color) return;
  const [r, g, b] = color.rgb;
  element.style.setProperty(`--${CLASS}`, color.css);
  // How light the colour is, by the same measure as the luminosity blend in the styles.
  element.style.setProperty(`--${CLASS}-light`, (0.3 * r + 0.59 * g + 0.11 * b).toFixed(3));
}

/** The colour this user wants on a character's sheet, or null for the system's red. */
function chosenColor(actor) {
  const { Color } = foundry.utils;
  const choice = game.settings.get(ID, "sheetColor");
  if (choice === "player") return Color.from(playerOf(actor).color);
  if (choice === "custom") return Color.from(game.settings.get(ID, "sheetCustomColor"));
  return null;
}

/** Whose character this is, or the user looking at it if it is nobody's in particular. */
function playerOf(actor) {
  const players = game.users.filter((user) => !user.isGM);
  const assigned = players.find((user) => user.character?.id === actor.id);
  if (assigned) return assigned;
  const owners = players.filter((user) => actor.testUserPermission(user, "OWNER"));
  return owners.length === 1 ? owners[0] : game.user;
}
