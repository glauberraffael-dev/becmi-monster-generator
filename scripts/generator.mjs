import { ENCOUNTER_TABLES } from "./encounter-tables.mjs";

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;
function esc(v){ return String(v??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;","\"":"&quot;","'":"&#39;"}[c])); }

async function rollDie(formula){
  const RollCls = globalThis.Roll;
  if (RollCls) { const r = new RollCls(formula); await r.evaluate(); return r.total; }
  const m = String(formula).match(/(\d*)d(\d+)/i); const n=Number(m?.[1]||1), f=Number(m?.[2]||20); let t=0; for(let i=0;i<n;i++) t+=1+Math.floor(Math.random()*f); return t;
}

function pickResult(table, total){
  return table.results.find(r => total >= r.range[0] && total <= r.range[1]) || table.results[0];
}

function extractMonsterName(text){
  // "Goblin - 1d6" or "Clear, Grassland: Human; ..."
  const first = String(text).split(";")[0].trim();
  const part = first.includes(":") ? first.split(":").slice(1).join(":").trim() : first;
  return part.split(" - ")[0].replace(/\s*\([^)]*\)\s*/g," ").trim();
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
    this._state = { tableIndex:0, result:null, text:"", rollTotal:null, matchedName:"" };
  }

  async _prepareContext(){
    return {
      ...this._state,
      tables: ENCOUNTER_TABLES.map((t,i)=>({index:i, name:t.name, selected:i===Number(this._state.tableIndex)}))
    };
  }

  _onRender(context, options){
    super._onRender(context, options);
    for (const el of this.element.querySelectorAll("[name]")) {
      el.addEventListener("change", () => { this._state.tableIndex = Number(el.value); });
    }
  }

  static async #generate(){
    const table = ENCOUNTER_TABLES[Number(this._state.tableIndex)] || ENCOUNTER_TABLES[0];
    const total = await rollDie(table.formula);
    const result = pickResult(table, total);
    this._state.rollTotal = total;
    this._state.result = result;
    this._state.matchedName = extractMonsterName(result.text);
    this._state.text = `${table.name}\nRoll: ${total}\n${result.text}\nLikely monster: ${this._state.matchedName}`;
    this.render();
  }

  static async #post(){
    if (!this._state.result) await this.constructor.#generate.call(this);
    const table = ENCOUNTER_TABLES[Number(this._state.tableIndex)] || ENCOUNTER_TABLES[0];
    const content = `<div class="becmi-gen-card"><h3>${esc(game.i18n.localize("BECMI_MG.title"))}</h3><p><strong>${esc(table.name)}</strong></p><p>Roll: ${esc(this._state.rollTotal)}</p><p>${esc(this._state.result.text)}</p></div>`;
    await ChatMessage.create({content, speaker:ChatMessage.getSpeaker()});
  }

  static async #create(){
    if (!this._state.result) await this.constructor.#generate.call(this);
    const name = this._state.matchedName;
    const pack = game.packs?.get("becmi.monsters");
    let doc = null;
    if (pack) {
      const index = await pack.getIndex();
      const entry = index.find(e => String(e.name).toLowerCase() === name.toLowerCase()) || index.find(e => String(e.name).toLowerCase().includes(name.toLowerCase()));
      if (entry) doc = await pack.getDocument(entry._id);
    }
    if (!doc) { ui.notifications.warn(game.i18n.localize("BECMI_MG.noMatch")); return; }
    const data = doc.toObject();
    delete data._id;
    const created = await Actor.create(data);
    if (created) ui.notifications.info(game.i18n.format("BECMI_MG.created", {name: created.name}));
  }
}

export function registerMonsterGenerator(){
  game.becmiGenerators ??= {};
  game.becmiGenerators.monster = { open: () => new BecmiMonsterGeneratorApp().render(true), tables: ENCOUNTER_TABLES };
}

