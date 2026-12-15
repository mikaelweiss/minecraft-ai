import { existsSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";

export const help = `./mcai game ACTION [ARGS]
status | block X Y Z | inventory X Y Z (single-player)
find BLOCK_ID [OFFSET] searches loaded chunks. region X Y Z X2 Y2 Z2 [OFFSET] returns counts and non-air blocks. Pages contain up to 512 matches.
heightmap X Z WIDTH DEPTH [STEP] returns surface Y rows, null where unloaded.
capture [RADIUS | X Y Z X2 Y2 Z2] writes area.nbt and capture.json for simulation.
snapshot [RADIUS | X Y Z X2 Y2 Z2] saves a full single-player copy. Only on explicit player request. Can pause play.
mark NAME [X Y Z [DIMENSION]] saves a point. guide NAME displays it. guide without a name clears guidance.
schematics lists all Litematica placements by ID and this chat's saved plans. library lists files.
load FILE X Y Z [ROTATION] loads a library placement at its origin.
update ID_OR_FILE revises a schematic in place from out/build.litematic. Use a placement ID or relative library path.
For edits, build the draft and call update directly. It saves and refreshes linked placements with one approval.
save --new "Descriptive name" creates a separate schematic. Only for a new design or an explicitly requested copy.
Never replace an existing design with save, preview, hide or unload, even if update fails or is canceled.
preview [X Y Z [ROTATION]] adds out/build.litematic at its minimum corner or fits it near the original target.
move ID DX DY DZ | rotate ID DEGREES | hide ID | show ID | unload ID
place requests the latest enabled preview from this chat in empty space in private Creative.
Placement changes wait for in-chat permission unless bypass is enabled.
Use absolute XYZ, dimension IDs and clockwise multiples of 90 degrees. Results are JSON.
In TypeScript import {game} from "./world" and await game("block", x, y, z).`;

export async function game(action: string, ...args: (string | number)[]) {
  if (action === "help") return help;
  const id = crypto.randomUUID();
  const request = "requests/" + id;
  const response = "responses/" + id + ".json";
  writeFileSync(request + ".tmp", JSON.stringify({ action, args: args.map(String), id, time: Date.now() }));
  renameSync(request + ".tmp", request + ".json");
  const permission = ["update", "preview", "load", "show", "hide", "move", "rotate", "unload", "place"].includes(action);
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
