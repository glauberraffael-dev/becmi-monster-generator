# becmi-monster-generator

Random encounter generator for the BECMI (Rules Cyclopedia) system on Foundry VTT.

## Install

Manifest URL:

`https://raw.githubusercontent.com/glauberraffael-dev/becmi-monster-generator/main/module.json`

Requires the **BECMI** system (`becmi`) 0.1.54 or newer.

## Use

1. Enable the module under **Manage Modules**.
2. Open the **BECMI Generators** group in the scene controls and press **BECMI Monster Generator**.
3. Pick an encounter table, press **Generate Encounter**, then **Post to Chat** or **Create Actor from Compendium**.

The *Number appearing* roll is read from the table (for example `2d6`) and stored in the created actor's **appearing** field. When a row is generic ("Dragon", "NPC Party"), the module lists the closest compendium entries so you pick the stat block before creating the actor.

## Update

Use **Add-on Modules > Update**, or reinstall from the manifest URL above.

## License

MIT
