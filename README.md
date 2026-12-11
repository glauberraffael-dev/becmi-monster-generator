# becmi-monster-generator

Random encounter generator for the BECMI (Rules Cyclopedia) system on Foundry VTT.

## Install

Manifest URL:

`https://raw.githubusercontent.com/glauberraffael-dev/becmi-monster-generator/main/module.json`

Requires the **BECMI** system (`becmi`) 0.1.54 or newer.

## Use

1. Enable the module under **Manage Modules**.
2. Open the **BECMI Generators** group in the scene controls and press **BECMI Monster Generator**.
3. Pick a dungeon level or a wilderness terrain, press **Generate Encounter**, then **Post to Chat**, **Create Actor** or **Create Group**.

### What a roll includes

- Every Rules Cyclopedia encounter table, including the wilderness tables and subtables 1-11 (animals, humanoids, flyers, swimmers, dragons, insects, undead, unusual, castles and cities).
- **Number appearing**, taken from the table or from the stat block when the table leaves it open.
- **Surprise** (1d6 per side), **reaction** (Monster Reactions 2d6), **distance** and **morale**.
- **XP** for the whole group (monster XP value x number appearing).
- **Treasure type** from the stat block, with a **Roll Treasure** button that opens the BECMI Treasure Generator already set to that type.

The *appearing* roll is stored in the created actor's **appearing** field. When a row is generic ("Dragon", "NPC Party"), the module lists the closest compendium entries so you choose the stat block before creating the actor.

**Create Group** creates one actor per creature (up to the configured limit) and can place their tokens at the centre of the scene. Hit points can be rolled from each monster's Hit Dice.

## Settings

- **Maximum actors per group** - cap when creating a whole encounter.
- **Whisper chat cards to the GM** - keep generated encounters private.

## Update

Use **Add-on Modules > Update**, or reinstall from the manifest URL above.

## License

MIT
