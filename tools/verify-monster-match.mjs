/**
 * Offline check for the monster generator:
 * - dungeon rows parse "number appearing" and resolve to a stat block;
 * - every wilderness category reaches a subtable;
 * - wilderness monsters either auto-match or offer candidates;
 * - wilderness quantity falls back to the stat block's "appearing" field.
 * Run with: node tools/verify-monster-match.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import {
  DUNGEON_TABLES, WILDERNESS_TABLES, WILDERNESS_SUBTABLES,
  tableColumns, columnValue, subtableFor, pickColumn, parseAppearing
} from "../scripts/encounter-tables.mjs";
import { extractMonsterName, parseQuantity, nameVariants, matchEntry, candidatesFor } from "../scripts/monster-match.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const monsters = JSON.parse(readFileSync(path.resolve(here, "../../becmi-foundry/data/monsters.json"), "utf8"))
  .map((doc, index) => ({ _id: `mo${index}`, name: doc.name, system: doc.system }));
const entries = monsters.map(({ _id, name }) => ({ _id, name }));
const byName = new Map(monsters.map((m) => [m.name, m]));

let failures = 0;
const fail = (message) => { failures += 1; console.log(`FAIL ${message}`); };
const resolve = (name) => {
  const hit = matchEntry(entries, nameVariants(name));
  if (hit) return { hit };
  const near = candidatesFor(entries, nameVariants(name), 1);
  return { near: near[0]?.name ?? null };
};

/* Dungeon rows */
let rows = 0, matched = 0, withQuantity = 0;
const dungeonAmbiguous = [];
const dungeonMissing = [];
for (const table of DUNGEON_TABLES) {
  for (const result of table.results) {
    rows += 1;
    const name = extractMonsterName(result.text);
    if (parseQuantity(result.text)) withQuantity += 1; else dungeonMissing.push(`no quantity: ${result.text}`);
    const { hit, near } = resolve(name);
    if (hit) matched += 1;
    else if (near) dungeonAmbiguous.push(`${name} -> ${near}`);
    else dungeonMissing.push(`${name}  <- ${result.text}`);
  }
}
console.log(`dungeon rows: ${rows}, auto-matched ${matched} (${Math.round(matched / rows * 100)}%), quantity ${withQuantity} (${Math.round(withQuantity / rows * 100)}%)`);
console.log(`dungeon picker: ${dungeonAmbiguous.length}, no stat block: ${dungeonMissing.length}`);

/* Wilderness categories -> subtable -> monsters */
let cells = 0, resolved = 0, subMatched = 0, appearing = 0;
const wildAmbiguous = new Set();
const wildMissing = new Set();
for (const table of WILDERNESS_TABLES) {
  for (const terrain of tableColumns(table)) {
    for (const result of table.results) {
      cells += 1;
      const category = columnValue(result.text, terrain);
      const subtable = subtableFor(category);
      if (!subtable) { wildMissing.add(`no subtable for ${category}`); continue; }
      resolved += 1;
      const column = pickColumn(tableColumns(subtable), terrain);
      for (const subRow of subtable.results) {
        const monsterText = columnValue(subRow.text, column);
        if (/level|alignment|section/i.test(monsterText)) continue; // castle/city people
        const name = extractMonsterName(monsterText);
        const { hit, near } = resolve(name);
        if (hit) {
          subMatched += 1;
          if (parseAppearing(byName.get(hit.name)?.system?.appearing)) appearing += 1;
        } else if (near) {
          wildAmbiguous.add(`${name} -> ${near}`);
        } else {
          wildMissing.add(`${name}  <- ${subtable.name} / ${column}`);
        }
      }
    }
  }
}
console.log(`wilderness cells: ${cells}, subtable resolved ${resolved} (${Math.round(resolved / cells * 100)}%)`);
console.log(`wilderness monsters auto-matched: ${subMatched}, with appearing dice: ${appearing}`);
console.log(`wilderness picker: ${wildAmbiguous.size}, no stat block: ${wildMissing.size}`);

console.log("\npicker (user chooses):");
for (const line of [...new Set([...dungeonAmbiguous, ...wildAmbiguous])].sort()) console.log(`  ${line}`);
console.log("\nno stat block at all (roll manually):");
for (const line of [...new Set([...dungeonMissing, ...wildMissing])].sort()) console.log(`  ${line}`);

/* Focused checks */
const checks = [
  ["quantity 2d6", parseQuantity("Goblin - 2d6"), { formula: "2d6" }],
  ["quantity 1d6+4", parseQuantity("Bugbear - 1d6+4"), { formula: "1d6+4" }],
  ["appearing 1 (1d4)", parseAppearing("1 (1d4)"), { formula: "1d4" }],
  ["appearing 2d6", parseAppearing("2d6"), { formula: "2d6" }],
  ["appearing 3", parseAppearing("3"), { fixed: 3 }],
  ["appearing Nil", parseAppearing("Nil"), null],
  ["pickColumn flyer mountain", pickColumn(["Mountain", "Desert", "All Other"], "Barren, Mountain, Hill"), "Mountain"],
  ["pickColumn swimmer river", pickColumn(["River/Lake", "Ocean", "Swamp"], "River"), "River/Lake"],
  ["pickColumn humanoid city", pickColumn(["Clear, Grassland", "City and Inhabited"], "City"), "City and Inhabited"],
  ["pickColumn single", pickColumn(["Roll"], "Desert"), "Roll"]
];
for (const [label, actual, expected] of checks) {
  if (JSON.stringify(actual) !== JSON.stringify(expected)) fail(`${label}: ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
  else console.log(`ok   ${label}`);
}

/* Every subtable must be reachable from a category. */
const reachable = new Set();
for (const table of WILDERNESS_TABLES) {
  for (const terrain of tableColumns(table)) {
    for (const result of table.results) reachable.add(subtableFor(columnValue(result.text, terrain))?.name ?? "?");
  }
}
for (const subtable of WILDERNESS_SUBTABLES) {
  if (!reachable.has(subtable.name)) fail(`unreachable subtable: ${subtable.name}`);
}

/* Cases that must auto-match, including preferred/alias handling. */
const mustMatch = [
  ["Doppelganger", "Doppleganger"], ["Beetle, Fire", null], ["Caveman", "Neanderthal (Caveman)"],
  ["Bandit", "Bandit"], ["Robber Fly", "Robber Fly"], ["Brigand", "Bandit"],
  ["Wolf", "Wolf (Normal Wolf)"], ["Boar", "Boar (Normal)"], ["Elephant", "Elephant (Normal)"],
  ["Vampire", "Vampire (8 HD)"], ["Merman", "Merman (1 HD)"], ["Hydra (5-headed)", "Hydra (5 HD)"],
  ["Fish, Rock", "Fish, Giant (Rockfish)"], ["Spider, Crab", "Spider, Giant (Crab)"]
];
for (const [name, expected] of mustMatch) {
  const hit = matchEntry(entries, nameVariants(name));
  if (expected === null) {
    if (hit) fail(`"${name}" should stay unmatched (got ${hit.name})`);
    else console.log(`ok   ${name} correctly has no stat block`);
    continue;
  }
  if (!hit) fail(`no match for "${name}" (closest: ${candidatesFor(entries, nameVariants(name), 3).map(e => e.name).join(", ")})`);
  else if (hit.name !== expected) fail(`"${name}" -> ${hit.name}, expected ${expected}`);
}

process.exitCode = failures ? 1 : 0;
console.log(failures ? `\n${failures} failure(s)` : "\nall checks passed");
