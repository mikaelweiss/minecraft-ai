import { existsSync, readFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import { parseMcfunction } from "./baseline";
import { type LintReport, lintGrid } from "./linter";
import { type SceneDoc, compileScene } from "./scene";
import { DEFAULT_TEXTURES_DIR } from "./textures";
import type { VoxelGrid } from "./voxel";

export interface LoadedTarget {
  label: string;
  path: string;
  mode: "structured" | "baseline";
  grid: VoxelGrid;
  lint: LintReport;
  errors: string[];
}

export function loadBuildTarget(filePath: string): LoadedTarget {
  const abs = resolve(filePath);
  const raw = readFileSync(abs, "utf8");
  if (abs.endsWith(".json")) {
    const doc = JSON.parse(raw) as SceneDoc;
    const compiled = compileScene(doc);
    const lint = lintGrid(compiled.grid, { rooms: compiled.rooms, symmetry: doc.symmetry });
    return {
      label: doc.name || basename(abs),
      path: abs,
      mode: "structured",
      grid: compiled.grid,
      lint,
      errors: compiled.errors,
    };
  }
  const parsed = parseMcfunction(raw);
  const lint = lintGrid(parsed.grid);
  return {
    label: basename(abs),
    path: abs,
    mode: "baseline",
    grid: parsed.grid,
    lint,
    errors: parsed.errors,
  };
}

function serializeTarget(t: LoadedTarget) {
  const bounds = t.grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const parts = [...t.grid.computePartBounds().entries()].map(([id, box]) => ({ id, box }));
  return {
    label: t.label,
    mode: t.mode,
    blockCount: t.grid.size,
    bounds,
    parts,
    lint: t.lint,
    blocks: t.grid.entries().map((e) => ({
      x: e.x,
      y: e.y,
      z: e.z,
      id: e.block.id,
      states: e.block.states ?? {},
      partId: e.block.partId ?? null,
    })),
  };
}

const VIEWER_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>mcai 3D Viewer</title>
  <style>
    * { box-sizing: border-box; }
    body { margin: 0; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; background: #0d1117; color: #e6edf3; overflow: hidden; display: flex; flex-direction: column; height: 100vh; }
    header { display: flex; align-items: center; gap: 14px; padding: 10px 16px; background: #161b22; border-bottom: 1px solid #30363d; font-size: 13px; flex-wrap: wrap; }
    header strong { color: #58a6ff; }
    button, input[type="range"] { cursor: pointer; }
    button { background: #21262d; color: #e6edf3; border: 1px solid #30363d; border-radius: 6px; padding: 5px 10px; font: inherit; font-size: 12px; }
    button:hover { background: #30363d; }
    .pill { padding: 3px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; }
    .pass { background: #14532d; color: #86efac; }
    .fail { background: #7f1d1d; color: #fca5a5; }
    main { flex: 1; display: flex; min-height: 0; }
    #viewports { flex: 1; display: flex; min-width: 0; }
    .pane { flex: 1; position: relative; border-right: 1px solid #30363d; min-width: 0; }
    .pane:last-child { border-right: none; }
    .pane-label { position: absolute; top: 10px; left: 10px; background: rgba(13,17,23,0.85); border: 1px solid #30363d; border-radius: 6px; padding: 6px 10px; font-size: 12px; z-index: 5; pointer-events: none; }
    aside { width: 250px; background: #161b22; border-left: 1px solid #30363d; padding: 12px; overflow-y: auto; font-size: 12px; }
    .part-btn { display: flex; justify-content: space-between; width: 100%; text-align: left; margin-bottom: 4px; }
    .part-btn.active { border-color: #58a6ff; background: #1f3a5f; }
    #hover-info { position: fixed; bottom: 12px; left: 12px; background: rgba(13,17,23,0.9); border: 1px solid #30363d; border-radius: 6px; padding: 6px 10px; font-size: 12px; pointer-events: none; z-index: 10; }
  </style>
</head>
<body>
  <header>
    <strong>mcai viewer</strong>
    <label>Max Y: <input id="sliceY" type="range" min="0" max="30" value="30" /> <span id="sliceYVal">all</span></label>
    <button id="refreshBtn">Refresh</button>
    <button id="autoBtn">Auto-reload: ON</button>
    <span id="status"></span>
  </header>
  <main>
    <div id="viewports"></div>
    <aside>
      <div style="margin-bottom:8px;color:#8b949e">Parts (click to highlight)</div>
      <div id="partsList"></div>
      <div style="margin-top:14px;margin-bottom:6px;color:#8b949e">Lint issues</div>
      <div id="lintList"></div>
    </aside>
  </main>
  <div id="hover-info">Drag to orbit, scroll to zoom, hover block for coordinates.</div>

  <script type="module">
    import * as THREE from "https://esm.sh/three@0.170.0";
    import { OrbitControls } from "https://esm.sh/three@0.170.0/examples/jsm/controls/OrbitControls.js";

    const texLoader = new THREE.TextureLoader();
    const texCache = new Map();
    const woodTypes = ["oak","spruce","birch","jungle","acacia","dark_oak","mangrove","cherry","bamboo","crimson","warped","pale_oak"];

    function texNameFor(id, states) {
      if (id.endsWith("_door")) return id + (states.half === "upper" ? "_top" : "_bottom");
      if (id.endsWith("_pane")) return id.replace(/_pane$/, "");
      const stripped = id.replace(/_(stairs|slab|fence_gate|fence|wall)$/, "");
      if (stripped !== id) {
        if (woodTypes.includes(stripped)) return stripped + "_planks";
        if (stripped === "brick") return "bricks";
        if (stripped === "stone_brick") return "stone_bricks";
        if (stripped === "deepslate_brick") return "deepslate_bricks";
        if (stripped === "deepslate_tile") return "deepslate_tiles";
        return stripped;
      }
      return id;
    }

    function getMaterial(id, states, dimmed, highlighted) {
      const name = texNameFor(id, states);
      const key = name + "|" + (dimmed ? "d" : "n") + "|" + (highlighted ? "h" : "n");
      if (texCache.has(key)) return texCache.get(key);
      const tex = texLoader.load("/api/texture/" + encodeURIComponent(name));
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.colorSpace = THREE.SRGBColorSpace;
      const isGlass = id.includes("glass");
      const mat = new THREE.MeshLambertMaterial({
        map: tex,
        transparent: isGlass || dimmed,
        opacity: dimmed ? 0.16 : isGlass ? 0.55 : 1.0,
        emissive: highlighted ? new THREE.Color(0x1d4ed8) : new THREE.Color(0x000000),
        emissiveIntensity: highlighted ? 0.45 : 0,
      });
      texCache.set(key, mat);
      return mat;
    }

    const viewportsEl = document.getElementById("viewports");
    const partsListEl = document.getElementById("partsList");
    const lintListEl = document.getElementById("lintList");
    const hoverEl = document.getElementById("hover-info");
    const sliceYInput = document.getElementById("sliceY");
    const sliceYVal = document.getElementById("sliceYVal");
    let selectedPart = null;
    let maxYFilter = Infinity;
    let lastData = null;
    let panes = [];
    let autoReload = true;

    function createPane(target, idx) {
      const div = document.createElement("div");
      div.className = "pane";
      const label = document.createElement("div");
      label.className = "pane-label";
      const badgeClass = target.lint.ok ? "pass" : "fail";
      label.innerHTML = target.label + " (" + target.mode + ") &middot; " + target.blockCount + ' blocks <span class="pill ' + badgeClass + '">' + (target.lint.ok ? "PASS" : target.lint.errorCount + " ERR") + "</span>";
      div.appendChild(label);
      viewportsEl.appendChild(div);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x141923);
      const camera = new THREE.PerspectiveCamera(45, div.clientWidth / Math.max(1, div.clientHeight), 0.1, 300);
      const renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setPixelRatio(window.devicePixelRatio);
      renderer.setSize(div.clientWidth, div.clientHeight);
      div.appendChild(renderer.domElement);

      const controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;

      scene.add(new THREE.AmbientLight(0xffffff, 0.72));
      const sun = new THREE.DirectionalLight(0xfff6e5, 0.9);
      sun.position.set(22, 35, 18);
      scene.add(sun);
      const fill = new THREE.DirectionalLight(0x93c5fd, 0.35);
      fill.position.set(-20, 15, -16);
      scene.add(fill);

      const b = target.bounds;
      const cx = (b.minX + b.maxX) / 2;
      const cy = (b.minY + b.maxY) / 2;
      const cz = (b.minZ + b.maxZ) / 2;
      const span = Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ, 8);
      camera.position.set(cx + span * 1.3, cy + span * 0.9, cz + span * 1.4);
      controls.target.set(cx, cy, cz);
      controls.update();

      const gridHelper = new THREE.GridHelper(Math.max(24, span * 2), Math.max(24, span * 2), 0x334155, 0x1e293b);
      gridHelper.position.set(cx, b.minY - 0.5, cz);
      scene.add(gridHelper);

      const group = new THREE.Group();
      scene.add(group);

      const raycaster = new THREE.Raycaster();
      const pointer = new THREE.Vector2();
      renderer.domElement.addEventListener("pointermove", (ev) => {
        const rect = renderer.domElement.getBoundingClientRect();
        pointer.x = ((ev.clientX - rect.left) / rect.width) * 2 - 1;
        pointer.y = -((ev.clientY - rect.top) / rect.height) * 2 + 1;
        raycaster.setFromCamera(pointer, camera);
        const hits = raycaster.intersectObjects(group.children, false);
        if (hits.length > 0 && hits[0].object.userData.block) {
          const blk = hits[0].object.userData.block;
          const st = Object.entries(blk.states || {}).map(([k, v]) => k + "=" + v).join(",");
          hoverEl.textContent = "(" + blk.x + ", " + blk.y + ", " + blk.z + ")  " + blk.id + (st ? "[" + st + "]" : "") + (blk.partId ? "  #" + blk.partId : "");
        }
      });

      const paneObj = { div, scene, camera, renderer, controls, group, label, target, idx };
      populateGroup(paneObj, target);
      return paneObj;
    }

    const fullGeo = new THREE.BoxGeometry(1, 1, 1);
    const slabGeo = new THREE.BoxGeometry(1, 0.5, 1);
    const fenceGeo = new THREE.BoxGeometry(0.28, 1, 0.28);
    const paneGeo = new THREE.BoxGeometry(1, 1, 0.18);

    function populateGroup(paneObj, target) {
      while (paneObj.group.children.length) paneObj.group.remove(paneObj.group.children[0]);
      for (const blk of target.blocks) {
        if (blk.y > maxYFilter) continue;
        const dimmed = selectedPart !== null && blk.partId !== selectedPart;
        const highlighted = selectedPart !== null && blk.partId === selectedPart;
        const mat = getMaterial(blk.id, blk.states, dimmed, highlighted);
        let geo = fullGeo;
        let dy = 0;
        if (blk.id.endsWith("_slab")) {
          geo = slabGeo;
          dy = blk.states.type === "top" ? 0.25 : -0.25;
        } else if (blk.id.endsWith("_fence")) {
          geo = fenceGeo;
        } else if (blk.id.endsWith("_pane") || blk.id.endsWith("_door")) {
          geo = paneGeo;
        }
        const mesh = new THREE.Mesh(geo, mat);
        mesh.position.set(blk.x, blk.y + dy, blk.z);
        if (blk.id.endsWith("_door") && (blk.states.facing === "east" || blk.states.facing === "west")) {
          mesh.rotation.y = Math.PI / 2;
        }
        mesh.userData.block = blk;
        paneObj.group.add(mesh);
      }
      const badgeClass = target.lint.ok ? "pass" : "fail";
      paneObj.label.innerHTML = target.label + " (" + target.mode + ") &middot; " + target.blockCount + ' blocks <span class="pill ' + badgeClass + '">' + (target.lint.ok ? "PASS" : target.lint.errorCount + " ERR") + "</span>";
    }

    function renderSidebar(targets) {
      partsListEl.innerHTML = "";
      const allBtn = document.createElement("button");
      allBtn.className = "part-btn" + (selectedPart === null ? " active" : "");
      allBtn.textContent = "All parts";
      allBtn.onclick = () => { selectedPart = null; rebuildAll(); };
      partsListEl.appendChild(allBtn);

      const parts = targets[0]?.parts || [];
      for (const p of parts) {
        const btn = document.createElement("button");
        btn.className = "part-btn" + (selectedPart === p.id ? " active" : "");
        btn.textContent = "#" + p.id;
        btn.onclick = () => { selectedPart = selectedPart === p.id ? null : p.id; rebuildAll(); };
        partsListEl.appendChild(btn);
      }

      lintListEl.innerHTML = "";
      for (const t of targets) {
        const title = document.createElement("div");
        title.style.marginTop = "6px";
        title.style.fontWeight = "600";
        title.textContent = t.label + ": " + (t.lint.ok ? "PASS" : t.lint.errorCount + " error(s)");
        lintListEl.appendChild(title);
        for (const issue of t.lint.issues) {
          const item = document.createElement("div");
          item.style.color = issue.severity === "error" ? "#fca5a5" : "#fde047";
          item.style.marginTop = "4px";
          item.textContent = "[" + issue.category + "] " + issue.message;
          lintListEl.appendChild(item);
        }
      }
    }

    function rebuildAll() {
      if (!lastData) return;
      for (let i = 0; i < panes.length; i++) {
        populateGroup(panes[i], lastData.targets[i]);
      }
      renderSidebar(lastData.targets);
    }

    async function load() {
      const res = await fetch("/api/build");
      const data = await res.json();
      const firstLoad = !lastData;
      lastData = data;
      const highestY = Math.max(...data.targets.map((t) => t.bounds.maxY));
      const lowestY = Math.min(...data.targets.map((t) => t.bounds.minY));
      sliceYInput.min = String(lowestY);
      sliceYInput.max = String(highestY);
      if (firstLoad) {
        sliceYInput.value = String(highestY);
        maxYFilter = highestY;
        sliceYVal.textContent = "all (" + highestY + ")";
        viewportsEl.innerHTML = "";
        panes = data.targets.map((t, i) => createPane(t, i));
      } else {
        for (let i = 0; i < panes.length; i++) {
          populateGroup(panes[i], data.targets[i]);
        }
      }
      renderSidebar(data.targets);
    }

    sliceYInput.addEventListener("input", () => {
      maxYFilter = Number(sliceYInput.value);
      sliceYVal.textContent = maxYFilter >= Number(sliceYInput.max) ? "all (" + maxYFilter + ")" : String(maxYFilter);
      rebuildAll();
    });

    document.getElementById("refreshBtn").onclick = load;
    const autoBtn = document.getElementById("autoBtn");
    autoBtn.onclick = () => {
      autoReload = !autoReload;
      autoBtn.textContent = "Auto-reload: " + (autoReload ? "ON" : "OFF");
    };

    window.addEventListener("resize", () => {
      for (const p of panes) {
        p.camera.aspect = p.div.clientWidth / Math.max(1, p.div.clientHeight);
        p.camera.updateProjectionMatrix();
        p.renderer.setSize(p.div.clientWidth, p.div.clientHeight);
      }
    });

    function animate() {
      requestAnimationFrame(animate);
      for (const p of panes) {
        p.controls.update();
        p.renderer.render(p.scene, p.camera);
      }
    }

    await load();
    animate();
    setInterval(() => { if (autoReload) load().catch(() => {}); }, 2000);
  </script>
</body>
</html>`;

export function startViewer(targets: string[], port = 3456, texturesDir = DEFAULT_TEXTURES_DIR) {
  const server = Bun.serve({
    port,
    fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/") {
        return new Response(VIEWER_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      if (url.pathname === "/api/build") {
        const loaded = targets.map((t) => serializeTarget(loadBuildTarget(t)));
        return Response.json({ targets: loaded });
      }
      if (url.pathname.startsWith("/api/texture/")) {
        const rawName = decodeURIComponent(url.pathname.slice("/api/texture/".length)).replace(/[^a-z0-9_]/gi, "");
        const candidates = [
          join(texturesDir, `${rawName}.png`),
          join(texturesDir, `${rawName}_side.png`),
          join(texturesDir, `${rawName}_top.png`),
        ];
        for (const p of candidates) {
          if (existsSync(p)) {
            return new Response(Bun.file(p), { headers: { "content-type": "image/png" } });
          }
        }
        return new Response("Not found", { status: 404 });
      }
      return new Response("Not found", { status: 404 });
    },
  });

  console.log(`Viewer running at http://localhost:${server.port}`);
  console.log(`Watching: ${targets.map((t) => resolve(t)).join(", ")}`);
  console.log("Press Ctrl+C to stop.");
  return server;
}
