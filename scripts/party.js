import { ID } from "./constants.js";
import { claimableCharacters, isClaiming, releasableCharacter } from "./claim.js";
import { getMenu } from "./menu-data.js";
import { ownCharacterTarget, selectableCharacters } from "./own-character.js";
import { ownJournal, ownOpinions } from "./personal-journal.js";
import { findRoster } from "./roster.js";
import { describeUnowned } from "./unowned.js";

/** The most characters side by side. A larger party gets another row. */
const MAX_IN_ROW = 6;

/** How many points each torn edge has. */
const EDGE_POINTS = 24;

/** Everyone the "Characters" entry shows. */
export const findCharacters = (menu) => findRoster(menu).members;

/** What the page offers a player without a character: choosing or creating one, or a line about why they can't. */
function ownCharacterPrompt({ entries } = getMenu()) {
  if (game.user.isGM || game.user.character) return null;
  // "My character" on the menu already offers it. An empty page still says it, so that it is not blank.
  if (entries.some(({ target }) => target === "character") && findCharacters().length) return null;
  const { status, open } = ownCharacterTarget();
  // Claiming has a button of its own.
  if (!open && claimableCharacters().length) return null;
  return { label: status, canOpen: !!open };
}

/** Whether the page has anything to show this user. A GM can always fill it. */
export const hasPartyPage = () => game.user.isGM || findCharacters().length > 0 || !!ownCharacterPrompt();

/** The names of the players a character is assigned to. */
const playersOf = (actor) => game.users.filter((user) => !user.isGM && user.character?.id === actor.id).map(({ name }) => name).join(", ");

/** The actors a GM can tick for the page: characters, and whatever else players own, such as a companion. */
export function choosableCharacters() {
  const hasType = Actor.TYPES.includes("character");
  return game.actors.filter((actor) => actor.type !== "group"
    && (!hasType || actor.type === "character" || actor.hasPlayerOwner));
}

/**
 * What the template needs to draw the characters as strips. Everyone sees the whole
 * party and whose each character is, which is who has it in Foundry's User Configuration,
 * not who owns it. Only sheets that Foundry lets this user open can be clicked. On any
 * character but their own, they see what they wrote about it in their own journal, and
 * their own has a button that opens that journal.
 * The editor passes the menu it is working on, which is not saved yet, with the `pictures`
 * the GM chose there.
 */
export function describeParty(menu = getMenu()) {
  const characters = findCharacters(menu);
  const portraits = new Map(menu.portraits.map((portrait) => [portrait.actor, portrait]));
  const rowCount = Math.max(1, Math.ceil(characters.length / MAX_IN_ROW));
  const columns = Math.ceil(characters.length / rowCount);
  const opinions = ownOpinions();
  const hasJournal = !!ownJournal();
  const strips = characters.map((actor, index) => {
    const isOwn = game.user.character?.id === actor.id;
    const img = menu.pictures?.get(actor.id) ?? actor.img;
    const portrait = portraits.get(actor.id);
    return {
      id: actor.id,
      name: actor.name,
      img,
      framing: fitsPicture(portrait, img) ? framingStyle(portrait) : null,
      players: playersOf(actor),
      opinion: isOwn ? "" : opinions.get(actor.id),
      hasNoOpinion: !isOwn && opinions.get(actor.id) === null,
      hasJournal: isOwn && hasJournal,
      canOpen: actor.testUserPermission(game.user, "LIMITED"),
      isClaiming: isClaiming(actor),
      shape: tornShape(index)
    };
  });
  const prompt = ownCharacterPrompt(menu);
  return {
    prompt,
    // For a player without a character, the prompt offers the same.
    canSelect: !prompt && selectableCharacters().length > 0,
    canClaim: claimableCharacters().length > 0,
    canRelease: !!releasableCharacter(),
    unowned: describeUnowned(),
    isEmpty: !characters.length,
    isUnfilled: !characters.length && game.user.isGM,
    rowCount,
    // One character alone gets half the width, not all of it.
    columns: Math.max(2, columns),
    rows: Array.from({ length: rowCount }, (_, row) => strips.slice(row * columns, (row + 1) * columns))
  };
}

/** Whether a framing was made for this picture. Another one has nothing to do with it. */
export const fitsPicture = (portrait, img) => !!portrait && (!portrait.image || portrait.image === img);

/** The custom properties that place a picture the GM moved. Null leaves it to the stylesheet. */
function framingStyle(portrait) {
  if (!portrait?.ratio) return null;
  const { x, y, zoom, ratio, flip } = portrait;
  return Object.entries({ x: `${x}%`, y: `${y}%`, zoom, ratio, flip: flip ? -1 : 1 })
    .map(([name, value]) => `--${ID}-portrait-${name}: ${value}`).join("; ");
}

/**
 * The outline of a slanted strip with torn sides. The tears look random but only
 * depend on the index, so a strip keeps its shape when the menu is redrawn.
 */
function tornShape(index) {
  const tear = (point, side) => {
    const noise = Math.sin((index * 57 + side * 23 + point) * 127.1) * 43758.5453;
    return (noise - Math.floor(noise)) * 8;
  };
  const lean = (share) => `var(--session-bookends-lean) * ${share.toFixed(3)}`;
  const points = [];
  for (let i = EDGE_POINTS; i >= 0; i--) {
    const down = i / EDGE_POINTS;
    points.push(`calc(${lean(1 - down)} + ${tear(i, 0).toFixed(1)}px) ${(down * 100).toFixed(1)}%`);
  }
  for (let i = 0; i <= EDGE_POINTS; i++) {
    const down = i / EDGE_POINTS;
    points.push(`calc(100% - ${lean(down)} - ${tear(i, 1).toFixed(1)}px) ${(down * 100).toFixed(1)}%`);
  }
  return `polygon(${points.join(", ")})`;
}
