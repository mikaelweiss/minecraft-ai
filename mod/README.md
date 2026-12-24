# Minecraft AI for Fabric 26.3 and 26.4

The client mod requires Fabric API, Litematica and MaLiLib. Sign in to Codex, Claude Code or Antigravity CLI on the same computer. The jar includes its own mcai runtime for the game's Minecraft version. You can keep a different mcai version on your PATH.

## In game

Press **Y** in a world. Change the key in Controls under Miscellaneous.

Choose **Tool**, **Model** and **Effort**. The first message locks the tool for that chat. You can change the model and effort between requests. Each tool remembers its settings.

**Enter** sends. **Shift+Enter** adds a line. Paste paragraphs directly into the message box. Scroll over the conversation, drag its scrollbar or use Page Up and Page Down. The input and chat list scroll separately.

Use **New Chat** to run another request in parallel. Each chat has its own files, draft, coordinates and Stop button. Select a chat in the sidebar to switch. Use **Rename** to keep your own title. **Archive** leaves placements alone. Open a conversation under **Archived** to read it or select **Unarchive** to continue.

Press Esc to keep playing. Minecraft chat shows up to 240 characters of a background reply. Open the conversation for the full reply. Work continues when you switch chats or dimensions. Disconnecting stops running processes. Reopen the world to resume saved conversations and see saved holograms when their chunks load.

## Working in the world

- Aim at a block and ask for a build. Each request records your position, dimension and target. The AI can search loaded chunks and inspect terrain or individual blocks as needed.
- Ask the AI to remember a named point and guide you there. **Guide** selects a destination. A card above the hotbar shows an arrow toward it, the distance and the height difference. In another dimension, it tells you which one to go to. Use separate points for each side of a portal and for the Nether roof.
- Ask the AI to point something out. It can draw colored boxes with labels around blocks or regions, visible through walls. They stay until you ask the AI to clear them and show only while that chat is selected.
- Open **Schematics** in the sidebar. Click a folder or **Open** to browse it. Search includes subfolders. Click the path to go back. The icon beside **Done** switches between previews and columns.
- Drag files or folders onto a folder, a parent column or the path above the grid. Right-click for **Rename** and **Move**. Unload linked Litematica files before moving them or their folders.
- **Loaded** lists placements in the current dimension. Select one to move, rotate, disable or unload it. **Unload** preserves the file. If a file has multiple placements, choose one by its coordinates and ID.
- AI requests to update a schematic, load, unload, enable, disable, move or rotate a placement or place blocks wait for **Confirm** in the requesting chat. An exclamation point marks a waiting chat. **Cancel** declines that action. The gear beside **New Chat** opens **Settings**. **Bypass permissions** skips these prompts across chats and worlds in this instance. It defaults to off. Minecraft game rules and Litematica locks still apply.
- In private single-player Creative, ask the AI to place its latest enabled build into air. **Undo** applies to edits in this chat and dimension during this connection. Undo checks block types and refuses filled containers. It cannot reverse fluid spread or other secondary effects. Direct placement uses block states only. Entities and block entity data require separate handling.
- Survival and remote servers use holograms. A remote server controls which blocks and entities the client receives. `inventory player` works on any server; in multiplayer, the mod also remembers block container contents when you open them so `inventory X Y Z` and `containers` can report what was last seen.

Codex lists models from its local cache. Claude Code uses model aliases. Antigravity queries its CLI for available models and defaults to Gemini 4 Neon High. Select **CLI Default** to let the tool choose.

## Optional world copy

In single-player, request a full world copy in chat or run `./mcai game snapshot` in the chat workspace. Minecraft saves the world and the mod copies the save into the workspace. Allow enough free space for the snapshot and a temporary working copy. Saving and copying can briefly freeze play. Each snapshot stays on disk until you remove it. Copy again to refresh the snapshot after changing the world.

Ask the agent to use the world copy for an experiment. The simulator loads a fresh duplicate at the original coordinates and dimension using the vanilla server for the game's version. It force-loads the selected chunks. Players, client mods and modded server behavior are absent. Player-dependent farms can behave differently. A region-only experiment uses a flat test world and omits surrounding terrain, scheduled ticks and biome context. Multiplayer captures are limited to what the client can see.

## From a terminal

The instance’s `minecraft-ai/current.txt` contains the active chat’s workspace path. Open your coding agent there, or run these commands there while Minecraft is unpaused. Keep that chat selected for terminal requests.

```sh
./mcai game help
./mcai game status
./mcai game find sugar_cane
./mcai game capture
./mcai inspect area.nbt
./mcai build build.ts --out out
./mcai game save --new "Overflow Item Sorter"
./mcai game preview
./mcai game schematics
```

To revise a schematic, build the draft in `out/` and run `./mcai game update ID` with the placement ID from `./mcai game schematics`. You can also pass a library path. One confirmation replaces the file and refreshes linked placements in place. A locked placement or unsaved Litematica edits block the update.

Use `save --new` only for a new design or a separate copy. The mod writes the schematic to `schematics/Minecraft AI/`. If a name is taken anywhere in the library, choose another descriptive name.

For programmable queries, import `{ game }` from `"./world"` in a workspace TypeScript file and call `await game("find", "sugar_cane")`. Use `bun` to run the file. The first page includes the total count. Pass an offset to read more matches. Only an explicit capture writes `area.nbt` and `capture.json`. Capture and region queries accept up to 262,144 block positions per request. The generated preview fitter accepts a single zero-based region of that volume. Loaded chunk search works across the client’s loaded chunks.

For a specific placement, write `out/placement.json` alongside `out/build.litematic`. Use integer x, y and z for the minimum corner after clockwise rotation by 0, 90, 180 or 270 degrees.

```json
{"x":120,"y":64,"z":-20,"rotation":90}
```

For Java tests, see `./mcai experiment --help`. Use `--build area.nbt` to place the region in a test world or `--world "$(cat snapshot.txt)"` to load the most recent full snapshot. The snapshot's `mcai.json` defines the origin and bounds.

## Data and permissions

The workspace stores chat history, builds, the latest capture and any snapshots locally. The selected CLI receives your prompt, recent conversation, coordinates, guide points and placement metadata. Long prompts can be stored in .mcai-request.txt for the tool to read. It can read the workspace, including inventory contents and any snapshots, and the whole Minecraft instance folder, including mods, config, logs, saves and the Litematica library, and send data to its provider. The instance folder is read-only for the AI. Claude Code and Codex enforce this. Antigravity follows the instruction but its sandbox does not enforce it. The CLI can execute generated code under its permissions. Treat these sessions as trusted coding sessions. The mod uses local files for controls and opens no network listener.

## Build on macOS

Install Fabric Loader 0.20.1 for the target Minecraft version in the Modrinth App, and Fabric API, Litematica and MaLiLib for that version in any profile. Install Bun, JDK 25 and Python 3. From the checkout run `bun install` then `python3 mod/build.py 26.4` or `python3 mod/build.py 26.3`. Copy `out/mod/minecraft-ai-<version>.jar` into the profile's mods folder and restart the game. Set `MODRINTH_HOME` for another install location.

On Linux, run `bun install`, `bun linux/setup.ts` and `python3 mod/build.py 26.4`. The [Linux scripts](../linux/README.md) also start the client without a monitor and take screenshots.

Sources are in their 26.4 form. Code that differs in 26.3 sits behind Stonecutter-style `//? if` comments, which `mod/chisel.py` resolves before javac runs. `McaiScreen` holds the screen calls that differ.
