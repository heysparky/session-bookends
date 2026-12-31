import { claimableCharacters, releasableCharacter } from "./claim.js";
import { canCreate, isWaitingForCharacter, selectableCharacters } from "./own-character.js";

/**
 * The sub menu under "Characters": what this player can do now about which character is theirs.
 * One without an `action` is only a line of text. A GM has none, and uses Foundry's own settings.
 */
export function characterActions() {
  if (game.user.isGM) return [];
  const item = (label, action) => ({ action, label: game.i18n.localize(`SESSION_BOOKENDS.${label}`) });
  const items = [];
  if (claimableCharacters().length) items.push(item("Claim.Any", "claimCharacter"));
  if (selectableCharacters().length) items.push(item("Claim.SelectAny", "selectCharacter"));
  if (canCreate()) items.push(item("OwnCharacter.Create", "createCharacter"));
  if (releasableCharacter()) items.push(item("Claim.Release", "releaseCharacter"));
  if (isWaitingForCharacter()) items.push(item("OwnCharacter.Waiting"));
  return items.length ? items : [item("OwnCharacter.AskGM")];
}
