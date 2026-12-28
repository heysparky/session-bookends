import { ID } from "./scripts/constants.js";
import { MenuData } from "./scripts/menu-data.js";
import { MainMenu } from "./scripts/main-menu.js";
import { MenuEditor } from "./scripts/menu-editor.js";
import { hasWizard, onAbilityScoreFlow, refreshWizard } from "./scripts/wizard.js";
import { addActorsTabButton, addSheetButton } from "./scripts/wizard-buttons.js";
import { WizardOptions, WizardOptionsWindow } from "./scripts/wizard-options.js";
import { createWaiting, isWaiting } from "./scripts/new-character.js";

Hooks.once("init", () => {
  game.settings.registerMenu(ID, "editor", {
    name: "SESSION_BOOKENDS.Setting.Editor.Name",
    label: "SESSION_BOOKENDS.Setting.Editor.Label",
    hint: "SESSION_BOOKENDS.Setting.Editor.Hint",
    icon: "fa-solid fa-book-open",
    type: MenuEditor,
    restricted: true
  });
  game.settings.register(ID, "openOnLogin", {
    name: "SESSION_BOOKENDS.Setting.OpenOnLogin.Name",
    hint: "SESSION_BOOKENDS.Setting.OpenOnLogin.Hint",
    scope: "world",
    config: true,
    type: new foundry.data.fields.BooleanField({ initial: true })
  });
  game.settings.register(ID, "menu", {
    scope: "world",
    config: false,
    type: MenuData,
    onChange: () => MainMenu.refresh()
  });
  if (hasWizard()) {
    game.settings.registerMenu(ID, "wizardOptions", {
      name: "SESSION_BOOKENDS.Setting.Wizard.Name",
      label: "SESSION_BOOKENDS.Setting.Wizard.Label",
      hint: "SESSION_BOOKENDS.Setting.Wizard.Hint",
      icon: "fa-solid fa-user-gear",
      type: WizardOptionsWindow,
      restricted: true
    });
    game.settings.register(ID, "wizard", {
      scope: "world",
      config: false,
      type: WizardOptions,
      onChange: () => refreshWizard()
    });
  }
  game.keybindings.register(ID, "toggleMenu", {
    name: "SESSION_BOOKENDS.OpenMenu",
    editable: [{ key: "KeyM", modifiers: ["Shift"] }],
    onDown: () => {
      MainMenu.toggle();
      return true;
    }
  });
});

Hooks.once("ready", () => {
  if (game.settings.get(ID, "openOnLogin")) MainMenu.open();
  // Players may have finished characters while no GM was here.
  if (hasWizard()) game.users.forEach(createWaiting);
});

Hooks.on("getSceneControlButtons", (controls) => {
  const tools = controls.tokens?.tools;
  if (!tools) return;
  tools[ID] = {
    name: ID,
    title: "SESSION_BOOKENDS.OpenMenu",
    icon: "fa-solid fa-book-open",
    order: Object.keys(tools).length,
    button: true,
    visible: true,
    onChange: () => MainMenu.open()
  };
});

// Show the result as soon as the GM saves.
Hooks.on(`${ID}.menuSaved`, (newMusic) => MainMenu.open(newMusic ? { music: true } : {}));

// Entries follow permissions and names, so redraw when those change or something is added or deleted.
for (const type of ["JournalEntry", "Actor", "Scene"]) {
  Hooks.on(`update${type}`, (doc, changes) => {
    if ("ownership" in changes || "name" in changes) MainMenu.refresh();
  });
  Hooks.on(`create${type}`, () => MainMenu.refresh());
  Hooks.on(`delete${type}`, () => MainMenu.refresh());
}
Hooks.on("updateUser", (user, changes) => {
  const wizardChanged = hasWizard() && !!changes.flags?.[ID];
  if (wizardChanged) createWaiting(user);
  if (!user.isSelf || !("character" in changes || "role" in changes || wizardChanged)) return;
  MainMenu.refresh();
  if (!hasWizard()) return;
  ui.actors.render();
  // The GM's client has just created the character this player was waiting for.
  if (changes.character && isWaiting()) user.character?.sheet.render({ force: true });
});
Hooks.on("updatePlaylist", () => MainMenu.refresh());
Hooks.on("deletePlaylist", () => MainMenu.refresh());

// The character creation wizard's buttons, and its change to the system's background step.
Hooks.on("renderActorDirectory", (directory, element) => addActorsTabButton(element));
Hooks.on("renderCharacterActorSheet", addSheetButton);
Hooks.on("renderAbilityScoreImprovementFlow", onAbilityScoreFlow);
