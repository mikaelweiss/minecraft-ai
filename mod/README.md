# Minecraft AI for Fabric 26.3

The client mod requires Fabric API, Litematica and MaLiLib. Sign in to Codex, Claude Code or Antigravity CLI on the same computer. The jar includes its own mcai runtime for Minecraft Java 26.3. You can keep a different mcai version on your PATH.

## In game

Press **Y** in a world. Change the binding in Controls under Miscellaneous. The provider button cycles through installed tools. Antigravity uses Gemini 4 Neon High.

1. Look at a farm or a building site. The default capture spans 25 × 21 × 25 blocks around the target. For an exact box, look at a corner, open the panel and click **Set A**. Press Esc, look at the opposite corner and use **Set B**. Both corners count. Keep the area loaded, at most 128 blocks per side, and at most 262,144 blocks in total.
2. Send a request. For example, “Measure this farm's output per hour, try improvements within the box, and give me a schematic of the best one.” Every request captures the current area. The first request prepares local game files and decompiles the server. Esc lets you keep playing. The game does not pause with this panel open.
3. Click **Preview** to load the generated Litematica hologram. The preview checks rotations and nearby positions for conflicts. An explicit selection constrains the fit. **Hide** removes the preview. Ask for revisions and preview again. The mod never pastes the schematic into the save.

## Optional world copy

In single-player, click **Copy**, then **Confirm**. Minecraft saves the world and the mod copies the save into the workspace. Allow enough free space for the snapshot and a temporary working copy. Saving and copying can briefly freeze play. Each snapshot stays on disk until you remove it. Copy again to refresh the snapshot after changing the world.

Ask the agent to use the world copy for an experiment. The simulator loads a fresh duplicate at the original coordinates and dimension using the vanilla 26.3 server. It force-loads the selected chunks. Players, client mods and modded server behavior are absent. Player-dependent farms can behave differently. A region-only experiment uses a flat test world and omits surrounding terrain, scheduled ticks and biome context. Multiplayer captures are limited to what the client can see.

## From a terminal

**Folder** opens the workspace for this save and dimension. The instance's `minecraft-ai/current.txt` also contains its path. Open your coding agent there, or run these commands there while Minecraft is unpaused.

```sh
./mcai game capture
./mcai game status
./mcai inspect area.nbt
./mcai build build.ts
./mcai game preview
./mcai game hide
```

For a specific placement, write `out/placement.json` alongside `out/build.litematic`. Use integer x, y and z for the minimum corner after clockwise rotation by 0, 90, 180 or 270 degrees.

```json
{"x":120,"y":64,"z":-20,"rotation":90}
```

For Java tests, see `./mcai experiment --help`. Use `--build area.nbt` to place the region in a test world or `--world "$(cat snapshot.txt)"` to load the most recent full snapshot. The snapshot's `mcai.json` defines the origin and bounds.

## Data and permissions

The workspace stores chat history, builds, the latest capture and any snapshots locally. The selected CLI receives your prompt, recent conversation and coordinates. It can read the workspace, including inventory contents and any snapshots, and send data to its provider. The CLI can execute generated code under its permissions. Treat these sessions as trusted coding sessions. The mod uses local files for controls and opens no network listener.

## Build and test on macOS

Use the Modrinth Main profile with Fabric Loader 0.20.1, Fabric API, Litematica 0.29.2 and MaLiLib 0.30.3. Install Bun, JDK 25 and Python 3. From the checkout run `bun install` then `python3 mod/build.py`. Copy `out/mod/minecraft-ai-26.3.jar` into the profile's mods folder and restart the game. Set `MODRINTH_HOME` or `MCAI_PROFILE` for another install location or profile.

`python3 mod/test.py` opens an isolated offline test client with a generated save and a stand-in CLI. Add `--profile-mods` to include the profile's other mods. Test files stay in `out/mod`.
