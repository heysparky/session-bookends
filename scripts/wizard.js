import { ID } from "./constants.js";
import { AbilityScoresWindow, newScoreState } from "./ability-scores.js";
import { chooseOrigin, addOrigin, changeBackgroundScores } from "./origin-steps.js";
import { ScoreTraitsWindow, getTraitRows, writeTraits } from "./score-traits.js";
import { deliverCharacter } from "./new-character.js";

/**
 * The character creation wizard: ability scores, species, background, class, and
 * how the scores show. The character is plain data in memory until the last step,
 * so stopping leaves nothing behind.
 */

/** The wizard adds to the D&D system's character creation, so it needs that system. */
export const hasWizard = () => game.system.id === "dnd5e";

/** The wizard in progress, if any. Only one runs at a time. */
let current = null;

/** Redraw the scores window, after the GM changes the options. */
export function refreshWizard() {
  if (current?.app instanceof AbilityScoresWindow && current.app.rendered) current.app.render();
}

/** Called when the system draws an ability score step in its advancement window. */
export function onAbilityScoreFlow(flow, element) {
  if (current && flow.manager === current.app) changeBackgroundScores(flow, element, current.options);
}

/**
 * Start the wizard.
 * @param {object} [options]
 * @param {Actor} [options.actor]            A blank character to fill in. Without it, a new one is made.
 * @param {boolean} [options.preview]        Try it without rolling in chat or saving anything.
 * @param {WizardOptions} [options.options]  Options to preview before they are saved.
 */
export async function startWizard({ actor = null, preview = false, options = null } = {}) {
  if (current) return showCurrent();
  const defaultName = actor?.name ?? game.i18n.format("SESSION_BOOKENDS.OwnCharacter.NewName", { player: game.user.name });
  const wizard = current = {
    actor,
    preview,
    defaultName,
    name: "",
    scores: newScoreState(),
    traits: {},
    app: null,
    get options() {
      return options ?? game.settings.get(ID, "wizard");
    }
  };
  try {
    const source = await runSteps(wizard, startingData(wizard));
    if (source) await save(wizard, source);
  } catch (error) {
    console.error(`${ID} |`, error);
    ui.notifications.error("SESSION_BOOKENDS.Wizard.Failed", { localize: true });
  } finally {
    current = null;
  }
}

/** Someone started a second wizard, so show them the one in progress. */
async function showCurrent() {
  const { app } = current;
  if (!app?.rendered) return ui.notifications.info("SESSION_BOOKENDS.Wizard.StillOpening", { localize: true });
  if (app.minimized) await app.maximize();
  app.bringToFront();
}

/** The character before the first step, as plain data. */
function startingData({ actor, defaultName }) {
  return (actor ?? new Actor.implementation({
    _id: foundry.utils.randomID(),
    name: defaultName,
    type: "character",
    ownership: { [game.user.id]: CONST.DOCUMENT_OWNERSHIP_LEVELS.OWNER }
  })).toObject();
}

// Each step returns the character's new data, or null if the user closed its window.
const STEPS = [
  scoresStep,
  (wizard, source) => originStep(wizard, source, "race", "SESSION_BOOKENDS.Wizard.Choose.Species"),
  (wizard, source) => originStep(wizard, source, "background", "SESSION_BOOKENDS.Wizard.Choose.Background"),
  (wizard, source) => originStep(wizard, source, "class", "SESSION_BOOKENDS.Wizard.Choose.Class"),
  traitsStep
];

/** Go through the steps. Resolves to the finished character, or null if the user stopped. */
async function runSteps(wizard, start) {
  // What the character was before each step, so that a step can be done again.
  const before = [start];
  for (let step = 0; step < STEPS.length;) {
    let result;
    try {
      result = await STEPS[step](wizard, foundry.utils.deepClone(before[step]));
    } catch (error) {
      // The scores are ours to get right. After that, keep what is done and finish on the sheet.
      if (step === 0) throw error;
      console.error(`${ID} |`, error);
      ui.notifications.warn("SESSION_BOOKENDS.Wizard.FinishOnSheet", { localize: true, permanent: true });
      return before[step];
    }
    if (result) before[++step] = result;
    else {
      const answer = await askToStop(wizard, step);
      if (answer === "stop") return null;
      if (answer === "back") step--;
    }
  }
  return before[STEPS.length];
}

async function askToStop(wizard, step) {
  const buttons = [
    { action: "continue", label: "SESSION_BOOKENDS.Wizard.Stop.Continue", icon: "fa-solid fa-chevron-right", default: true },
    { action: "stop", label: "SESSION_BOOKENDS.Wizard.Stop.Stop", icon: "fa-solid fa-xmark" }
  ];
  if (step > 0) buttons.splice(1, 0, { action: "back", label: "SESSION_BOOKENDS.Wizard.Stop.Back", icon: "fa-solid fa-chevron-left" });
  // Foundry accepts only a div here.
  const content = document.createElement("div");
  content.textContent = game.i18n.localize("SESSION_BOOKENDS.Wizard.Stop.Question");
  return foundry.applications.api.DialogV2.wait({
    window: { title: "SESSION_BOOKENDS.Wizard.Title" },
    content,
    buttons,
    rejectClose: false,
    render: (event, dialog) => { wizard.app = dialog; }
  });
}

async function scoresStep(wizard, source) {
  const app = wizard.app = new AbilityScoresWindow(wizard);
  if (!await app.prompt()) return null;
  source.name = wizard.name || wizard.defaultName;
  for (const [key, score] of Object.entries(app.scores)) source.system.abilities[key].value = score;
  return source;
}

async function originStep(wizard, source, type, hint) {
  const onOpen = (app) => { wizard.app = app; };
  // Closing the advancement window goes back to the list, to choose something else.
  for (;;) {
    const uuid = await chooseOrigin(type, game.i18n.localize(hint), onOpen);
    if (!uuid) return null;
    const result = await addOrigin(source, uuid, onOpen);
    if (result) return result;
  }
}

async function traitsStep(wizard, source) {
  const rows = await getTraitRows(source, wizard.options);
  if (!rows.length) return source;
  wizard.app = new ScoreTraitsWindow(wizard, rows);
  if (!await wizard.app.prompt()) return null;
  writeTraits(source, rows, wizard.traits);
  return source;
}

async function save({ actor, preview }, source) {
  if (preview) return ui.notifications.info("SESSION_BOOKENDS.Wizard.PreviewDone", { localize: true });
  if (!actor) return deliverCharacter(source);
  // The same way the system's advancement window saves.
  const { name, system, items } = source;
  await actor.performBulkUpdate(
    { actor: { name, system }, create: items.filter((item) => !actor.items.has(item._id)) },
    { isAdvancement: true, updateOptions: { diff: false, recursive: false } }
  );
  await actor.sheet.render({ force: true });
}
