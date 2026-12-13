import json
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import zipfile

root = Path(__file__).resolve().parents[1]
mod = root / "mod"
out = root / "out/mod"
app = Path(os.getenv("MODRINTH_HOME", Path.home() / "Library/Application Support/ModrinthApp"))
source = app / "profiles" / os.getenv("MCAI_PROFILE", "Main") / "mods"
subprocess.run([sys.executable, mod / "build.py"], check=True)
game = Path(tempfile.mkdtemp(prefix="test-", dir=out))
mods = game / "mods"
mods.mkdir()
if "--profile-mods" in sys.argv:
    for jar in source.glob("*.jar"):
        if not jar.name.startswith("minecraft-ai-"):
            shutil.copy(jar, mods)
else:
    for pattern in ["fabric-api-*.jar", "malilib-fabric-*.jar", "litematica-fabric-*.jar"]:
        shutil.copy(next(source.glob(pattern)), mods)
shutil.copy(out / "minecraft-ai-26.3.jar", mods)
cp = (out / "client.cp").read_text()
test = game / "classes"
test.mkdir()
subprocess.run(["javac", "-proc:none", "-d", test, "-cp", cp + ":" + str(out / "classes-mod") +
                ":" + str(out / "META-INF/jars/*"), mod / "test/Smoke.java"], check=True)
with zipfile.ZipFile(mods / "smoke.jar", "w") as jar:
    jar.write(test / "dev/mcai/Smoke.class", "dev/mcai/Smoke.class")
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
    test "$2" = gemini-4-neon-low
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
test -s area.nbt
test -s context.json
./mcai build "$MCAI_FIXTURE" --out out
echo "fixture ready" > "$2"
""")
    exe.chmod(0o755)
env = dict(os.environ, HOME=str(game), MCAI_TEST_HOME=str(game),
           PATH=str(fake) + ":" + ":".join(p for p in os.environ["PATH"].split(":") if not p.startswith(str(Path.home()))),
           MCAI_FIXTURE=str(root / "builds/item_splitter.ts"), MCAI_MINECRAFT_VERSION="26.3",
           MCAI_RUN_DIR=str(game / "runs"))
env.pop("CODEX_HOME", None)
trial = mod / "test/Trial.java"
subprocess.run(["bun", root / "src/cli.ts", "experiment", trial, "place", "--build", env["MCAI_FIXTURE"]],
               env=env, check=True, cwd=game)
shutil.copytree(next((game / "runs/experiments").glob("*/worlds/test")), game / "saves/Fixture",
                ignore=shutil.ignore_patterns("session.lock"))
(game / "options.txt").write_text("""version:5023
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
       "--gameDir", game, "--assetsDir", app / "meta/assets", "--assetIndex", "34",
       "--version", "26.3", "--username", "Fixture", "--accessToken", "0",
       "--uuid", "00000000-0000-4000-8000-000000000001", "--offlineDeveloperMode",
       "--quickPlaySingleplayer", "Fixture"]
subprocess.run(cmd, env=dict(env, HOME=str(launcher_home)), cwd=game, timeout=180, check=True)
assert (game / "success").read_text() == "pass"
chat = (game / "logs/latest.log").read_text().splitlines()
assert sum(line.endswith("[CHAT] Minecraft AI: Press [Y]") for line in chat) == 1
workspace = Path((game / "minecraft-ai/current.txt").read_text())
for args in [["place", "--build", "area.nbt"], ["--world", (workspace / "snapshot.txt").read_text()]]:
    subprocess.run([workspace / "mcai", "experiment", trial, *args], cwd=workspace, env=env, check=True)
print("Minecraft AI checks passed")
