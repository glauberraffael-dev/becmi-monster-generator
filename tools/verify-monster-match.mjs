/**
 * Offline check: how many encounter rows resolve to a BECMI compendium monster,
 * and whether "number appearing" is parsed from each row.
 * Run with: node tools/verify-monster-match.mjs
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

import { ENCOUNTER_TABLES } from "../scripts/encounter-tables.mjs";
import { extractMonsterName, parseQuantity, nameVariants, matchEntry } from "../scripts/monster-match.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const monstersPath = path.resolve(here, "../../becmi-foundry/data/monsters.json");
const entries = JSON.parse(readFileSync(monstersPath, "utf8")).map((doc, index) => ({ _id: `mo${index}`, name: doc.name }));

let rows = 0;
let matched = 0;
let withQuantity = 0;
const misses = [];
const noQuantity = [];

for (const table of ENCOUNTER_TABLES) {
  for (const result of table.results) {
    rows += 1;
    const name = extractMonsterName(result.text);
    const quantity = parseQuantity(result.text);
    if (quantity) withQuantity += 1; else noQuantity.push(result.text);

    const hit = matchEntry(entries, nameVariants(name));
    if (hit) matched += 1; else misses.push({ table: table.name, text: result.text, name });
  }
}

console.log(`rows: ${rows}`);
console.log(`matched: ${matched} (${Math.round((matched / rows) * 100)}%)`);
console.log(`quantity parsed: ${withQuantity} (${Math.round((withQuantity / rows) * 100)}%)`);

const byTable = {};
for (const miss of misses) (byTable[miss.table] ??= []).push(`${miss.name}  <- ${miss.text}`);
for (const [table, list] of Object.entries(byTable)) {
  console.log(`\n[${table}] ${list.length} unmatched`);
  for (const line of list.slice(0, 12)) console.log(`  ${line}`);
}
if (noQuantity.length) {
  console.log(`\nno quantity (${noQuantity.length}):`);
  for (const line of noQuantity.slice(0, 8)) console.log(`  ${line}`);
}

const samples = [
  ["Goblin - 2d6", { formula: "2d6" }],
  ["NPC Party - 1 party", { label: "1 party" }],
  ["Carrion Crawler - 1", { fixed: 1 }],
  ["Bugbear - 1d6+4", { formula: "1d6+4" }],
  ["Hellhound (1d3+2 HD) - 1d4", { formula: "1d4" }]
];
let failed = 0;
for (const [text, expected] of samples) {
  const actual = parseQuantity(text);
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failed += 1;
  console.log(`${ok ? "ok  " : "FAIL"} quantity "${text}" -> ${JSON.stringify(actual)}`);
}

process.exitCode = failed ? 1 : 0;
