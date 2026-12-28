import { ID, ABILITIES } from "./constants.js";
import { WizardWindow } from "./wizard-window.js";

/**
 * "How your scores show": a word for each score, such as what a high Strength
 * looks like. The words come from roll tables in a book the GM owns, or from
 * lists the GM typed. None come with the module, because they are not ours to share.
 */

const abilityLabel = (key) => CONFIG.DND5E.abilities[key].label;

/**
 * Find a book with one roll table for each ability, all in the same folder.
 * @returns {Promise<{pack: CompendiumCollection, ids: Record<string, string>}|null>}
 */
export async function findBookTables() {
  for (const pack of game.packs) {
    if (pack.documentName !== "RollTable" || !pack.visible) continue;
    const folders = {};
    for (const { _id, name, folder } of await pack.getIndex()) {
      const key = ABILITIES.find((ability) => abilityLabel(ability) === name.trim());
      if (key) (folders[folder ?? ""] ??= {})[key] ??= _id;
    }
    const ids = Object.values(folders).find((found) => ABILITIES.every((key) => found[key]));
    if (ids) return { pack, ids };
  }
  return null;
}

/** The words in one table. Those not marked high or low are offered for any score. */
function tableWords(table) {
  const words = { high: [], low: [], either: [] };
  for (const { name, description } of table.results) {
    const html = [name, description].filter(Boolean).join(": ").replace(/<\/(p|div|li|td|th|tr)>|<br\s*\/?>/gi, "\n");
    const text = new DOMParser().parseFromString(html, "text/html").body.textContent.trim();
    const marked = [...text.matchAll(/\b(high|low)\b[^:.\n]*:\s*([^:.;\n]+)/gi)];
    for (const [, side, word] of marked) words[side.toLowerCase()].push(word.trim());
    if (!marked.length && text) words.either.push(text);
  }
  return words;
}

/** Every ability's words, following the GM's options. */
async function getWords({ traits, words }) {
  if (traits === "own") {
    const list = (text) => text.split(",").map((word) => word.trim()).filter(Boolean);
    return Object.fromEntries(ABILITIES.map((key) => [key, { high: list(words[key].high), low: list(words[key].low), either: [] }]));
  }
  const book = traits === "book" ? await findBookTables() : null;
  if (!book) return {};
  const tables = await Promise.all(ABILITIES.map((key) => book.pack.getDocument(book.ids[key])));
  return Object.fromEntries(ABILITIES.map((key, index) => [key, tableWords(tables[index])]));
}

/** The abilities that have words for this character's scores. Empty means there is no step to show. */
export async function getTraitRows(source, options) {
  const words = await getWords(options);
  return ABILITIES.flatMap((key) => {
    const { high = [], low = [], either = [] } = words[key] ?? {};
    const score = source.system.abilities[key].value;
    const groups = [
      { label: "SESSION_BOOKENDS.Wizard.Traits.High", words: score >= 10 ? high : [] },
      { label: "SESSION_BOOKENDS.Wizard.Traits.Low", words: score <= 11 ? low : [] },
      { label: "SESSION_BOOKENDS.Wizard.Traits.Any", words: either }
    ].filter((group) => group.words.length);
    return groups.length ? [{ key, label: abilityLabel(key), score, groups }] : [];
  });
}

/** Add the chosen words to the character's Personality Traits. */
export function writeTraits(source, rows, chosen) {
  const lines = rows.filter(({ key }) => chosen[key]).map(({ key, label }) => (
    game.i18n.format("SESSION_BOOKENDS.Wizard.Traits.Line", { ability: label, word: chosen[key] })
  ));
  const { details } = source.system;
  details.trait = [details.trait, ...lines].filter(Boolean).join("\n");
}

/** The last step: roll or choose a word for each score, or leave it out. */
export class ScoreTraitsWindow extends WizardWindow {
  constructor(wizard, rows, options) {
    super(options);
    this.#wizard = wizard;
    this.#rows = rows;
    // After going back, a score may have changed and its old word may no longer fit.
    for (const row of rows) {
      if (!allWords(row).includes(wizard.traits[row.key])) delete wizard.traits[row.key];
    }
  }

  static DEFAULT_OPTIONS = {
    id: `${ID}-score-traits`,
    position: { width: 520 },
    actions: { rollWord: ScoreTraitsWindow.#onRollWord }
  };

  static PARTS = { manager: { template: `modules/${ID}/templates/score-traits.hbs` } };

  #wizard;
  #rows;

  get subtitle() {
    return game.i18n.localize("SESSION_BOOKENDS.Wizard.Traits.Subtitle");
  }

  async _prepareContext() {
    const { traits, preview } = this.#wizard;
    return {
      preview,
      rows: this.#rows.map((row) => ({
        ...row,
        groups: row.groups.map(({ label, words }) => ({
          label,
          words: words.map((word) => ({ word, selected: word === traits[row.key] }))
        }))
      }))
    };
  }

  _onChangeForm(formConfig, event) {
    super._onChangeForm(formConfig, event);
    const { dataset, value } = event.target;
    if (dataset.ability) this.#wizard.traits[dataset.ability] = value;
  }

  static async #onRollWord(event, button) {
    const { ability } = button.dataset;
    const words = allWords(this.#rows.find((row) => row.key === ability));
    const roll = await new Roll(`1d${words.length}`).evaluate();
    this.#wizard.traits[ability] = words[roll.total - 1];
    await this.render();
  }
}

const allWords = (row) => row.groups.flatMap((group) => group.words);
