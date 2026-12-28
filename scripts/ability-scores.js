import { ID, ABILITIES, METHODS } from "./constants.js";
import { WizardWindow } from "./wizard-window.js";

const STANDARD_ARRAY = [15, 14, 13, 12, 10, 8];
const POINTS = 27;
const COSTS = { 8: 0, 9: 1, 10: 2, 11: 3, 12: 4, 13: 5, 14: 7, 15: 9 };
const FORMULAS = { best3: "4d6kh3", order3: "3d6" };

/** Nothing is placed until the player chooses. */
const unplaced = () => ABILITIES.map(() => null);

const spent = (scores) => scores.reduce((total, score) => total + COSTS[score], 0);

/** Every method keeps its own scores, so trying another method loses nothing. */
export function newScoreState() {
  return {
    method: null,
    // Which value each ability has, as positions in the list of values, or null for none yet.
    array: { order: unplaced() },
    points: { scores: [8, 8, 8, 8, 8, 8] },
    best3: { order: unplaced(), rolls: null },
    order3: { rolls: null }
  };
}

/** The six scores for the chosen method, null where none is placed yet. Null altogether before rolling. */
function currentScores(state) {
  const { array, points, best3, order3 } = state;
  switch (state.method) {
    case "array": return array.order.map((index) => STANDARD_ARRAY[index] ?? null);
    case "points": return points.scores;
    case "best3": return best3.rolls && best3.order.map((index) => best3.rolls[index]?.total ?? null);
    case "order3": return order3.rolls?.map((roll) => roll.total) ?? null;
  }
}

/** The first step: a name, a method and six scores. */
export class AbilityScoresWindow extends WizardWindow {
  constructor(wizard, options) {
    super(options);
    this.#wizard = wizard;
  }

  static DEFAULT_OPTIONS = {
    id: `${ID}-ability-scores`,
    actions: {
      adjust: AbilityScoresWindow.#onAdjust,
      roll: AbilityScoresWindow.#onRoll,
      options: AbilityScoresWindow.#onOptions
    }
  };

  static PARTS = { manager: { template: `modules/${ID}/templates/ability-scores.hbs` } };

  #wizard;
  #rolling = false;

  get subtitle() {
    return game.i18n.localize("SESSION_BOOKENDS.Wizard.Scores.Subtitle");
  }

  /** The scores by ability, for the character. */
  get scores() {
    const scores = currentScores(this.#wizard.scores);
    return Object.fromEntries(ABILITIES.map((key, index) => [key, scores[index]]));
  }

  async _prepareContext() {
    const { name, defaultName, scores: state, options, preview } = this.#wizard;
    const methods = Object.keys(METHODS).filter((method) => options.methods[method]);
    if (!methods.includes(state.method)) state.method = methods[0];
    const { method } = state;
    const scores = currentScores(state);
    const left = POINTS - spent(state.points.scores);
    const signed = new Intl.NumberFormat(game.i18n.lang, { signDisplay: "always" });
    const values = method === "best3" ? state.best3.rolls?.map((roll) => roll.total) : STANDARD_ARRAY;
    const { rolls, order } = state[method];
    const toPlace = order && values?.filter((value, index) => !order.includes(index)).sort((a, b) => b - a);

    return {
      name,
      defaultName,
      preview,
      methods: methods.map((value) => ({ value, label: METHODS[value], selected: value === method })),
      hint: method === "points"
        ? game.i18n.format("SESSION_BOOKENDS.Wizard.Scores.PointsLeft", { left, total: POINTS })
        : game.i18n.localize(`SESSION_BOOKENDS.Wizard.Scores.${method === "order3" ? "InOrder" : "Place"}`),
      canRoll: method in FORMULAS,
      rolled: !!rolls,
      toPlace: toPlace?.length && game.i18n.format("SESSION_BOOKENDS.Wizard.Scores.ToPlace", { scores: toPlace.join(", ") }),
      canFinish: scores?.every((score) => score !== null),
      canAdjust: method === "points",
      abilities: scores && ABILITIES.map((key, index) => {
        const score = scores[index];
        return {
          key,
          score,
          label: CONFIG.DND5E.abilities[key].label,
          modifier: score === null ? "" : signed.format(Math.floor((score - 10) / 2)),
          values: order && values
            .map((value, i) => ({ index: i, value, selected: i === order[index] }))
            .sort((a, b) => b.value - a.value),
          dice: rolls?.[order ? order[index] : index]?.dice,
          canDecrease: score > 8,
          canIncrease: score < 15 && COSTS[score + 1] - COSTS[score] <= left
        };
      })
    };
  }

  /** The GM's shortcut to the options. A preview shows what players see, so it has none. */
  async _renderFrame(options) {
    const frame = await super._renderFrame(options);
    if (!game.user.isGM || this.#wizard.preview) return frame;
    const label = game.i18n.localize("SESSION_BOOKENDS.WizardOptions.Title");
    const button = document.createElement("button");
    button.type = "button";
    button.className = "header-control icon fa-solid fa-gear";
    button.dataset.action = "options";
    button.dataset.tooltip = label;
    button.setAttribute("aria-label", label);
    frame.querySelector('.window-header [data-action="close"]').before(button);
    return frame;
  }

  _onChangeForm(formConfig, event) {
    super._onChangeForm(formConfig, event);
    const { name, value, dataset } = event.target;
    const state = this.#wizard.scores;
    if (name === "name") this.#wizard.name = value.trim();
    else if (name === "method") {
      state.method = value;
      this.render();
    } else if (dataset.ability) {
      // A number is used once, so take it from whichever ability had it.
      const chosen = value === "" ? null : Number(value);
      const placed = state[state.method];
      placed.order = placed.order.map((index) => (index === chosen ? null : index));
      placed.order[ABILITIES.indexOf(dataset.ability)] = chosen;
      this.render();
    }
  }

  static #onAdjust(event, button) {
    const { scores } = this.#wizard.scores.points;
    const index = ABILITIES.indexOf(button.dataset.ability);
    const changed = scores.with(index, scores[index] + Number(button.dataset.by));
    if (!(changed[index] in COSTS) || spent(changed) > POINTS) return;
    this.#wizard.scores.points.scores = changed;
    this.render();
  }

  static async #onRoll() {
    if (this.#rolling) return;
    this.#rolling = true;
    try {
      const { scores: state, preview } = this.#wizard;
      const { method } = state;
      const inOrder = method === "order3";
      const rolls = await Promise.all(ABILITIES.map((key) => (
        new Roll(FORMULAS[method], {}, inOrder ? { flavor: CONFIG.DND5E.abilities[key].label } : {}).evaluate()
      )));
      if (!preview) await this.#showInChat(method, rolls);
      state[method] = {
        ...(inOrder ? {} : { order: unplaced() }),
        rolls: rolls.map((roll) => ({
          total: roll.total,
          dice: roll.dice[0].results
            .map(({ result, active }) => ({ icon: DICE_ICONS[result], dropped: !active }))
            .sort((a, b) => a.dropped - b.dropped)
        }))
      };
    } finally {
      this.#rolling = false;
    }
    await this.render();
  }

  /** Everyone sees every roll, so rolling again is no secret. */
  #showInChat(method, rolls) {
    return foundry.documents.ChatMessage.implementation.create({
      speaker: { alias: this.#wizard.name || this.#wizard.defaultName },
      flavor: game.i18n.format("SESSION_BOOKENDS.Wizard.Scores.ChatFlavor", { method: game.i18n.localize(METHODS[method]) }),
      rolls,
      sound: CONFIG.sounds.dice
    });
  }

  static async #onOptions() {
    // Loaded here because the options window can start a preview of this one.
    const { WizardOptionsWindow } = await import("./wizard-options.js");
    await new WizardOptionsWindow().render({ force: true });
  }
}

const DICE_ICONS = {
  1: "fa-dice-one", 2: "fa-dice-two", 3: "fa-dice-three", 4: "fa-dice-four", 5: "fa-dice-five", 6: "fa-dice-six"
};
