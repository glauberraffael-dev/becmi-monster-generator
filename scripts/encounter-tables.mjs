/**
 * Encounter tables for the standalone module. The curated Rules Cyclopedia
 * data lives in ./rc-tables.mjs (dungeon, wilderness and every wilderness
 * subtable); this file adds the helpers needed to walk them.
 */
import { ENCOUNTER_TABLES as RC_TABLES, REACTION_TABLE } from "./rc-tables.mjs";

export { REACTION_TABLE };

const isDungeon = (t) => t.name.startsWith("Dungeon Encounters");
const isWilderness = (t) => t.name.startsWith("Wilderness Encounters:");

export const DUNGEON_TABLES = RC_TABLES.filter(isDungeon);
export const WILDERNESS_TABLES = RC_TABLES.filter(isWilderness);
export const WILDERNESS_SUBTABLES = RC_TABLES.filter((t) => t.name.startsWith("Wilderness Subtable"));

/** Tables shown in the picker: dungeon levels and wilderness terrains. */
export const ENCOUNTER_TABLES = [...DUNGEON_TABLES, ...WILDERNESS_TABLES];

export const isWildernessTable = (table) => isWilderness(table);

/** "Clear, Grassland: Human; Woods: Flyer" -> [{column, value}, ...] */
export function columnPairs(text) {
  const value = String(text ?? "");
  if (!value.includes(": ")) return [];
  return value
    .split("; ")
    .map((part) => {
      const at = part.indexOf(": ");
      return at < 0 ? null : { column: part.slice(0, at).trim(), value: part.slice(at + 2).trim() };
    })
    .filter(Boolean);
}

export function tableColumns(table) {
  return columnPairs(table?.results?.[0]?.text).map((pair) => pair.column);
}

export function columnValue(text, column) {
  const pairs = columnPairs(text);
  if (!pairs.length) return String(text ?? "").trim();
  return (pairs.find((pair) => pair.column === column) ?? pairs[0]).value;
}

const SUBTABLE_MARKERS = {
  animal: "Subtable 1:",
  humanoid: "Subtable 2:",
  human: "Subtable 3:",
  flyer: "Subtable 4:",
  swimmer: "Subtable 5:",
  dragon: "Subtable 6:",
  insect: "Subtable 7:",
  undead: "Subtable 8:",
  unusual: "Subtable 9:",
  castle: "Subtable 10:",
  special: "Subtable 11:"
};

/** "Flyer" -> Subtable 4 (Flyers); "Castle (Subtable 10)" -> Subtable 10. */
export function subtableFor(category) {
  const key = String(category ?? "").toLowerCase();
  for (const [name, marker] of Object.entries(SUBTABLE_MARKERS)) {
    if (key.includes(name)) return WILDERNESS_SUBTABLES.find((t) => t.name.includes(marker)) ?? null;
  }
  return null;
}

const STOP = new Set(["a", "an", "of", "the", "and"]);
const tokens = (value) => String(value ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((t) => t && !STOP.has(t));

/** Choose the subtable column that matches the wilderness terrain. */
export function pickColumn(columns, terrain) {
  const list = columns ?? [];
  if (!list.length) return "";
  if (list.length === 1) return list[0];
  const wanted = new Set(tokens(terrain));
  let best = list[0];
  let bestScore = -1;
  for (const column of list) {
    if (/^roll$/i.test(column)) return column;
    const score = tokens(column).reduce((sum, token) => sum + (wanted.has(token) ? 1 : 0), 0);
    if (score > bestScore) { best = column; bestScore = score; }
  }
  if (bestScore > 0) return best;
  return list.find((column) => /all other/i.test(column)) ?? list[0];
}

/** Compendium "1 (1d4)" / "2d6" / "1d6+1" / "3" -> {formula} or {fixed}. */
export function parseAppearing(text) {
  const raw = String(text ?? "").trim();
  if (!raw || /nil|none|special|see below|by class/i.test(raw)) return null;
  const source = (raw.match(/\(([^)]+)\)/) ?? [])[1] ?? raw;
  const dice = source.match(/(\d*)d(\d+)\s*([+-]\s*\d+)?/i);
  if (dice) return { formula: dice[0].replace(/\s+/g, "") };
  const fixed = source.match(/\d+/);
  return fixed ? { fixed: Number(fixed[0]) } : null;
}
