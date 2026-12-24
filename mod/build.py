import hashlib
import json
import os
from pathlib import Path
import platform
import shutil
import subprocess
import sys
from zipfile import ZipFile, ZIP_DEFLATED

from chisel import chisel_tree

root = Path(__file__).resolve().parents[1]
mod = root / "mod"
out = root / "out/mod"
out.mkdir(parents=True, exist_ok=True)
linux = platform.system() == "Linux"
# linux/setup.ts downloads the game and JDK 25 to these places.
cache = Path(os.getenv("MCAI_CACHE_DIR", Path.home() / ".mcai"))
app = Path(os.getenv("MODRINTH_HOME", cache / "client" if linux else Path.home() / "Library/Application Support/ModrinthApp"))
natives = ("natives-linux-arm64" if platform.machine() == "aarch64" else "natives-linux") if linux else "natives-macos-arm64"
javac = cache / "jdk-25/bin/javac"
javac = javac if linux and javac.is_file() else "javac"
minecraft = sys.argv[1] if len(sys.argv) > 1 else "26.4"
meta = app / "meta"
version = minecraft + "-0.20.1"
info = json.loads((meta / "versions" / version / (version + ".json")).read_text())
classpath = [meta / "versions" / version / (version + ".jar")]
for lib in info["libraries"]:
    if not lib.get("include_in_classpath", True):
        continue
    parts = lib["name"].split(":")
    path = lib.get("downloads", {}).get("artifact", {}).get("path")
    path = path or "/".join([parts[0].replace(".", "/"), *parts[1:3], "-".join(parts[1:]) + ".jar"])
    jar = meta / "libraries" / path
    if jar.is_file() and ("natives-" not in path or f"{natives}.jar" in path):
        classpath.append(jar)
(out / "client.cp").write_text(os.pathsep.join(map(str, classpath)))


def newest(pattern):
    found = sorted((app / "profiles").glob("*/mods/" + pattern), key=lambda f: f.stat().st_mtime)
    if not found:
        sys.exit(f"No Modrinth profile has {pattern}")
    return found[-1]


deps = [newest(p) for p in [f"fabric-api-*+{minecraft}*.jar", f"litematica-fabric-{minecraft}*-*.jar", f"malilib-fabric-{minecraft}*-*.jar"]]
with ZipFile(deps[0]) as api:
    for f in api.namelist():
        if f.startswith("META-INF/jars/") and f.endswith(".jar"):
            deps.append(Path(api.extract(f, out)))
classes = out / "classes-mod"
sources = out / "src-mod"
for folder in [classes, sources]:
    if folder.exists():
        shutil.rmtree(folder)
    folder.mkdir()
subprocess.run([javac, "--release", "25", "-proc:none", "-cp", os.pathsep.join(map(str, classpath + deps)),
                "-d", classes, *chisel_tree(mod / "src", sources, minecraft)], check=True)
runtime = out / "runtime.zip"
with ZipFile(runtime, "w", ZIP_DEFLATED) as z:
    for folder in ["src", "node_modules/pngjs", "node_modules/fflate"]:
        for f in sorted((root / folder).rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(root))
    for f in ["experiments/TestWorld.java", "experiments/SpawnCheck.java", "experiments/FluidCheck.java", "experiments/RedstoneCheck.java", "experiments/runner.ts", "package.json", "LICENSE",
              "scripts/jdk.ts", "install.sh", "mod/runtime.ts", "mod/world.ts"]:
        z.write(root / f, f)
jar = out / f"minecraft-ai-{minecraft}.jar"
with ZipFile(jar, "w", ZIP_DEFLATED) as z:
    for folder in [classes, mod / "resources"]:
        for f in sorted(folder.rglob("*")):
            if f.name == "fabric.mod.json":
                z.writestr(f.name, f.read_text().replace("${minecraft}", minecraft))
            elif f.is_file():
                z.write(f, f.relative_to(folder))
    z.write(runtime, "mcai-runtime.zip")
    z.writestr("mcai-runtime.id", hashlib.sha256(runtime.read_bytes()).hexdigest()[:16])
print(jar)
