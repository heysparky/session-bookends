import { ID, CHARGEN } from "./scripts/constants.js";
import { answerClaims, reportRefusal } from "./scripts/claim.js";
import { MenuData } from "./scripts/menu-data.js";
import { MainMenu } from "./scripts/main-menu.js";
import { MenuEditor } from "./scripts/menu-editor.js";
import { addNewCharacters, markNewCharacter } from "./scripts/new-characters.js";
import { placeMenuButton } from "./scripts/menu-button.js";
import { addCover } from "./scripts/startup.js";
import { JournalView } from "./scripts/journal-view.js";
import { followSession, joinSession } from "./scripts/session.js";
import { syncPersonalJournals } from "./scripts/personal-journal.js";
import { reportUnowned } from "./scripts/unowned.js";
import { ensureSessionNotes } from "./scripts/session-notes.js";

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
  game.settings.register(ID, "addNewCharacters", {
    name: "SESSION_BOOKENDS.Setting.AddNewCharacters.Name",
    hint: "SESSION_BOOKENDS.Setting.AddNewCharacters.Hint",
    scope: "world",
    config: true,
    type: new foundry.data.fields.BooleanField({ initial: true })
  });
  game.settings.register(ID, "menu", {
    scope: "world",
    config: false,
    type: MenuData,
    onChange: () => {
      MainMenu.refresh();
      JournalView.refresh();
      // The GM may have changed who is in the party.
      syncPersonalJournals();
      ensureSessionNotes();
    }
  });
  // When the session starts. Its change tells every client to count down.
  game.settings.register(ID, "start", {
    scope: "world",
    config: false,
    type: new foundry.data.fields.SchemaField({
      startsAt: new foundry.data.fields.NumberField({ required: true, nullable: false, initial: 0 }),
      setAt: new foundry.data.fields.NumberField({ required: true, nullable: false, initial: 0 })
    }),
    onChange: followSession
  });
  game.keybindings.register(ID, "toggleMenu", {
    name: "SESSION_BOOKENDS.OpenMenu",
    editable: [{ key: "KeyM", modifiers: ["Shift"] }],
    onDown: () => {
      MainMenu.toggle();
      return true;
    }
  });
});

// Setup comes before Foundry draws its interface, so nobody sees that first.
Hooks.once("setup", () => {
  if (!game.settings.get(ID, "openOnLogin")) return;
  addCover();
  MainMenu.openEarly();
  Hooks.once("canvasConfig", () => MainMenu.openEarly());
  Hooks.once("ready", () => MainMenu.finishStartup());
});

// Foundry draws the list of players again now and then.
Hooks.on("renderPlayers", placeMenuButton);
Hooks.once("ready", placeMenuButton);

// Show the result as soon as the GM saves.
Hooks.on(`${ID}.menuSaved`, (newMusic) => MainMenu.open(newMusic ? { music: true } : {}));

// Entries follow permissions and names, so redraw when those change or something is added or deleted.
for (const type of ["JournalEntry", "Actor", "Scene"]) {
  Hooks.on(`update${type}`, (doc, changes) => {
    if (["ownership", "name", "img"].some((key) => key in changes)) MainMenu.refresh();
  });
  Hooks.on(`create${type}`, () => MainMenu.refresh());
  Hooks.on(`delete${type}`, () => MainMenu.refresh());
}
// The view shows journals live, so what the GM writes or shares appears as it is saved.
for (const type of ["JournalEntry", "JournalEntryPage"]) {
  for (const change of ["create", "update", "delete"]) {
    Hooks.on(`${change}${type}`, () => JournalView.refresh());
  }
}
for (const change of ["create", "update", "delete"]) {
  Hooks.on(`${change}JournalEntryPage`, () => MainMenu.refresh());
}
// An opinion page shows the character's portrait.
Hooks.on("updateActor", (actor, changes) => {
  if ("img" in changes) JournalView.refresh();
});
Hooks.on("deleteActor", () => JournalView.refresh());
// The party's page follows who is in the party.
Hooks.on("updateActor", (actor, changes) => {
  if (actor.type === "group" && changes.system?.members) MainMenu.refresh();
});
Hooks.on("updateUser", (user, changes) => {
  // Improved Chargen notes there when a player's new character is waiting for a GM.
  const chargenChanged = !!changes.flags?.[CHARGEN];
  // Anyone's character can be on the party's page.
  if ("character" in changes || "role" in changes || (user.isSelf && (chargenChanged || changes.flags?.[ID]))) MainMenu.refresh();
});
Hooks.on("deleteUser", () => MainMenu.refresh());

// The menu can be up long before Foundry has loaded, and so can the countdown on it.
for (const hook of ["setup", "canvasConfig", "canvasInit", "ready"]) Hooks.once(hook, joinSession);

// The menu's session notes are always there. Deleted ones start over.
Hooks.once("ready", ensureSessionNotes);
Hooks.on("deleteJournalEntry", ensureSessionNotes);

// Personal journals follow the characters, their players and the party.
Hooks.once("ready", syncPersonalJournals);
Hooks.on("createActor", syncPersonalJournals);
Hooks.on("deleteActor", syncPersonalJournals);
Hooks.on("updateActor", (actor, changes) => {
  if (actor.type === "group" || "ownership" in changes || "name" in changes) syncPersonalJournals();
});
Hooks.on("updateUser", (user, changes) => {
  if ("character" in changes || "role" in changes) syncPersonalJournals();
});
for (const change of ["create", "update"]) {
  Hooks.on(`${change}Setting`, (setting) => {
    if (setting.key !== `${game.system.id}.primaryParty`) return;
    syncPersonalJournals();
    MainMenu.refresh();
  });
}

// Characters that players create go on the Characters page.
Hooks.on("preCreateActor", markNewCharacter);
Hooks.on("createActor", addNewCharacters);
Hooks.once("ready", addNewCharacters);
Hooks.on("updateActor", (actor, changes) => {
  if (!changes.flags?.[ID]) return;
  syncPersonalJournals();
  MainMenu.refresh();
});

// Players ask for a character through their own user, which waits there for a GM.
Hooks.once("ready", answerClaims);
Hooks.once("ready", reportRefusal);
Hooks.on("updateUser", (user, changes) => {
  if (changes.flags?.[ID]) answerClaims();
  if (user.isSelf && changes.flags?.[ID]?.refused) reportRefusal();
});
Hooks.on("userConnected", answerClaims);

// The GM hears of a character that is assigned to a player who doesn't own it.
for (const hook of ["deleteActor", "deleteUser"]) Hooks.on(hook, reportUnowned);
Hooks.once("ready", reportUnowned);
Hooks.on("updateActor", (actor, changes) => {
  if ("ownership" in changes) reportUnowned();
});
Hooks.on("updateUser", (user, changes) => {
  if ("character" in changes || "role" in changes) reportUnowned();
});

// Each person has their own volume, also in Foundry's sidebar.
Hooks.on("globalPlaylistVolumeChanged", () => MainMenu.followVolume());
Hooks.on("updatePlaylist", () => MainMenu.refresh());
Hooks.on("deletePlaylist", () => MainMenu.refresh());
