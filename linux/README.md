# The real client on Linux without a monitor

These scripts start the real Minecraft Java 26.4 client with Fabric, Fabric API, MaLiLib, Litematica and the mod from this checkout, open a Creative world and save screenshots. The screen is virtual (Xvfb) and Mesa draws on the CPU, so no graphics card is needed. The client runs in offline mode with the name Tester. Tested on Ubuntu 24.04 arm64 with 4 cores and 15 GB of memory. The x64 path is written but not tested.

## From a fresh machine to a screenshot

Install [Bun](https://bun.sh) (its installer needs `curl` and `unzip`), then run this from the checkout.

```sh
sudo apt-get update
sudo apt-get install -y python3 xvfb xauth libegl1 libgl1-mesa-dri
bun install --no-save
bun linux/setup.ts
bun linux/shots.ts linux/example/cabin.ts linux/example/cameras.txt --out shots
```

`setup.ts` downloads JDK 25 (Adoptium), the game (Mojang), Fabric Loader (Fabric), the three mods (Modrinth) and, on arm64, the LWJGL natives (Maven Central) into `~/.mcai`, and checks each file against its published checksum. It needs about 1 GB of disk space. `shots.ts` builds the mod, starts the client and leaves it running for the next pictures.

## Pictures of a build

```sh
bun linux/shots.ts build.litematic cameras.txt --out shots
bun linux/shots.ts build.nbt cameras.txt --time midnight --wait 5
bun linux/shots.ts build.nbt cameras.txt --world ~/saves/MyWorld --at=-224,88,288
bun linux/shots.ts cameras.txt --world ~/saves/MyWorld
```

Each line of the camera file is `NAME X Y Z YAW PITCH` and becomes `NAME.png`, 1280 by 720, with the player interface hidden. X Y Z is where the eyes are, counted from the build's lowest corner. Without a build they are world coordinates. Yaw 0 looks south, 90 west, 180 north and 270 east. Pitch 90 looks straight down. See `example/cameras.txt`.

Each new build replaces the last one and puts back the blocks that were there. `--world` opens a copy, so the original save never changes. Open a save from an older Minecraft version in 26.4 once first, because the game asks before it upgrades a world.

`--wait` sets how long water and redstone run before the first picture. Particles and flames move, so two pictures of the same build differ in a few pixels. The game draws chests as presents from December 24 to 26.

## Trying a change to the mod

```sh
bun linux/client.ts start            # builds the mod and restarts the client with it
bun linux/client.ts send '{"do":"key","key":"key.keyboard.y"}'
bun linux/client.ts send '{"do":"shot","file":"/tmp/panel.png","interface":true,"ticks":20}'
bun linux/client.ts stop
```

This opens the mod's chat panel and saves a picture of it. `shots.ts` keeps using the running client, so run `client.ts start` again after changing the mod.

| Order | What it does |
| --- | --- |
| `{"do":"place","file":"/abs/build.nbt","x":0,"y":-60,"z":0}` | Places a structure file |
| `{"do":"shot","file":"/abs/a.png","x":0,"y":-55,"z":0,"yaw":0,"pitch":15}` | Moves the camera and saves a picture. Leave out the position to stay in place. `interface` keeps the interface and any open screen. `ticks` waits first. |
| `{"do":"command","command":"time set noon"}` | Runs a server command |
| `{"do":"key","key":"key.keyboard.y"}` | Presses a key that is bound in Controls |

For typing and clicking, install `xdotool` and point it at the virtual screen.

```sh
export $(tr '\0' '\n' < /proc/$(pgrep -f '[K]notClient' | tail -1)/environ | grep -E '^(DISPLAY|XAUTHORITY)=')
xdotool key y
xdotool type "Hello"
xdotool mousemove 111 667 click 1
```

## How it works

- `setup.ts` lays the files out like the Modrinth App, so `mod/build.py` works unchanged on both systems.
- `helper/` is a small Fabric mod for testing only. It reads orders from `~/.mcai/client/run/orders` and answers each one with a file. Before a picture it waits until all chunks in view have arrived and are drawn.
- `SDL_VIDEO_FORCE_EGL=1` is required. The game asks for an sRGB window, and Xvfb's own OpenGL (GLX) has none.
- The game refuses to use Vulkan drawn by the CPU, so the client uses OpenGL.
- The log is `~/.mcai/client/run/client.log`. Errors there about the narrator, OpenAL and `XDG_RUNTIME_DIR` are harmless. They mean the machine has no speech, sound card or desktop session.
