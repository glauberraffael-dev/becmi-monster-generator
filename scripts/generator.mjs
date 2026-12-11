import { ENCOUNTER_TABLES } from "./encounter-tables.mjs";
import { extractMonsterName, parseQuantity, nameVariants, matchEntry, candidatesFor, suggestionsFor } from "./monster-match.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
function esc(v){ return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }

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

class BecmiMonsterGeneratorApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id:"becmi-monster-generator",
    classes:["becmi-gen-app"],
    window:{ title:"BECMI_MG.title", resizable:true },
    position:{ width:700, height:"auto" },
    actions:{ generate: BecmiMonsterGeneratorApp.#generate, post: BecmiMonsterGeneratorApp.#post, create: BecmiMonsterGeneratorApp.#create }
  };
  static PARTS = { main:{ template:"modules/becmi-monster-generator/templates/generator.hbs" } };

  constructor(options={}){
    super(options);
    this._state = { tableIndex:0, result:null, text:"", rollTotal:null, matchedName:"", number:null, quantityLabel:"", candidates:[], candidateId:"" };
  }

  async _prepareContext(){
    return {
      ...this._state,
      tables: ENCOUNTER_TABLES.map((t,i)=>({index:i, name:t.name, selected:i===Number(this._state.tableIndex)})),
      candidateOptions: this._state.candidates.map(c => ({...c, selected: c._id === this._state.candidateId}))
    };
  }

  _onRender(context, options){
    super._onRender(context, options);
    for (const el of this.element.querySelectorAll("[name]")) {
      el.addEventListener("change", () => {
        if (el.name === "candidate") this._state.candidateId = el.value;
        if (el.name === "table") this._state.tableIndex = Number(el.value);
      });
    }
  }

  static async #generate(){
    const table = ENCOUNTER_TABLES[Number(this._state.tableIndex)] || ENCOUNTER_TABLES[0];
    const total = await rollDie(table.formula);
    const result = pickResult(table, total);
    const quantity = parseQuantity(result.text);
    let number = null;
    if (quantity?.formula) number = await rollDie(quantity.formula);
    else if (quantity?.fixed != null) number = quantity.fixed;

    this._state.rollTotal = total;
    this._state.result = result;
    this._state.number = number;
    this._state.quantityLabel = number != null
      ? `${number}${quantity.formula ? ` (${quantity.formula})` : ""}`
      : (quantity?.label ?? "");
    this._state.matchedName = extractMonsterName(result.text);
    this._state.candidates = [];
    this._state.candidateId = "";

    const lines = [table.name, `Roll: ${total}`, result.text];
    if (this._state.quantityLabel) lines.push(`${game.i18n.localize("BECMI_MG.appearing")}: ${this._state.quantityLabel}`);
    lines.push(`${game.i18n.localize("BECMI_MG.likely")}: ${this._state.matchedName}`);
    this._state.text = lines.join("\n");
    this.render({ force: true });
  }

  static async #post(){
    if (!this._state.result) await this.constructor.#generate.call(this);
    const table = ENCOUNTER_TABLES[Number(this._state.tableIndex)] || ENCOUNTER_TABLES[0];
    const appearing = this._state.quantityLabel
      ? `<p><strong>${esc(game.i18n.localize("BECMI_MG.appearing"))}</strong>: ${esc(this._state.quantityLabel)}</p>` : "";
    const content = `<div class="becmi-gen-card"><h3>${esc(game.i18n.localize("BECMI_MG.title"))}</h3><p><strong>${esc(table.name)}</strong></p><p>Roll: ${esc(this._state.rollTotal)}</p><p>${esc(this._state.result.text)}</p>${appearing}</div>`;
    await ChatMessage.create({content, speaker:ChatMessage.getSpeaker()});
  }

  static async #create(){
    if (!this._state.result) await this.constructor.#generate.call(this);
    const name = this._state.matchedName;
    const pack = game.packs?.get("becmi.monsters");
    if (!pack) { ui.notifications.warn(game.i18n.localize("BECMI_MG.noMatch")); return; }

    const entries = [...await pack.getIndex()];
    const variants = nameVariants(name);
    let entry = this._state.candidateId ? entries.find(e => e._id === this._state.candidateId) : null;
    entry ??= matchEntry(entries, variants);

    if (!entry) {
      const options = candidatesFor(entries, variants);
      this._state.candidates = options.map(e => ({ _id: e._id, name: e.name }));
      this._state.candidateId = this._state.candidates[0]?._id ?? "";
      if (this._state.candidates.length) {
        this._state.text += `\n${game.i18n.format("BECMI_MG.pickType", { name, count: this._state.candidates.length })}`;
        ui.notifications.warn(game.i18n.localize("BECMI_MG.pickTypeWarn"));
      } else {
        const near = suggestionsFor(entries, variants);
        this._state.text += `\n${game.i18n.format("BECMI_MG.noMatchDetail", { name, names: near.join(", ") || "-" })}`;
        ui.notifications.warn(game.i18n.localize("BECMI_MG.noMatch"));
      }
      this.render({ force: true });
      return;
    }

    const doc = await pack.getDocument(entry._id);
    if (!doc) { ui.notifications.warn(game.i18n.localize("BECMI_MG.noMatch")); return; }
    const data = doc.toObject();
    delete data._id;
    delete data._stats;
    delete data.ownership;
    data.folder = null;
    if (this._state.number != null) data.system = { ...data.system, appearing: String(this._state.number) };
    const created = await Actor.create(data);
    if (created) {
      this._state.candidates = [];
      this._state.candidateId = "";
      ui.notifications.info(game.i18n.format("BECMI_MG.created", {name: created.name}));
    }
  }
}

export function registerMonsterGenerator(){
  game.becmiGenerators ??= {};
  game.becmiGenerators.monster = { open: () => new BecmiMonsterGeneratorApp().render({ force: true }), tables: ENCOUNTER_TABLES };
}
