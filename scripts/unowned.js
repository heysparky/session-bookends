/**
 * Foundry lets a GM assign a character to a player who doesn't own it. The player then can't edit
 * it, which is nearly always a slip. The GM is told, and nothing is changed for them.
 */

/** A line for the GM about each player whose assigned character is not their own. Empty for players. */
export const describeUnowned = () => (game.user.isGM
  ? game.users
    .filter((user) => !user.isGM && user.character && !user.character.testUserPermission(user, "OWNER"))
    .map((user) => game.i18n.format("SESSION_BOOKENDS.Unowned", { player: user.name, character: user.character.name }))
  : []);

/** The notice for each line that is up, or that the GM clicked away. */
const notices = new Map();

/** Tell the GM about each case once. Its notice stays until they click it, or until it is fixed. */
export function reportUnowned() {
  const lines = describeUnowned();
  for (const [line, notice] of notices) {
    if (lines.includes(line)) continue;
    if (ui.notifications.has(notice)) ui.notifications.remove(notice);
    notices.delete(line);
  }
  for (const line of lines) {
    if (!notices.has(line)) notices.set(line, ui.notifications.warn(line, { permanent: true }));
  }
}
