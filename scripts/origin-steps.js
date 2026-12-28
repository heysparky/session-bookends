import { ID, ABILITIES } from "./constants.js";

/**
 * Species, background and class. These steps are the D&D system's own windows:
 * its Compendium Browser to choose, then its advancement window for the choices
 * that come with it. We only catch the result, because the character is not
 * saved until the whole wizard is finished.
 */

/** Where the system notes which of the character's items is which. */
const DETAILS = { race: "race", background: "background", class: "originalClass" };

/** Let the user pick one species, background or class. Null if they close the list. */
export function chooseOrigin(type, hint, onOpen) {
  const filters = { locked: { types: new Set([type]) } };
  if (type === "class") filters.initial = { additional: { properties: { sidekick: -1 } } };
  return new Promise((resolve, reject) => {
    const browser = new dnd5e.applications.CompendiumBrowser({ filters, hint, selection: { min: 1, max: 1 } });
    onOpen(browser);
    browser.addEventListener("close", () => resolve(browser.selected?.first() ?? null), { once: true });
    browser.render({ force: true }).catch(reject);
  });
}

/**
 * Add the chosen item to a character that exists only in memory.
 * @returns {Promise<object|null>}  The character's new data, or null if the user stopped.
 */
export async function addOrigin(source, uuid, onOpen) {
  const actor = new Actor.implementation(source);
  const item = game.items.fromCompendium(await fromUuid(uuid), { keepId: true });
  const manager = game.settings.get("dnd5e", "disableAdvancements")
    ? null
    : dnd5e.applications.advancement.AdvancementManager.forNewItem(actor, item);
  const result = manager?.steps.length
    ? await runAdvancement(manager, onOpen)
    : { ...source, items: [...source.items, { ...item, _id: foundry.utils.randomID() }] };
  if (!result) return null;

  // The system fills these in when it saves an item to a character, which has not happened yet.
  const added = result.items.findLast((data) => data.type === item.type);
  result.system.details[DETAILS[item.type]] = added._id;
  const casting = new Item.implementation(added).system.spellcasting?.ability;
  if (item.type === "class" && casting) result.system.attributes.spellcasting ||= casting;
  return result;
}

/** Run the system's advancement window, and take its result instead of letting it save. */
function runAdvancement(manager, onOpen) {
  return new Promise((resolve, reject) => {
    let result = null;
    const stopListening = () => Hooks.off("dnd5e.preAdvancementManagerComplete", hook);
    const finish = () => {
      stopListening();
      resolve(result);
    };
    const hook = Hooks.on("dnd5e.preAdvancementManagerComplete", (completed, updates, toCreate, toUpdate) => {
      if (completed !== manager) return;
      result = { ...updates, items: [...toUpdate, ...toCreate] };
      // With nothing to choose, the window never opens and so never closes.
      if (!manager.rendered) finish();
      return false;
    });
    manager.addEventListener("close", finish, { once: true });
    onOpen(manager);
    manager.render({ force: true }).catch((error) => {
      stopListening();
      reject(error);
    });
  });
}

const originalLocks = new WeakMap();

/**
 * Gray out the abilities a background can't raise and, if the GM allows it, add
 * the Customize switch that opens all six. It changes only this character's copy
 * of the background.
 */
export function changeBackgroundScores(flow, element, { customize }) {
  const { advancement } = flow;
  if (advancement.item.type !== "background" || !advancement.configuration.points) return;
  element.classList.add(`${ID}-background`);
  if (!customize) return;

  if (!originalLocks.has(flow)) originalLocks.set(flow, [...advancement.configuration.locked]);
  const original = originalLocks.get(flow);
  const list = element.querySelector(".ability-scores");
  if (!list || !original.some((key) => ABILITIES.includes(key))) return;

  const text = (tag, key) => {
    const node = document.createElement(tag);
    node.textContent = game.i18n.localize(key);
    return node;
  };
  const toggle = document.createElement("slide-toggle");
  toggle.checked = !advancement.configuration.locked.size;
  toggle.setAttribute("aria-label", game.i18n.localize("SESSION_BOOKENDS.Wizard.Customize.Label"));
  toggle.addEventListener("change", async (event) => {
    // The window saves its form on every change, and this switch is not part of that form.
    event.stopPropagation();
    // Hand back the points already placed, because they may not be allowed any more.
    await advancement.reverse(flow.level);
    advancement.updateSource({ "configuration.locked": toggle.checked ? [] : original });
    await advancement.apply(flow.level, {}, { initial: true });
    await flow.render();
  });
  const label = document.createElement("div");
  label.append(
    text("strong", "SESSION_BOOKENDS.Wizard.Customize.Label"),
    text("span", "SESSION_BOOKENDS.Wizard.Customize.Hint")
  );
  const row = document.createElement("div");
  row.className = `${ID}-customize`;
  row.append(label, toggle);
  list.before(row);
}
