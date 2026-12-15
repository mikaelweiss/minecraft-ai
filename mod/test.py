import json
import os
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

from chisel import chisel

root = Path(__file__).resolve().parents[1]
mod = root / "mod"
out = root / "out/mod"
app = Path(os.getenv("MODRINTH_HOME", Path.home() / "Library/Application Support/ModrinthApp"))
source = app / "profiles" / os.getenv("MCAI_PROFILE", "Main") / "mods"
minecraft = next((arg for arg in sys.argv[1:] if re.fullmatch(r"\d+(\.\d+)+", arg)), "26.4")
launcher = app / "meta/versions" / f"{minecraft}-0.20.1"
asset_index = json.loads((launcher / f"{minecraft}-0.20.1.json").read_text())["assetIndex"]["id"]
with zipfile.ZipFile(launcher / f"{minecraft}-0.20.1.jar") as client:
    world_version = json.loads(client.read("version.json"))["world_version"]
subprocess.run([sys.executable, mod / "build.py", minecraft], check=True)
game = Path(tempfile.mkdtemp(prefix="test-", dir=out))
mods = game / "mods"
mods.mkdir()
if "--profile-mods" in sys.argv:
    for jar in source.glob("*.jar"):
        if not jar.name.startswith("minecraft-ai-"):
            shutil.copy(jar, mods)
else:
    for pattern in [f"fabric-api-*+{minecraft}.jar", f"malilib-fabric-{minecraft}-*.jar", f"litematica-fabric-{minecraft}-*.jar"]:
        shutil.copy(max((app / "profiles").glob("*/mods/" + pattern), key=lambda f: f.stat().st_mtime), mods)
shutil.copy(out / f"minecraft-ai-{minecraft}.jar", mods)
cp = (out / "client.cp").read_text()
test = game / "classes"
test.mkdir()
smoke = game / "Smoke.java"
smoke.write_text(chisel((mod / "test/Smoke.java").read_text(), minecraft, "Smoke.java"))
subprocess.run(["javac", "-proc:none", "-d", test, "-cp", cp + ":" + str(out / "classes-mod") +
                ":" + str(out / "META-INF/jars/*") + ":" + str(mods / "*"),
                smoke], check=True)
with zipfile.ZipFile(mods / "smoke.jar", "w") as jar:
    for item in test.rglob("*.class"):
        jar.write(item, item.relative_to(test))
    jar.writestr("fabric.mod.json", json.dumps(dict(schemaVersion=1, id="mcai_smoke", version="1.0.0",
                environment="client", entrypoints={"client": ["dev.mcai.Smoke"]})))
fake = game / "fake-tools"
fake.mkdir()
launcher_home = game / "Library/Application Support/ModrinthApp/instance-data/home"
launcher_home.mkdir(parents=True)
local = game / ".local/bin"
local.mkdir(parents=True)
(game / ".codex").mkdir()
(game / ".codex/models_cache.json").write_text(json.dumps({"models": [
    dict(slug="test-model", visibility="list", display_name="Test Model",
         supported_reasoning_levels=[dict(effort="high"), dict(effort="low")])
]}))
for tool in ["codex", "claude", "agy"]:
    exe = (local if tool == "claude" else fake) / tool
    exe.write_text(r"""#!/bin/sh
set -eu
test "$HOME" = "$MCAI_TEST_HOME"
case "$0" in
  */agy)
    if [ "$1" = --output-format ]; then
        printf '%s\n' '{"response":"gemini-4-neon-high\tGemini 4 Neon (High)\ngemini-4-neon-low\tGemini 4 Neon (Low)"}'
        exit
    fi
    if [ "$2" = gemini-4-neon-high ] && [ -n "${MCAI_LIVE:-}" ]; then
        export HOME="$MCAI_LOGIN"
        exec "$MCAI_LIVE" "$@"
    fi
    test "$2" = gemini-4-neon-low
    case "$*" in *end-of-dictation*) ;; *) exit 42 ;; esac
    echo 'Antigravity ready'
    exit ;;
  */claude)
    test "$1 $2 $3 $4" = "--model sonnet --effort medium"
    echo 'Claude ready'
    exit ;;
esac
test "$1 $2 $3 $4" = "exec --model test-model -c"
test "$5" = 'model_reasoning_effort="high"'
while [ "$1" != --output-last-message ]; do shift; done
test -s context.json
case "$3" in *"not a Git repository"*) ;; *) exit 57 ;; esac
if [ -n "${MCAI_RETRY:-}" ]; then
    if [ ! -f prompt ]; then
        printf '%s' "$3" > prompt
        printf '%02000d\n' 0 >&2
        echo 'Connection interrupted' >&2
        exit 17
    fi
    printf '%s' "$3" | cmp prompt -
    if [ ! -f second ]; then
        touch second
        : > "$2"
        echo 'Service unavailable'
        exit 18
    fi
    if [ ! -f third ]; then
        touch third
        exit 0
    fi
    printf 'Recovered' > "$2"
    exit
fi
case "$3" in *"game update ID_OR_FILE"*"save --new"*) ;; *) exit 55 ;; esac
for guide in AGENTS.md CLAUDE.md GEMINI.md; do
    grep -q 'game update ID_OR_FILE' "$guide"
    grep -q 'game save --new' "$guide"
done
if [ -f revise ]; then
    ./mcai build "$MCAI_REVISION" --out out
    if ./mcai game save "Accidental Copy" >revision.txt 2>&1; then exit 56; fi
    grep -q 'game update ID_OR_FILE' revision.txt
    ./mcai game update "$(cat revise)"
    if ./mcai game preview >/dev/null 2>&1; then exit 53; fi
    if ./mcai game save --new "Accidental Copy" >/dev/null 2>&1; then exit 54; fi
    printf 'Revised in place' > "$2"
    exit
fi
if [ -f creative ]; then
    ./mcai game preview 0 100 0 0
    ./mcai game place
    printf 'placed\nChat title: Another Title\n' > "$2"
    exit
fi
./mcai game mark base
./mcai game guide base
bun "$MCAI_QUERIES"
test -s area.nbt
./mcai build "$MCAI_FIXTURE" --out out
if ./mcai game save >/dev/null 2>&1; then exit 50; fi
if ./mcai game preview >/dev/null 2>&1; then exit 51; fi
./mcai game save --new "Compact Item Filter"
if ./mcai game save --new "compact ITEM filter" >conflict.txt 2>&1; then exit 52; fi
grep -q "Choose a different name" conflict.txt
touch waiting
while [ ! -f release ]; do sleep 0.2; done
printf 'fixture ready\nChat title: Item Sorter\n' > "$2"
""")
    exe.chmod(0o755)
env = dict(os.environ, HOME=str(game), MCAI_TEST_HOME=str(game),
           PATH=str(fake) + ":" + ":".join(p for p in os.environ["PATH"].split(":") if not p.startswith(str(Path.home()))),
           MCAI_QUERIES=str(mod / "test/queries.ts"),
           MCAI_REVISION=str(mod / "test/Revision.ts"),
           MCAI_FIXTURE=str(root / "builds/item_splitter.ts"), MCAI_MINECRAFT_VERSION=minecraft,
           MCAI_RUN_DIR=str(game / "runs"))
env.pop("CODEX_HOME", None)
env.pop("MCAI_LIVE", None)
env.pop("MCAI_RETRY", None)
if "--retry" in sys.argv:
    env["MCAI_RETRY"] = "1"
revision = "--neon-revision" in sys.argv
if "--neon" in sys.argv or revision:
    env.update(MCAI_LIVE=shutil.which("agy"), MCAI_LOGIN=str(Path.home()))
if revision:
    env["MCAI_LIVE_REVISION"] = "1"
trial = mod / "test/Trial.java"
subprocess.run(["bun", root / "src/cli.ts", "experiment", trial, "place", "--build", env["MCAI_FIXTURE"]],
               env=env, check=True, cwd=game)
shutil.copytree(next((game / "runs/experiments").glob("*/worlds/test")), game / "saves/Fixture",
                ignore=shutil.ignore_patterns("session.lock"))
(game / "options.txt").write_text(f"""version:{world_version}
onboardAccessibility:false
showWelcome:false
pauseOnLostFocus:false
tutorialStep:none
renderDistance:4
simulationDistance:5
maxFps:30
""")
cmd = ["java", "-Dmcai.test=" + str(game), "-XstartOnFirstThread", "-Xmx2300m",
       "-Duser.home=" + str(launcher_home), "-cp", cp, "net.fabricmc.loader.impl.launch.knot.KnotClient",
       "--gameDir", game, "--assetsDir", app / "meta/assets", "--assetIndex", asset_index,
       "--version", minecraft, "--username", "Fixture", "--accessToken", "0",
       "--uuid", "00000000-0000-4000-8000-000000000001", "--offlineDeveloperMode",
       "--quickPlaySingleplayer", "Fixture"]
subprocess.run(cmd, env=dict(env, HOME=str(launcher_home)), cwd=game, timeout=380, check=True)
assert (game / "success").read_text() == "pass"
if "--retry" in sys.argv:
    print("Minecraft AI retry checks passed")
    sys.exit(0)
if revision:
    print("Live schematic revision passed")
    sys.exit(0)
chat = (game / "logs/latest.log").read_text().splitlines()
assert sum(line.endswith("[CHAT] Minecraft AI: Press [Y]") for line in chat) == 1
assert any("[CHAT] Minecraft AI: fixture ready" in line for line in chat)
assert any("[CHAT] Minecraft AI: Load schematic? Compact Item Filter" in line for line in chat)
workspace = next((game / "minecraft-ai").glob("*/snapshot.txt")).parent
assert json.loads((workspace / "search.json").read_text())["total"] >= 168
assert json.loads((workspace / "block.json").read_text())["id"] == "minecraft:stone_bricks"
assert json.loads((workspace / "region.json").read_text())["counts"]["minecraft:hopper"] == 9
assert len(json.loads((workspace / "heights.json").read_text())["surfaceY"]) == 16
print("Query times in ms", json.loads((workspace / "timings.json").read_text()))
for args in [["place", "--build", "area.nbt"], ["--world", (workspace / "snapshot.txt").read_text()]]:
    subprocess.run([workspace / "mcai", "experiment", trial, *args], cwd=workspace, env=env, check=True)
if "--neon" not in sys.argv:
    guides = {
        "AGENTS.md": 'Use ./mcai game save "Descriptive name" before preview.',
        "CLAUDE.md": "Use ./mcai game preview for a hologram.",
        "GEMINI.md": "The player can click Preview\nor request ./mcai game preview and ./mcai game hide.",
    }
    for name, instruction in guides.items():
        (workspace / name).write_text(f"./mcai build build.ts exports out/build.litematic. {instruction}\nKeep this note.\n")
    template = game / "minecraft-ai/runtime-fixture/mod/world.ts"
    template.parent.mkdir(parents=True)
    template.write_text("export const help = 'save before preview';\n")
    shutil.copy(template, workspace / "world.ts")
    subprocess.run(cmd, env=dict(env, HOME=str(launcher_home), MCAI_REOPEN="1"), cwd=game, timeout=160, check=True)
    assert (game / "reopened").read_text() == "pass"
    for name, instruction in guides.items():
        guide = (workspace / name).read_text()
        assert guide.count("game update ID_OR_FILE") == 1 and "game save --new" in guide
        assert instruction not in guide and "Keep this note." in guide
    assert (workspace / "world.ts").read_bytes() == (mod / "world.ts").read_bytes()
print("Minecraft AI checks passed")
