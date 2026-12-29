import { getMenu } from "./menu-data.js";
import { partyMembers, playerCharacters } from "./personal-journal.js";

/** The most characters side by side. A larger party gets another row. */
const MAX_IN_ROW = 6;

/** How many points each torn edge has. */
const EDGE_POINTS = 24;

/**
 * Everyone the "Characters" entry shows: the characters the GM ticked, or the party.
 * Without a party, that is every player character.
 */
export function findCharacters() {
  const { useParty, characters } = getMenu();
  if (!useParty) return characters.map((id) => game.actors.get(id)).filter(Boolean);
  const members = partyMembers();
  return members?.length ? members : playerCharacters();
}

/** The actors a GM can tick for the page: characters, and whatever else players own, such as a companion. */
export function choosableCharacters() {
  const hasType = Actor.TYPES.includes("character");
  return game.actors.filter((actor) => actor.type !== "group"
    && (!hasType || actor.type === "character" || actor.hasPlayerOwner));
}

/**
 * What the template needs to draw the characters as strips. Everyone sees the whole
 * party, but only sheets that Foundry lets this user open can be clicked.
 */
export function describeParty() {
  const characters = findCharacters();
  const rowCount = Math.ceil(characters.length / MAX_IN_ROW);
  const columns = Math.ceil(characters.length / rowCount);
  const strips = characters.map((actor, index) => ({
    id: actor.id,
    name: actor.name,
    img: actor.img,
    canOpen: actor.testUserPermission(game.user, "LIMITED"),
    shape: tornShape(index)
  }));
  return {
    rowCount,
    // One character alone gets half the width, not all of it.
    columns: Math.max(2, columns),
    rows: Array.from({ length: rowCount }, (_, row) => strips.slice(row * columns, (row + 1) * columns))
  };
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
