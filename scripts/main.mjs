import { registerMonsterGenerator } from "./generator.mjs";

function addGeneratorControl(name, title, icon, open) {
  Hooks.on("getSceneControlButtons", (controls) => {
    const tool = { name, title, icon, button: true, visible: true, onChange: open, onClick: open };
    if (Array.isArray(controls)) {
      let group = controls.find((c) => c.name === "becmi-generators");
      if (!group) {
        group = { name: "becmi-generators", title: "BECMI Generators", icon: "fas fa-dice-d20", layer: "controls", tools: [] };
        controls.push(group);
      }
      if (!group.tools.some((t) => t.name === name)) group.tools.push(tool);
      return;
    }
    controls["becmi-generators"] ??= { name: "becmi-generators", title: "BECMI Generators", icon: "fas fa-dice-d20", order: Object.keys(controls).length, tools: {} };
    controls["becmi-generators"].tools[name] = tool;
  });
}

Hooks.once("init", () => {
  registerMonsterGenerator();
  addGeneratorControl("monster", "BECMI Monster Generator", "fas fa-dragon", () => game.becmiGenerators?.monster?.open());
  console.log("BECMI Monster Generator | init");
});
