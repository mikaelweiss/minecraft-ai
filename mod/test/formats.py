import base64
import gzip
import json
import shutil
import subprocess
import tempfile
import time
from pathlib import Path

root = Path(__file__).resolve().parents[2]
(root / "out/mod").mkdir(parents=True, exist_ok=True)
base = Path(tempfile.mkdtemp(prefix="formats-", dir=root / "out/mod"))
build = root / "builds/item_splitter.ts"
subprocess.run(["bun", root / "src/cli.ts", "build", build, "--out", base / "fixture"], check=True, stdout=subprocess.DEVNULL)
data = json.loads(subprocess.check_output(["bun", "-e", """
import {loadBuild} from './src/loader';
const {grid}=await loadBuild('builds/item_splitter.ts');
console.log(JSON.stringify(grid.entries().map(({x,y,z,block})=>({x,y,z,id:block.id,states:block.states}))));
"""], cwd=root))
question = "How many hoppers and chests are in this Minecraft build, and which direction does the hopper at (6,2,12) face? Return just the three answers in order. Use only the files in this directory."
for kind in ["json", "typescript", "image", "nbt", "api", "combined"]:
    folder = base / kind
    folder.mkdir()
    if kind in ["nbt", "combined"]:
        shutil.copy(base / "fixture/build.nbt", folder)
    if kind in ["image", "combined"]:
        shutil.copy(base / "fixture/annotated.png", folder)
    if kind in ["typescript", "combined"]:
        shutil.copy(build, folder)
    if kind in ["json", "combined"]:
        (folder / "blocks.json").write_text(json.dumps(data, separators=(",", ":")))
    if kind in ["api", "combined"]:
        (folder / "world").write_text("""#!/usr/bin/env python3
import json,sys,gzip,base64
blocks=json.loads(gzip.decompress(base64.b64decode('%s')))
if len(sys.argv)==2: print(json.dumps([b for b in blocks if b['id']==sys.argv[1]]))
elif len(sys.argv)==4: print(json.dumps([b for b in blocks if [b[k] for k in 'xyz']==list(map(int,sys.argv[1:]))]))
else: print('Usage: ./world BLOCK_ID or ./world X Y Z')
""" % base64.b64encode(gzip.compress(json.dumps(data).encode())).decode())
        (folder / "world").chmod(0o755)
        (folder / "README.md").write_text("Query blocks with ./world BLOCK_ID or ./world X Y Z")
    start = time.monotonic()
    try:
        p = subprocess.run(["agy", "--model", "gemini-4-neon-high", "--sandbox", "--mode", "auto", "--output-format", "json", "--print", question],
                           cwd=folder, capture_output=True, text=True, timeout=120)
        (base / (kind + ".json")).write_text(p.stdout)
        result = json.loads(p.stdout)
        print(kind, round(time.monotonic()-start,1), result.get("response","")[:90], result.get("num_turns"), str(result.get("usage"))[:210], flush=True)
    except (ValueError, subprocess.TimeoutExpired) as e:
        print(kind, type(e).__name__, flush=True)
