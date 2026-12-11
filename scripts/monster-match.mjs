/** Name/amount helpers for encounter rolls, kept free of Foundry globals so they can be tested. */

export const norm = (v) => String(v ?? "").toLowerCase().replace(/[^a-z0-9 ]/g, " ").replace(/\s+/g, " ").trim();

const STOP_TOKENS = new Set(["a", "an", "of", "the"]);

function tokens(value) {
  return norm(value).split(" ").filter((token) => token && !STOP_TOKENS.has(token));
}

export function extractMonsterName(text){
  // "Goblin - 1d6"; "Clear, Grassland: Human; Woods: Human"; "Hellhound (5-7 HD) - 1d4"
  const raw = String(text ?? "");
  const colon = raw.indexOf(":");
  const head = colon >= 0 ? raw.slice(colon + 1).split(";")[0] : raw;
  return head.split(" - ")[0].replace(/\s+/g, " ").trim();
}

/** "Goblin - 2d6" -> { formula: "2d6" }; "NPC Party - 1 party" -> { label: "1 party" }. */
export function parseQuantity(text){
  const tail = String(text).split(" - ").slice(1).join(" - ").trim();
  if (!tail) return null;
  if (/party/i.test(tail)) return { label: tail };
  const dice = tail.match(/(\d*)d(\d+)\s*([+-]\s*\d+)?/i);
  if (dice) return { formula: dice[0].replace(/\s+/g, "") };
  const fixed = tail.match(/^(\d+)/);
  if (fixed) return { fixed: Number(fixed[1]) };
  return { label: tail };
}

/** RC encounter text uses names the compendium spells differently. */
const ALIASES = {
  "cave locust": ["locust"],
  "doppelganger": ["doppleganger"],
  "elephant mastodon": ["elephant prehistoric"],
  "human": ["normal human"],
  "npc party": ["normal human"],
  "adventurer": ["normal human"],
  "acolyte": ["normal human"],
  "cleric": ["normal human"],
  "fighter": ["normal human"],
  "magic user": ["normal human"],
  "thief": ["normal human"],
  "merchant": ["normal human"],
  "noble": ["normal human"],
  "nomad": ["normal human"],
  "pirate": ["normal human"],
  "buccaneer": ["normal human"],
  "dervish": ["normal human"],
  "trader": ["normal human"],
  "veteran": ["normal human"],
  "caveman": ["neanderthal caveman"],
  "brigand": ["bandit"],
  "fish rock": ["fish giant rockfish"]
};

/** Common ambiguous names get a sensible default stat block. */
const PREFERRED = {
  "wolf": "wolf normal wolf",
  "boar": "boar normal",
  "elephant": "elephant normal",
  "vampire": "vampire 8 hd",
  "merman": "merman 1 hd",
  "hydra 5 headed": "hydra 5 hd"
};

/** Normalized compendium name guesses, most specific first. */
export function nameVariants(raw){
  const text = String(raw ?? "").trim();
  const out = [];
  const add = (value) => {
    const key = norm(value);
    if (key && !out.includes(key)) out.push(key);
  };
  const base = text.replace(/\s*\([^)]*\)\s*/g, " ").replace(/\s+/g, " ").trim();
  add(base);
  if (base.includes(",")) {
    const [head, ...rest] = base.split(",");
    add(`${rest.join(" ")} ${head}`);
  }
  add(base.replace(/\b\d+.*$/, ""));
  for (const alias of ALIASES[norm(base)] ?? []) add(alias);
  const paren = text.match(/\(([^)]*)\)/);
  if (paren) {
    for (const part of paren[1].split(/\s+or\s+|,/i)) {
      const value = part.trim();
      if (!value || /select a type|adjust|level/i.test(value)) continue;
      add(value);
      add(`${base} ${value}`);
    }
  }
  return out.filter(Boolean);
}

/** Entries whose tokens contain every token of the variant, closest length first. */
function byTokenSubset(entries, variant) {
  const wanted = tokens(variant);
  if (wanted.length < 2) return null;
  let best = [];
  let bestExtra = Infinity;
  for (const entry of entries) {
    const have = tokens(entry.name);
    if (!wanted.every((token) => have.includes(token))) continue;
    const extra = have.length - wanted.length;
    if (extra < bestExtra) { best = [entry]; bestExtra = extra; }
    else if (extra === bestExtra) best.push(entry);
  }
  // Several stat blocks differ only by size/HD: let the user pick.
  return best.length === 1 ? best[0] : null;
}

export function matchEntry(entries, variants){
  for (const variant of variants) {
    const hit = entries.find(e => norm(e.name) === variant);
    if (hit) return hit;
  }
  for (const variant of variants) {
    const preferred = PREFERRED[variant];
    if (!preferred) continue;
    const hit = entries.find(e => norm(e.name) === preferred);
    if (hit) return hit;
  }
  for (const variant of variants) {
    const hit = byTokenSubset(entries, variant);
    if (hit) return hit;
  }
  for (const variant of variants) {
    if (tokens(variant).length < 2) continue;
    const hit = entries.find(e => norm(e.name).startsWith(variant));
    if (hit) return hit;
  }
  // Only auto-pick a partial name when exactly one monster can match it, so
  // generic rows ("Dragon", "Hydra", "NPC Party") fall through to suggestions.
  for (const variant of variants) {
    const hits = entries.filter(e => norm(e.name).includes(variant));
    if (hits.length === 1) return hits[0];
  }
  return null;
}

export function candidatesFor(entries, variants, limit = 12){
  const wanted = [...new Set(variants.flatMap(tokens).filter(t => t.length > 2))];
  const primary = wanted[0];
  const scored = [];
  for (const entry of entries) {
    const have = tokens(entry.name);
    // Keep suggestions on the same kind of creature (Centipede, Giant must not
    // offer Giant (Cloud)); the roll still falls back to a manual pick.
    if (primary && !have.includes(primary)) continue;
    const score = wanted.reduce((sum, token) => sum + (have.includes(token) ? 1 : 0), 0);
    if (!score) continue;
    const exactPrefix = wanted.some((token) => have[0] === token) ? 1 : 0;
    scored.push({ entry, score, exactPrefix, size: have.length });
  }
  scored.sort((a, b) => b.score - a.score || b.exactPrefix - a.exactPrefix || a.size - b.size || a.entry.name.localeCompare(b.entry.name));
  return scored.slice(0, limit).map(s => s.entry);
}

export function suggestionsFor(entries, variants, limit = 5){
  return candidatesFor(entries, variants, limit).map(e => e.name);
}
