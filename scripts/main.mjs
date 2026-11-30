import { registerMonsterGenerator } from "./generator.mjs";
Hooks.once("init", () => { registerMonsterGenerator(); console.log("BECMI Monster Generator | init"); });
