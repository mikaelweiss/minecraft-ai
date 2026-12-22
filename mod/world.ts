import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";

export const help = `./mcai game ACTION [ARGS]
IPC bridge to the running Minecraft client. Results are JSON (or plain strings for status replies).
Coordinates are absolute world XYZ integers unless noted; dimensions are namespaced IDs (e.g. minecraft:overworld); rotations are clockwise multiples of 90 degrees (0, 90, 180, 270).
In TypeScript: import { game } from "./world"; await game("block", x, y, z).

World inspection (reads live loaded chunks; queries other than status and inventory player require the player to remain in the request's original dimension):
- status
  Reads live player, world, and server state.
  Returns: { dimension, timeOfDay?, day?, gameTime, player, facing, target, mode, difficulty, hardcore?, mayBuild, singleplayer, multiplayer, canBuild, viewDistance, simulationDistance, server?: { brand?, version?, protocol?, ip?, name?, motd?, lan?, realm? }, guide, highlights, schematics, snapshot? }.
- block X Y Z
  Reads one loaded block at (X, Y, Z).
  Returns: { pos, id, states }.
- inventory player
  Reads the player's own inventory on any server (works in multiplayer and across dimensions).
  Returns: { selectedSlot, hotbar: [{ slot, id, count, durability?, maxDurability?, enchantments? }], main: [...], armor: { head?, chest?, legs?, feet? }, offhand? }. Empty slots are omitted; slot is 0-8 in hotbar and 9-35 in main; durability is remaining uses; enchantments maps enchantment ID to level (including stored enchantments on books).
- inventory X Y Z
  Reads item counts in a container block at (X, Y, Z). Reads live contents in single-player (refuses unopened loot containers); in multiplayer falls back to the last remembered contents from when the player opened that container (persisted per server across chats, works even when unloaded).
  Returns: { [itemId]: count } in single-player, or { remembered: true, server, dimension, block, positions, seenAt, ageSeconds, items } in multiplayer.
- containers [RADIUS]
  Lists remembered block containers (chests, double chests, barrels, hoppers, dispensers, droppers, shulker boxes, furnaces, blast furnaces, smokers, crafters) opened by the player in the current dimension within RADIUS blocks (default 64), sorted nearest first. Useful for checking available materials on servers.
  Returns: { server, dimension, center, radius, total, truncated?, totals, containers: [{ block, positions, distance, seenAt, ageSeconds, items }] }. Up to 256 nearest containers (truncated: true when capped); totals sums item counts across all matches.
- find BLOCK_ID [OFFSET]
  Scans all loaded chunks for non-air BLOCK_ID (minecraft: prefix optional). Paginated in pages of 512.
  Returns: { block, positions, total, offset, chunks, unloaded }.
- region X Y Z X2 Y2 Z2 [OFFSET]
  Reads all non-air blocks in the inclusive loaded box (up to 262,144 positions). Paginated in pages of 512.
  Returns: { counts, blocks, total, offset }.
- heightmap X Z WIDTH DEPTH [STEP]
  Samples WORLD_SURFACE Y values on a WIDTH x DEPTH grid starting at (X, Z) with spacing STEP (default 1; WIDTH * DEPTH <= 65,536).
  Returns: { surfaceY, step } with null for unloaded chunks.
- entities [RADIUS] [TYPE]
  Lists client-tracked entities within RADIUS blocks of the player (default 32, max 512), optionally filtered by entity type ID (minecraft: prefix optional; TYPE may be passed alone). Limited to entities synced by the server within tracking range.
  Returns: { radius, type?, total, truncated?, counts, entities: [{ type, pos, customName?, name?, baby?, health?, maxHealth?, profession?, level?, villagerType?, item?, count? }] }. Up to 128 nearest entries (truncated: true when capped); counts covers all matches; name is set for players; baby is true for baby mobs; health/maxHealth are for living entities (excluding armor stands); profession/level/villagerType are for villagers and zombie villagers; item/count are for dropped items.

Captures & snapshots:
- capture [RADIUS | X Y Z X2 Y2 Z2]
  Captures loaded blocks and entities in a box (radius 1-31 around player, default 12, or explicit corners up to 262,144 positions) to area.nbt and capture.json for offline inspection or ./mcai experiment --build area.nbt.
  Returns: capture context JSON.
- snapshot [RADIUS | X Y Z X2 Y2 Z2]
  Flushes and copies the entire single-player world save into copies/world-* alongside area.nbt, capture.json, snapshot.txt, and <snapshot>/mcai.json for ./mcai experiment --world <snapshot>.
  Pauses the game while flushing and copying the save. Requires single-player and in-chat confirmation (unless bypass is enabled).
  Returns: capture context JSON with the relative snapshot path.

Marks & HUD guide:
- mark NAME [X Y Z [DIMENSION]] [--note "TEXT"]
  Saves a named coordinate in guide.json (persists across dimensions and messages). Defaults to the player's current position and dimension. TEXT is shown under the name on the guide card (two short lines fit), such as what to do there.
  Returns: { marks, active }.
- guide [NAME]
  Shows a card above the player's hotbar: the mark's name (floor1_dispensers reads as "Floor 1 dispensers"), an arrow that turns toward it, distance, height difference and note. While the player is in another dimension it names the mark's dimension instead of pointing. Or clears the active guide when NAME is omitted.
  Returns: { marks, active }.

Highlights:
- highlight NAME X Y Z [X2 Y2 Z2] [COLOR] [LABEL]
  Draws a named box around one block or an inclusive region in the current dimension, visible through walls, with an optional floating LABEL. Reusing NAME replaces its box. COLOR is a name (red, orange, gold, yellow, lime, green, cyan, blue, purple, pink, white) or #RRGGBB (default cyan). Saved in highlights.json and shown while this chat is selected.
  Returns: { [name]: { dimension, min, max, color, label? } }.
- highlight clear [NAME]
  Removes one highlight, or all of this chat's highlights when NAME is omitted.
  Returns: the remaining highlights.
- highlight
  Lists this chat's highlights.

Schematics & Litematica placements (reversible placement actions apply immediately and are logged in history.json; place requires in-chat confirmation and pauses up to 10 minutes unless bypass is enabled):
- schematics
  Lists all loaded Litematica placements (with UUIDs, origins, rotations, mirror, locked/enabled state, region count), loaded schematic files, and saved placement plans across open chats.
  Returns: { loaded, schematics, saved }.
- library
  Lists all .litematic files in the Litematica schematics directory.
  Returns: sorted array of relative .litematic paths.
- save [--new] NAME
  Saves out/build.litematic as <library>/Minecraft AI/<NAME>.litematic and records out/saved.json. Rejects generic names, path separators, and names already in the library; requires --new when any placement, saved plan, or out/saved.json exists; refuses fallback saves after a failed update in the same turn. When a reply finishes after save with no subsequent preview, update, hide, unload, or gallery, the mod loads a preview automatically.
  Returns: relative library path string.
- update ID_OR_FILE
  Backs up the existing library schematic (and matching workspace preview copies) into history/backups/, replaces them in place from out/build.litematic while preserving metadata name, and reloads all linked Litematica placements. ID_OR_FILE is a placement UUID from schematics or a relative path from library. Requires matching region names, unlocked placements, and no unsaved Litematica edits; recorded in history.json.
  Returns: status string.
- preview [X Y Z [ROTATION]]
  Loads out/build.litematic (matching out/saved.json, single-region, zero-based, up to 262,144 blocks) as a Litematica placement. Places its post-rotation minimum corner at X Y Z with clockwise ROTATION, or reads out/placement.json ({"x":0,"y":64,"z":0,"rotation":0}), or auto-fits near the request's target block; recorded in history.json.
  Returns: status string with origin, rotation, conflict count, and placement UUID.
- load FILE X Y Z [ROTATION]
  Loads a library .litematic FILE at origin (X, Y, Z) with clockwise ROTATION (default 0); recorded in history.json.
  Returns: new placement UUID string.
- gallery FILE...
  Loads workspace or library .litematic files as Litematica placements in a row beside the player with a 4-block gap, each named "Option N: <name>", so the player can walk among them to compare options. Replaces any active gallery in this chat; recorded in history.json.
  Returns: { direction, gap, options: [{ option, id, name, file, origin, min, size }] }.
- gallery pick N
  Keeps option N from this chat's active gallery and unloads its other loaded options; recorded in history.json.
  Returns: { kept: { option, id, name, origin }, unloaded }.
- gallery clear
  Unloads all loaded placements from this chat's active gallery; recorded in history.json.
  Returns: { unloaded }.
- move ID DX DY DZ
  Shifts unlocked placement ID by relative integer offset (DX, DY, DZ); recorded in history.json.
  Returns: status string.
- rotate ID DEGREES
  Rotates unlocked placement ID clockwise by DEGREES (multiple of 90, added to current rotation); recorded in history.json.
  Returns: status string.
- hide [ID] | show [ID]
  Disables or enables unlocked placement ID (defaults to this chat's latest preview; show can restore a hidden saved plan in the current dimension); recorded in history.json.
  Returns: status string.
- unload [ID]
  Removes unlocked placement ID (defaults to this chat's latest preview) from Litematica (and unloads its schematic if no other placements remain); recorded in history.json.
  Returns: status string.
- history
  Lists this chat's recorded placement and schematic actions from history.json (oldest first).
  Returns: { entries: [{ id, time, action, subAction?, label, dimension?, undone, placementId?, name? }] }.
- undo
  Reverses the latest not-yet-undone entry in history.json (unloads loaded previews/schematics, restores unloaded or gallery placements, reverts moves/rotations/visibility, or restores backed-up files from update and reloads linked placements). Refuses with an error if the target no longer exists, is locked, or changed in a way that makes reversal unsafe.
  Returns: { id, action, label, message }.
- place
  Places real blocks for this chat's latest enabled preview into empty (air) loaded space. Requires canBuild (private single-player Creative, not open to LAN) and in-chat confirmation (unless bypass is enabled). Rolls back atomically on conflict; undoable from the chat panel.
  Returns: status string with placed block count.`;

export async function game(action: string, ...args: (string | number)[]) {
  if (action === "help") return help;
  const id = crypto.randomUUID();
  const request = "requests/" + id;
  const response = "responses/" + id + ".json";
  writeFileSync(request + ".tmp", JSON.stringify({ action, args: args.map(String), id, time: Date.now() }));
  renameSync(request + ".tmp", request + ".json");
  const permission = ["snapshot", "place"].includes(action);
  const end = Date.now() + (permission ? 600000 : 60000);
  while (!existsSync(response)) {
    if (Date.now() > end) {
      if (existsSync(request + ".json")) unlinkSync(request + ".json");
      throw new Error("No response. Check that this world is open and unpaused.");
    }
    await Bun.sleep(50);
  }
  const result = JSON.parse(readFileSync(response, "utf8"));
  unlinkSync(response);
  if (!result.ok) throw new Error(result.message);
  try { return JSON.parse(result.message); } catch { return result.message; }
}
