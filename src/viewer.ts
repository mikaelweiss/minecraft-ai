import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { type LoadedBuild, loadBuild } from "./loader";
import { DEFAULT_TEXTURES_DIR } from "./textures";

function serializeBuild(b: LoadedBuild) {
  const bounds = b.grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const paths = b.grid.listPaths();
  return {
    label: b.label,
    mode: b.mode,
    blockCount: b.grid.size,
    bounds,
    paths,
    lint: b.lint,
    blocks: b.grid.entries().map((e) => ({
      x: e.x,
      y: e.y,
      z: e.z,
      id: e.block.id,
      states: e.block.states ?? {},
      path: e.block.path ?? null,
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
    aside { width: 290px; background: #161b22; border-left: 1px solid #30363d; padding: 12px; overflow-y: auto; font-size: 12px; }
    .part-btn { display: flex; justify-content: space-between; width: 100%; text-align: left; margin-bottom: 4px; font-size: 11px; overflow: hidden; text-overflow: ellipsis; }
    .part-btn.active { border-color: #58a6ff; background: #1f3a5f; }
    #hover-info { position: fixed; bottom: 12px; left: 12px; background: rgba(13,17,23,0.92); border: 1px solid #30363d; border-radius: 6px; padding: 6px 10px; font-size: 12px; pointer-events: none; z-index: 10; }
  </style>
</head>
<body>
  <header>
    <strong>mcai viewer</strong>
    <label>Max Y: <input id="sliceY" type="range" min="0" max="30" value="30" /> <span id="sliceYVal">all</span></label>
    <button id="isolateBtn">Mode: Highlight</button>
    <button id="refreshBtn">Refresh</button>
    <button id="autoBtn">Auto-reload: ON</button>
  </header>
  <main>
    <div id="viewports"></div>
    <aside>
      <div style="margin-bottom:8px;color:#8b949e">Component hierarchy</div>
      <div id="partsList"></div>
      <div style="margin-top:14px;margin-bottom:6px;color:#8b949e">Lint issues</div>
      <div id="lintList"></div>
    </aside>
  </main>
  <div id="hover-info">Drag to orbit, scroll to zoom, hover block for coordinates and component path.</div>

  <script type="module">
    import * as THREE from "https://esm.sh/three@0.170.0";
    import { OrbitControls } from "https://esm.sh/three@0.170.0/examples/jsm/controls/OrbitControls.js";

    const texLoader = new THREE.TextureLoader();
    const texCache = new Map();
    const woodTypes = ["oak","spruce","birch","jungle","acacia","dark_oak","mangrove","cherry","bamboo","crimson","warped","pale_oak"];

    function texNameFor(id, states) {
      if (id === "repeater") return states.powered === "true" ? "repeater_on" : "repeater";
      if (id === "comparator") return states.powered === "true" ? "comparator_on" : "comparator";
      if (id === "sticky_piston") return "piston_top_sticky";
      if (id === "piston") return "piston_top";
      if (id === "observer") return "observer_top";
      if (id === "redstone_wire") return "redstone_dust_dot";
      if (id === "hopper") return "hopper_outside";
      if (id === "dropper") return "dropper_front";
      if (id === "dispenser") return "dispenser_front";
      if (id === "water") return "water_still";
      if (id.endsWith("_carpet") || id.endsWith("_bed")) return id.replace(/_(carpet|bed)$/, "_wool");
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
      const key = name + "|" + id + "|" + (dimmed ? "d" : "n") + "|" + (highlighted ? "h" : "n");
      if (texCache.has(key)) return texCache.get(key);
      const tex = texLoader.load("/api/texture/" + encodeURIComponent(name));
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.colorSpace = THREE.SRGBColorSpace;
      const isTranslucent = id.includes("glass") || id === "water";
      const tint = id === "redstone_wire" ? 0xd9261c : id === "water" ? 0x3b82f6 : 0xffffff;
      const mat = new THREE.MeshLambertMaterial({
        map: tex,
        color: new THREE.Color(tint),
        transparent: isTranslucent || dimmed,
        opacity: dimmed ? 0.14 : isTranslucent ? 0.55 : 1.0,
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
    const isolateBtn = document.getElementById("isolateBtn");
    let selectedPath = null;
    let isolateMode = false;
    let maxYFilter = Infinity;
    let lastData = null;
    let panes = [];
    let autoReload = true;

    function pathMatches(blkPath, selected) {
      if (!blkPath || !selected) return false;
      return blkPath === selected || blkPath.startsWith(selected + "/");
    }

    const fullGeo = new THREE.BoxGeometry(1, 1, 1);
    const slabGeo = new THREE.BoxGeometry(1, 0.5, 1);
    const flatGeo = new THREE.BoxGeometry(0.95, 0.16, 0.95);
    const fenceGeo = new THREE.BoxGeometry(0.28, 1, 0.28);
    const paneGeo = new THREE.BoxGeometry(1, 1, 0.18);

    function createPane(target, idx) {
      const div = document.createElement("div");
      div.className = "pane";
      const label = document.createElement("div");
      label.className = "pane-label";
      div.appendChild(label);
      viewportsEl.appendChild(div);

      const scene = new THREE.Scene();
      scene.background = new THREE.Color(0x141923);
      const camera = new THREE.PerspectiveCamera(45, div.clientWidth / Math.max(1, div.clientHeight), 0.1, 400);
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
      const span = Math.max(b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ, 6);
      camera.position.set(cx + span * 1.35, cy + span * 0.95, cz + span * 1.45);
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
          hoverEl.textContent = "(" + blk.x + ", " + blk.y + ", " + blk.z + ")  " + blk.id + (st ? "[" + st + "]" : "") + (blk.path ? "  #" + blk.path : "");
        }
      });

      const paneObj = { div, scene, camera, renderer, controls, group, label, target, idx };
      populateGroup(paneObj, target);
      return paneObj;
    }

    function populateGroup(paneObj, target) {
      while (paneObj.group.children.length) paneObj.group.remove(paneObj.group.children[0]);
      for (const blk of target.blocks) {
        if (blk.y > maxYFilter) continue;
        const matched = selectedPath !== null && pathMatches(blk.path, selectedPath);
        if (selectedPath !== null && isolateMode && !matched) continue;
        const dimmed = selectedPath !== null && !matched;
        const highlighted = selectedPath !== null && matched && !isolateMode;
        const mat = getMaterial(blk.id, blk.states, dimmed, highlighted);
        let geo = fullGeo;
        let dy = 0;
        if (blk.id === "redstone_wire" || blk.id === "repeater" || blk.id === "comparator" || blk.id.endsWith("_carpet")) {
          geo = flatGeo;
          dy = -0.42;
        } else if (blk.id.endsWith("_slab") || blk.id.endsWith("_bed")) {
          geo = slabGeo;
          dy = blk.states.type === "top" ? 0.25 : -0.25;
        } else if (blk.id.endsWith("_fence") || blk.id === "iron_bars") {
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
      allBtn.className = "part-btn" + (selectedPath === null ? " active" : "");
      allBtn.textContent = "All components";
      allBtn.onclick = () => { selectedPath = null; rebuildAll(); };
      partsListEl.appendChild(allBtn);

      const paths = targets[0]?.paths || [];
      for (const p of paths) {
        const depth = p.path.split("/").length - 1;
        const btn = document.createElement("button");
        btn.className = "part-btn" + (selectedPath === p.path ? " active" : "");
        btn.style.paddingLeft = (8 + depth * 10) + "px";
        btn.textContent = p.path.split("/").pop() + " (" + p.blockCount + ")";
        btn.title = p.path;
        btn.onclick = () => { selectedPath = selectedPath === p.path ? null : p.path; rebuildAll(); };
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

    isolateBtn.onclick = () => {
      isolateMode = !isolateMode;
      isolateBtn.textContent = "Mode: " + (isolateMode ? "Isolate" : "Highlight");
      rebuildAll();
    };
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

export interface ViewerOptions {
  port?: number;
  exportName?: string;
  focus?: string;
  texturesDir?: string;
}

export function startViewer(targets: string[], options?: ViewerOptions) {
  const port = options?.port ?? 3456;
  const texturesDir = options?.texturesDir ?? DEFAULT_TEXTURES_DIR;

  const server = Bun.serve({
    port,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/") {
        return new Response(VIEWER_HTML, { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      if (url.pathname === "/api/build") {
        const loaded = await Promise.all(
          targets.map((t) =>
            loadBuild(t, {
              exportName: options?.exportName,
              focus: options?.focus,
              bustCache: true,
            }),
          ),
        );
        return Response.json({ targets: loaded.map(serializeBuild) });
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
