import { ID } from "./constants.js";
import { getMenu } from "./menu-data.js";

/**
 * The Session Notes: one ordinary Foundry journal that everyone can read, with a page for each session.
 * The module makes it for the menu's entry. Its `sessionNotes` flag holds its own id, so a copy is an ordinary journal.
 */

export const isSessionNotes = (journal) => journal.getFlag(ID, "sessionNotes") === journal.id;

export const findSessionNotes = () => game.journal.find(isSessionNotes) ?? null;

/** What every session's page has room for. */
const HEADINGS = ["Summary", "People", "NextTime"];

/** An empty page for one session. */
function sessionPage(number) {
  return {
    name: game.i18n.format("SESSION_BOOKENDS.SessionNotes.Page", { number }),
    type: "text",
    text: { content: HEADINGS.map((key) => `<h2>${game.i18n.localize(`SESSION_BOOKENDS.SessionNotes.${key}`)}</h2><p></p>`).join("") }
  };
}

let creating = null;

/** Make the Session Notes if the menu has an entry for them and they are not there. Only the active GM's client does this. */
export function ensureSessionNotes() {
  if (!game.users.activeGM?.isSelf || creating || findSessionNotes()) return;
  if (!getMenu().entries.some(({ target }) => target === "journal")) return;
  const id = foundry.utils.randomID();
  creating = JournalEntry.implementation.create({
    _id: id,
    name: game.i18n.localize("SESSION_BOOKENDS.SessionNotes.Name"),
    ownership: { default: CONST.DOCUMENT_OWNERSHIP_LEVELS.OBSERVER },
    pages: [sessionPage(1)],
    flags: { [ID]: { sessionNotes: id } }
  }, { keepId: true })
    .catch((error) => console.error(`${ID} | The session notes could not be made`, error))
    .finally(() => (creating = null));
}
