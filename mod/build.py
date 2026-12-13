import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
from zipfile import ZipFile, ZIP_DEFLATED

root = Path(__file__).resolve().parents[1]
mod = root / "mod"
out = root / "out/mod"
out.mkdir(parents=True, exist_ok=True)
app = Path(os.getenv("MODRINTH_HOME", Path.home() / "Library/Application Support/ModrinthApp"))
profile = app / "profiles" / os.getenv("MCAI_PROFILE", "Main")
meta = app / "meta"
version = "26.3-0.20.1"
info = json.loads((meta / "versions" / version / (version + ".json")).read_text())
classpath = [meta / "versions" / version / (version + ".jar")]
for lib in info["libraries"]:
    if not lib.get("include_in_classpath", True):
        continue
    parts = lib["name"].split(":")
    path = lib.get("downloads", {}).get("artifact", {}).get("path")
    path = path or "/".join([parts[0].replace(".", "/"), *parts[1:3], "-".join(parts[1:]) + ".jar"])
    jar = meta / "libraries" / path
    if jar.is_file() and ("natives-" not in path or "natives-macos-arm64" in path):
        classpath.append(jar)
(out / "client.cp").write_text(os.pathsep.join(map(str, classpath)))
deps = [next((profile / "mods").glob(pattern)) for pattern in ["fabric-api-*.jar", "litematica-fabric-*.jar", "malilib-fabric-*.jar"]]
with ZipFile(deps[0]) as api:
    for f in api.namelist():
        if f.startswith("META-INF/jars/") and f.endswith(".jar"):
            deps.append(Path(api.extract(f, out)))
classes = out / "classes-mod"
if classes.exists():
    shutil.rmtree(classes)
classes.mkdir()
subprocess.run(["javac", "--release", "25", "-proc:none", "-cp", os.pathsep.join(map(str, classpath + deps)),
                "-d", classes, *sorted((mod / "src").rglob("*.java"))], check=True)
runtime = out / "runtime.zip"
with ZipFile(runtime, "w", ZIP_DEFLATED) as z:
    for folder in ["src", "node_modules/pngjs", "node_modules/fflate"]:
        for f in sorted((root / folder).rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(root))
    for f in ["experiments/TestWorld.java", "experiments/runner.ts", "package.json", "LICENSE",
              "scripts/jdk.ts", "install.sh", "mod/runtime.ts", "mod/world.ts"]:
        z.write(root / f, f)
jar = out / "minecraft-ai-26.3.jar"
with ZipFile(jar, "w", ZIP_DEFLATED) as z:
    for folder in [classes, mod / "resources"]:
        for f in sorted(folder.rglob("*")):
            if f.is_file():
                z.write(f, f.relative_to(folder))
    z.write(runtime, "mcai-runtime.zip")
    z.writestr("mcai-runtime.id", hashlib.sha256(runtime.read_bytes()).hexdigest()[:16])
print(jar)
