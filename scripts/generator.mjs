import {
  ENCOUNTER_TABLES, REACTION_TABLE, isWildernessTable, tableColumns, columnValue,
  subtableFor, pickColumn, parseAppearing
} from "./encounter-tables.mjs";
import { extractMonsterName, parseQuantity, nameVariants, matchEntry, candidatesFor } from "./monster-match.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
const MODULE_ID = "becmi-monster-generator";

function esc(v){ return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }
const localize = (key, data) => game.i18n.format(`BECMI_MG.${key}`, data);

async function rollDie(formula){
  const RollCls = globalThis.Roll;
  if (RollCls) { const r = new RollCls(formula); await r.evaluate(); return r.total; }
  const m = String(formula).match(/(\d*)d(\d+)\s*([+-]\s*\d+)?/i);
  if (!m) return Number(formula) || 0;
  const n = Number(m[1] || 1), f = Number(m[2]);
  const mod = Number((m[3] || "0").replace(/\s+/g, ""));
  let t = 0; for (let i = 0; i < n; i++) t += 1 + Math.floor(Math.random() * f);
  return t + mod;
}

function pickResult(table, total){
  return table.results.find(r => total >= r.range[0] && total <= r.range[1]) || table.results[0];
}

function reactionLabel(total){
  const row = REACTION_TABLE.results.find(r => total >= r.range[0] && total <= r.range[1]);
  return row?.text ?? "";
}

/** Monster HD use d8; "4+2" means 4d8+2. */
function rollHp(doc){
  const hd = String(doc?.system?.hd ?? "");
  const match = hd.match(/^(\d+)(?:\s*\+\s*(\d+))?/);
  if (!match) return null;
  const dice = Math.max(1, Number(match[1]));
  let hp = Number(match[2] || 0);
  for (let i = 0; i < dice; i++) hp += 1 + Math.floor(Math.random() * 8);
  return Math.max(1, hp);
}

/* The compendium index is reused by generate, create and chat actions. */
let packCache = { id: null, pack: null, entries: null, docs: new Map() };

export function clearMonsterCache(){ packCache = { id: null, pack: null, entries: null, docs: new Map() }; }

async function monsterPack(){
  const id = "becmi.monsters";
  const pack = game.packs?.get(id);
  if (!pack) return null;
  if (packCache.id !== id) packCache = { id, pack, entries: null, docs: new Map() };
  packCache.pack = pack;
  if (!packCache.entries) packCache.entries = [...await pack.getIndex()];
  return packCache;
}

async function packDocument(entryId){
  const cache = await monsterPack();
  if (!cache) return null;
  if (!cache.docs.has(entryId)) cache.docs.set(entryId, await cache.pack.getDocument(entryId));
  return cache.docs.get(entryId);
}

function maxActors(){
  const value = Number(game.settings?.get?.(MODULE_ID, "maxActors"));
  return Math.max(1, Math.min(50, Number.isFinite(value) && value > 0 ? value : 20));
}

function whisperTargets(){
  return game.settings?.get?.(MODULE_ID, "whisperGm") ? ChatMessage.getWhisperRecipients("GM") : undefined;
}

/** Parse a monster's system.appearing into a rolled number. */
async function appearingNumber(doc){
  const parsed = parseAppearing(doc?.system?.appearing);
  if (!parsed) return { number: null, label: "" };
  if (parsed.formula) {
    const value = await rollDie(parsed.formula);
    return { number: value, label: `${value} (${parsed.formula})` };
  }
  return { number: parsed.fixed, label: String(parsed.fixed) };
}

/**
 * Create one or more actors from the compendium. Used by the panel and by the
 * chat card buttons, so it only depends on plain data (no app state).
 */
export async function createMonsterActors(payload = {}){
  const cache = await monsterPack();
  if (!cache) return { error: "noPack" };
  const entries = cache.entries;
  const variants = nameVariants(payload.name ?? "");
  const entryId = payload.entryId || payload.candidateId;
  let entry = entryId ? entries.find(e => e._id === entryId) : null;
  entry ??= matchEntry(entries, variants);
  if (!entry) return { error: "noMatch", candidates: candidatesFor(entries, variants) };

  const doc = await packDocument(entry._id);
  if (!doc) return { error: "noMatch" };

  const count = Math.max(1, Math.min(maxActors(), Number(payload.count) || 1));
  const rollHp = Boolean(payload.rollHp);
  const placeTokens = Boolean(payload.placeTokens);
  const base = doc.toObject();
  delete base._id;
  delete base._stats;
  delete base.ownership;
  base.folder = null;
  if (payload.number != null) base.system = { ...base.system, appearing: String(payload.number) };

  const data = Array.from({ length: count }, (_, index) => {
    const clone = foundry.utils.deepClone(base);
    if (index > 0) clone.name = `${base.name} ${index + 1}`;
    if (rollHp) clone.system.hp = rollHpValue(doc);
    return clone;
  });
  const created = await Actor.createDocuments(data);

  if (placeTokens && created.length && canvas.scene) {
    const dims = canvas.scene.dimensions ?? {};
    const size = canvas.grid?.size ?? 100;
    const cx = (dims.sceneX ?? 0) + (dims.sceneWidth ?? dims.width ?? size * 10) / 2;
    const cy = (dims.sceneY ?? 0) + (dims.sceneHeight ?? dims.height ?? size * 10) / 2;
    const tokens = [];
    for (const [index, actor] of created.entries()) {
      const position = { x: cx + ((index % 5) - 2) * size, y: cy + (Math.floor(index / 5) - 1) * size };
      const tokenDoc = await actor.getTokenDocument(position);
      tokens.push(tokenDoc.toObject());
    }
    await canvas.scene.createEmbeddedDocuments("Token", tokens);
  }

  return { created, entry, doc };
}

// Different name from the payload flag to avoid shadowing above.
function rollHpValue(doc){ return rollHp(doc) ?? doc.system?.hp; }

export async function handleMonsterChatAction(action, payload = {}){
  if (action === "treasure") { await openTreasure(payload.treasureType); return; }
  if (action !== "create") return;
  const result = await createMonsterActors({
    ...payload, count: payload.groupCount ?? 1, rollHp: false, placeTokens: false
  });
  if (result.error === "noPack") { ui.notifications.warn(localize("noPack")); return; }
  if (result.error) { ui.notifications.warn(localize("noMatch")); return; }
  ui.notifications.info(localize("created", { name: result.created.map(a => a.name).join(", ") }));
}

/** "H x 3, I x 2" -> "H"; "Nil"/"Special" -> "". */
export function treasureTypeOf(text){
  const match = String(text ?? "").match(/\b([A-V])\b/);
  return match ? match[1] : "";
}

/* Castle and city rows contain formulas and option lists. Roll them so the
   posted encounter reads like a real result instead of a table excerpt. */
async function expandPeopleText(text){
  let out = String(text ?? "");
  for (const match of [...out.matchAll(/level\s+(\d*d\d+(?:\s*\+\s*\d+)?)/gi)]) {
    out = out.replace(match[0], `level ${await rollDie(match[1].replace(/\s+/g, ""))}`);
  }
  for (const label of ["alignment", "race"]) {
    const match = out.match(new RegExp(`${label}\\s+(\\d*d\\d+):\\s*([^;]+)`, "i"));
    if (!match) continue;
    const roll = await rollDie(match[1]);
    const picked = pickOption(match[2], roll) ?? match[2].trim();
    out = out.replace(match[0], `${label} ${picked}`);
  }
  const sections = [...out.matchAll(/Section\s+(\d+):\s*([^;]+)/gi)];
  if (sections.length) {
    // Deterministic: use the first section (1) for castle/city rows.
    const picked = sections[0];
    out = `${picked[2].trim()} (section ${picked[1]})`;
  }
  return out.replace(/;\s*alignment\s+\d+\s+.*$/i, "").replace(/;\s*race\s+\d+\s+.*$/i, "");
}

/** "1 Chaotic, 2-4 Neutral, 5-6 Lawful" -> the option matching the roll. */
function pickOption(list, roll){
  for (const part of String(list).split(",")) {
    const match = part.trim().match(/^(\d+)(?:\s*-\s*(\d+))?\s+(.+)$/);
    if (!match) continue;
    const low = Number(match[1]);
    const high = Number(match[2] ?? match[1]);
    if (roll >= low && roll <= high) return match[3].trim();
  }
  return null;
}

async function openTreasure(type){
  if (!type) { ui.notifications.warn(localize("noTreasureType")); return; }
  const generator = game.becmiGenerators?.treasure;
  if (!generator?.open) { ui.notifications.warn(localize("noTreasureModule")); return; }
  generator.open({ type, location: "lair" });
}

class BecmiMonsterGeneratorApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id:"becmi-monster-generator",
    classes:["becmi-gen-app"],
    window:{ title:"BECMI_MG.title", resizable:true },
    position:{ width:760, height:"auto" },
    actions:{
      generate: BecmiMonsterGeneratorApp.#generate,
      post: BecmiMonsterGeneratorApp.#post,
      create: BecmiMonsterGeneratorApp.#create,
      createGroup: BecmiMonsterGeneratorApp.#createGroup,
      treasure: BecmiMonsterGeneratorApp.#treasure
    }
  };
  static PARTS = { main:{ template:"modules/becmi-monster-generator/templates/generator.hbs" } };

  constructor(options={}){
    super(options);
    this._state = {
      tableIndex:0, terrain:"", result:null, text:"", rollTotal:null, matchedName:"",
      number:null, quantityLabel:"", candidates:[], candidateId:"", isPeople:false,
      rollHp:true, placeTokens:false, entryId:"", category:"", subTableName:"",
      treasure:"", treasureType:""
    };
  }

  async _prepareContext(){
    const table = ENCOUNTER_TABLES[Number(this._state.tableIndex)] || ENCOUNTER_TABLES[0];
    const columns = table && isWildernessTable(table) ? tableColumns(table) : [];
    const terrain = columns.includes(this._state.terrain) ? this._state.terrain : (columns[0] ?? "");
    const number = Number(this._state.number);
    return {
      ...this._state,
      terrain,
      columns: columns.map(name => ({ name, selected: name === terrain })),
      tables: ENCOUNTER_TABLES.map((t,i)=>({index:i, name:t.name, selected:i===Number(this._state.tableIndex)})),
      candidateOptions: this._state.candidates.map(c => ({...c, selected: c._id === this._state.candidateId})),
      canGroup: !this._state.isPeople && Number.isFinite(number) && number > 1
    };
  }

  _onRender(context, options){
    super._onRender(context, options);
    for (const el of this.element.querySelectorAll("[name]")) {
      el.addEventListener("change", () => {
        if (el.name === "candidate") this._state.candidateId = el.value;
        if (el.name === "terrain") this._state.terrain = el.value;
        if (el.name === "rollHp") this._state.rollHp = el.checked;
        if (el.name === "placeTokens") this._state.placeTokens = el.checked;
        if (el.name === "table") {
          this._state.tableIndex = Number(el.value);
          const table = ENCOUNTER_TABLES[this._state.tableIndex];
          if (table && isWildernessTable(table)) {
            // Keep the terrain when it is still valid for the new table.
            const cols = tableColumns(table);
            this._state.terrain = cols.includes(this._state.terrain) ? this._state.terrain : (cols[0] ?? "");
          } else {
            this._state.terrain = "";
          }
        }
      });
    }
  }

  static async #generate(){
    const table = ENCOUNTER_TABLES[Number(this._state.tableIndex)] || ENCOUNTER_TABLES[0];
    const wilderness = isWildernessTable(table);
    const columns = wilderness ? tableColumns(table) : [];
    const terrain = wilderness ? (columns.includes(this._state.terrain) ? this._state.terrain : columns[0] ?? "") : "";
    const total = await rollDie(table.formula);
    const row = pickResult(table, total);

    let category = "";
    let subTableName = "";
    let subRoll = null;
    let monsterText = row.text;
    if (wilderness) {
      category = columnValue(row.text, terrain);
      const subtable = subtableFor(category);
      if (subtable) {
        subTableName = subtable.name;
        subRoll = await rollDie(subtable.formula);
        const subRow = pickResult(subtable, subRoll);
        if (/Subtable 10|Subtable 11/.test(subtable.name)) {
          monsterText = await expandPeopleText(subRow.text);
        } else {
          monsterText = columnValue(subRow.text, pickColumn(tableColumns(subtable), terrain));
        }
      } else {
        monsterText = category;
      }
    }

    const isPeople = /subtable 10|subtable 11|castle|special/i.test(category || "") || /Subtable 10|Subtable 11/.test(subTableName);
    const name = extractMonsterName(monsterText);
    let quantity = wilderness ? null : parseQuantity(row.text);
    let number = null;
    if (quantity?.formula) number = await rollDie(quantity.formula);
    else if (quantity?.fixed != null) number = quantity.fixed;

    let entry = null;
    let doc = null;
    let quantityLabel = quantity?.label ?? (number != null ? String(number) : "");
    let extras = null;
    let treasure = "";
    let candidates = [];
    if (!isPeople && name) {
      const cache = await monsterPack();
      if (cache) {
        entry = matchEntry(cache.entries, nameVariants(name));
        if (entry) {
          doc = await packDocument(entry._id);
          if (doc) {
            if (number == null) {
              const appearing = await appearingNumber(doc);
              number = appearing.number;
              quantityLabel = appearing.label;
            }
            extras = await encounterExtras(doc, number, wilderness);
            treasure = String(doc.system?.treasure ?? "");
          }
        } else {
          candidates = candidatesFor(cache.entries, nameVariants(name));
        }
      }
    }

    this._state.rollTotal = total;
    this._state.result = { tableName: table.name, rowText: row.text, category, subTableName, subRoll, monsterText };
    this._state.terrain = terrain;
    this._state.category = category;
    this._state.subTableName = subTableName;
    this._state.matchedName = name;
    this._state.number = number;
    this._state.quantityLabel = quantityLabel;
    this._state.isPeople = isPeople;
    this._state.entryId = entry?._id ?? "";
    this._state.treasure = treasure;
    this._state.treasureType = treasureTypeOf(treasure);
    this._state.candidates = candidates.map(e => ({ _id: e._id, name: e.name }));
    this._state.candidateId = candidates[0]?._id ?? "";

    const lines = [table.name, `${localize("roll")}: ${total}`];
    if (wilderness) {
      lines.push(`${terrain}: ${category}${subTableName ? ` -> ${subTableName} (${subRoll})` : ""}`);
      lines.push(`${localize("encounter")}: ${monsterText}`);
    } else {
      lines.push(`${localize("encounter")}: ${row.text}`);
    }
    if (isPeople) {
      lines.push(localize("peopleOnly"));
    } else {
      lines.push(`${localize("appearing")}: ${quantityLabel || "-"}`);
      lines.push(`${localize("likely")}: ${name}`);
      if (extras) {
        lines.push(`${localize("surprise")}: ${extras.surprise}`);
        lines.push(`${localize("reaction")}: ${extras.reaction}`);
        lines.push(`${localize("distance")}: ${extras.distance}`);
        lines.push(`${localize("morale")}: ${extras.morale ?? "-"}`);
        if (extras.xp) lines.push(`XP: ${extras.xp}`);
      }
      if (treasure) lines.push(`${localize("treasure")}: ${treasure}`);
      if (Number(number) > 1) lines.push(localize("groupHint", { count: number }));
    }
    this._state.text = lines.join("\n");
    this.render({ force: true });
  }

  static async #post(){
    if (!this._state.result) await this.constructor.#generate.call(this);
    if (!this._state.result) return;
    const s = this._state;
    const rows = [`<p><strong>${esc(s.result.tableName)}</strong></p>`, `<p>${esc(localize("roll"))}: ${esc(s.rollTotal)}</p>`];
    if (s.category) rows.push(`<p>${esc(s.terrain)}: ${esc(s.category)}${s.subTableName ? ` &rarr; ${esc(s.subTableName)} (${esc(s.subRoll)})` : ""}</p>`);
    rows.push(`<p>${esc(s.result.monsterText)}</p>`);
    if (!s.isPeople) {
      rows.push(`<p><strong>${esc(localize("appearing"))}</strong>: ${esc(s.quantityLabel || "-")}</p>`);
      if (s.matchedName) rows.push(`<p><strong>${esc(localize("likely"))}</strong>: ${esc(s.matchedName)}</p>`);
    }
    const canCreate = !s.isPeople && (s.entryId || s.matchedName);
    const buttons = [canCreate ? `
        <button type="button" data-becmi-kind="monster" data-becmi-action="create">${esc(localize("createActor"))}</button>
        ${Number(s.number) > 1 ? `<button type="button" data-becmi-kind="monster" data-becmi-action="create" data-becmi-count="${Number(s.number)}">${esc(localize("createGroup", { count: Number(s.number) }))}</button>` : ""}` : "",
      s.treasureType ? `<button type="button" data-becmi-kind="monster" data-becmi-action="treasure" data-becmi-type="${esc(s.treasureType)}">${esc(localize("rollTreasure"))}</button>` : ""]
      .filter(Boolean).join("");
    const buttonsHtml = buttons ? `<p class="becmi-gen-chat-actions">${buttons}</p>` : "";
    const treasureRow = s.treasureType ? `<p><strong>${esc(localize("treasure"))}</strong>: ${esc(s.treasure)}</p>` : "";
    const content = `<div class="becmi-gen-card"><h3>${esc(localize("title"))}</h3>${rows.join("")}${treasureRow}${buttonsHtml}</div>`;
    await ChatMessage.create({
      content,
      speaker: ChatMessage.getSpeaker(),
      whisper: whisperTargets(),
      flags: { becmiGenerators: { kind: "monster", payload: {
        name: s.matchedName, entryId: s.entryId, number: s.number, treasureType: s.treasureType,
        groupCount: Math.min(maxActors(), Number(s.number) || 1)
      } } }
    });
  }

  static async #create(){ await this.#createActors(1); }
  static async #createGroup(){ await this.#createActors(Math.max(1, Math.min(maxActors(), Number(this._state.number) || 1))); }

  static async #treasure(){
    if (!this._state.result) await this.constructor.#generate.call(this);
    await openTreasure(this._state.treasureType);
  }

  async #createActors(count){
    if (!this._state.result) await this.constructor.#generate.call(this);
    if (this._state.isPeople) { ui.notifications.warn(localize("peopleOnly")); return; }
    const result = await createMonsterActors({
      name: this._state.matchedName,
      entryId: this._state.entryId,
      candidateId: this._state.candidateId,
      number: this._state.number,
      count,
      rollHp: this._state.rollHp,
      placeTokens: this._state.placeTokens
    });
    if (result.error === "noPack") { ui.notifications.warn(localize("noPack")); return; }
    if (result.error) {
      this._state.candidates = (result.candidates ?? []).map(e => ({ _id: e._id, name: e.name }));
      this._state.candidateId = this._state.candidates[0]?._id ?? "";
      if (this._state.candidates.length) {
        this._state.text += `\n${localize("pickType", { name: this._state.matchedName, count: this._state.candidates.length })}`;
        ui.notifications.warn(localize("pickTypeWarn"));
      } else {
        const near = (result.candidates ?? []).map(e => e.name).join(", ") || "-";
        this._state.text += `\n${localize("noMatchDetail", { name: this._state.matchedName, names: near })}`;
        ui.notifications.warn(localize("noMatch"));
      }
      this.render({ force: true });
      return;
    }
    this._state.entryId = result.entry._id;
    this._state.candidates = [];
    this._state.candidateId = "";
    this._state.text += `\n${localize("created", { name: result.created.map(a => a.name).join(", ") })}`;
    this.render({ force: true });
    ui.notifications.info(localize("created", { name: result.created.map(a => a.name).join(", ") }));
  }
}

async function encounterExtras(doc, number, wilderness){
  const partyRoll = await rollDie("1d6");
  const monsterRoll = await rollDie("1d6");
  const surprise = `${localize("party")} ${partyRoll}${partyRoll <= 2 ? ` (${localize("surprised")})` : ""}, ${localize("monsters")} ${monsterRoll}${monsterRoll <= 2 ? ` (${localize("surprised")})` : ""}`;
  const reactionRoll = await rollDie("2d6");
  const reaction = `${reactionRoll} - ${reactionLabel(reactionRoll)}`;
  const surprised = partyRoll <= 2 || monsterRoll <= 2;
  const distanceRoll = await rollDie(surprised ? "1d4" : "2d6");
  const distance = `${distanceRoll * 10} ${wilderness ? localize("yards") : localize("feet")}`;
  const xpValue = Number(doc?.system?.xpValue) || 0;
  const xp = xpValue && number ? xpValue * number : 0;
  return { surprise, reaction, distance, morale: doc?.system?.morale ?? null, xp, candidates: [] };
}

export function registerMonsterGenerator(){
  game.becmiGenerators ??= {};
  game.becmiGenerators.monster = {
    open: (options = {}) => {
      const app = new BecmiMonsterGeneratorApp();
      if (options?.type) app._state.treasureType = String(options.type);
      return app.render({ force: true });
    },
    tables: ENCOUNTER_TABLES,
    create: (payload) => createMonsterActors(payload),
    handleChatAction: handleMonsterChatAction
  };
}

export function registerMonsterSettings(){
  game.settings.register(MODULE_ID, "maxActors", {
    name: "BECMI_MG.settings.maxActors", hint: "BECMI_MG.settings.maxActorsHint",
    scope: "world", config: true, type: Number, default: 20
  });
  game.settings.register(MODULE_ID, "whisperGm", {
    name: "BECMI_MG.settings.whisperGm", hint: "BECMI_MG.settings.whisperGmHint",
    scope: "world", config: true, type: Boolean, default: false
  });
  Hooks.once("ready", clearMonsterCache);
}
