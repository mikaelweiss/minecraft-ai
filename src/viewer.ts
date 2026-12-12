import { resolve } from "node:path";
import { type LoadedBuild, loadBuild } from "./loader";
import { DEFAULT_ASSETS_DIR, MinecraftModelResolver, type ResolvedQuad } from "./mcmodels";
import { TextureAtlas } from "./textures";

function serializeBuild(b: LoadedBuild, resolver: MinecraftModelResolver) {
  const bounds = b.grid.bounds() ?? { minX: 0, minY: 0, minZ: 0, maxX: 0, maxY: 0, maxZ: 0 };
  const paths = b.grid.listPaths();
  const models: Record<string, ResolvedQuad[]> = {};

  const visualGrid = b.grid.cloneWithVisualAutoConnections();
  const blocks = visualGrid.entries().map((e) => {
    const resolved = resolver.resolve(e.block);
    if (!(resolved.key in models)) {
      models[resolved.key] = resolved.quads;
    }
    return {
      x: e.x,
      y: e.y,
      z: e.z,
      id: e.block.id,
      states: e.block.states ?? {},
      path: e.block.path ?? null,
      modelKey: resolved.key,
    };
  });

  return {
    label: b.label,
    mode: b.mode,
    blockCount: b.grid.size,
    bounds,
    paths,
    lint: b.lint,
    models,
    blocks,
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
    const matCache = new Map();

    function getTexture(sprite) {
      if (texCache.has(sprite)) return texCache.get(sprite);
      const tex = texLoader.load("/api/texture/" + encodeURIComponent(sprite));
      tex.magFilter = THREE.NearestFilter;
      tex.minFilter = THREE.NearestFilter;
      tex.generateMipmaps = false;
      tex.colorSpace = THREE.SRGBColorSpace;
      texCache.set(sprite, tex);
      return tex;
    }

    function getMaterial(sprite, translucent, doubleSided, dimmed, highlighted) {
      const key = [sprite, translucent ? 1 : 0, doubleSided ? 1 : 0, dimmed ? 1 : 0, highlighted ? 1 : 0].join("|");
      if (matCache.has(key)) return matCache.get(key);
      const mat = new THREE.MeshLambertMaterial({
        map: getTexture(sprite),
        vertexColors: true,
        alphaTest: translucent || dimmed ? 0.0 : 0.1,
        transparent: translucent || dimmed,
        opacity: dimmed ? 0.14 : translucent ? 0.72 : 1.0,
        side: doubleSided || translucent ? THREE.DoubleSide : THREE.FrontSide,
        depthWrite: !(translucent || dimmed),
        emissive: highlighted ? new THREE.Color(0x1d4ed8) : new THREE.Color(0x000000),
        emissiveIntensity: highlighted ? 0.35 : 0,
      });
      matCache.set(key, mat);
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

      scene.add(new THREE.AmbientLight(0xffffff, 0.78));
      const sun = new THREE.DirectionalLight(0xfff8eb, 0.85);
      sun.position.set(22, 36, 18);
      scene.add(sun);
      const fill = new THREE.DirectionalLight(0x93c5fd, 0.35);
      fill.position.set(-20, 15, -18);
      scene.add(fill);

      const b = target.bounds;
      const cx = (b.minX + b.maxX + 1) / 2;
      const cy = (b.minY + b.maxY + 1) / 2;
      const cz = (b.minZ + b.maxZ + 1) / 2;
      const span = Math.max(b.maxX - b.minX + 1, b.maxY - b.minY + 1, b.maxZ - b.minZ + 1, 6);
      camera.position.set(cx + span * 1.35, cy + span * 0.95, cz + span * 1.45);
      controls.target.set(cx, cy, cz);
      controls.update();

      const gridHelper = new THREE.GridHelper(Math.max(24, span * 2), Math.max(24, span * 2), 0x334155, 0x1e293b);
      gridHelper.position.set(Math.floor(cx), b.minY, Math.floor(cz));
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
        if (hits.length > 0 && hits[0].faceIndex !== undefined) {
          const map = hits[0].object.userData.triToBlock;
          const blk = map ? map[hits[0].faceIndex] : null;
          if (blk) {
            const st = Object.entries(blk.states || {}).map(([k, v]) => k + "=" + v).join(",");
            hoverEl.textContent = "(" + blk.x + ", " + blk.y + ", " + blk.z + ")  " + blk.id + (st ? "[" + st + "]" : "") + (blk.path ? "  #" + blk.path : "");
          }
        }
      });

      const paneObj = { div, scene, camera, renderer, controls, group, label, target, idx };
      populateGroup(paneObj, target);
      return paneObj;
    }

    function populateGroup(paneObj, target) {
      while (paneObj.group.children.length) {
        const child = paneObj.group.children.pop();
        if (child.geometry) child.geometry.dispose();
      }

      // Batch all quads by material key for 60fps rendering with real Minecraft geometry
      const batches = new Map();

      for (const blk of target.blocks) {
        if (blk.y > maxYFilter) continue;
        const matched = selectedPath !== null && pathMatches(blk.path, selectedPath);
        if (selectedPath !== null && isolateMode && !matched) continue;
        const dimmed = selectedPath !== null && !matched;
        const highlighted = selectedPath !== null && matched && !isolateMode;
        const quads = target.models[blk.modelKey] || [];

        for (const q of quads) {
          const translucent = Boolean(q.translucent);
          const doubleSided = Boolean(q.doubleSided);
          const batchKey = [q.texture, translucent ? 1 : 0, doubleSided ? 1 : 0, dimmed ? 1 : 0, highlighted ? 1 : 0].join("|");
          let batch = batches.get(batchKey);
          if (!batch) {
            batch = {
              texture: q.texture,
              translucent,
              doubleSided,
              dimmed,
              highlighted,
              pos: [],
              norm: [],
              uv: [],
              col: [],
              triToBlock: [],
            };
            batches.set(batchKey, batch);
          }

          const [v0, v1, v2, v3] = q.v;
          const [u0, u1, u2, u3] = q.uv;
          const [nx, ny, nz] = q.normal;
          const [cr, cg, cb] = q.tint || [1, 1, 1];

          // Emit 2 triangles: (v0, v1, v2) and (v0, v2, v3)
          const tris = [
            [v0, u0], [v1, u1], [v2, u2],
            [v0, u0], [v2, u2], [v3, u3],
          ];
          for (const [v, u] of tris) {
            batch.pos.push(blk.x + v[0], blk.y + v[1], blk.z + v[2]);
            batch.norm.push(nx, ny, nz);
            batch.uv.push(u[0], 1 - u[1]);
            batch.col.push(cr, cg, cb);
          }
          batch.triToBlock.push(blk, blk);
        }
      }

      for (const batch of batches.values()) {
        const geo = new THREE.BufferGeometry();
        geo.setAttribute("position", new THREE.Float32BufferAttribute(batch.pos, 3));
        geo.setAttribute("normal", new THREE.Float32BufferAttribute(batch.norm, 3));
        geo.setAttribute("uv", new THREE.Float32BufferAttribute(batch.uv, 2));
        geo.setAttribute("color", new THREE.Float32BufferAttribute(batch.col, 3));
        const mat = getMaterial(batch.texture, batch.translucent, batch.doubleSided, batch.dimmed, batch.highlighted);
        const mesh = new THREE.Mesh(geo, mat);
        mesh.userData.triToBlock = batch.triToBlock;
        mesh.renderOrder = batch.translucent || batch.dimmed ? 2 : 0;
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
  assetsDir?: string;
}

export function startViewer(targets: string[], options?: ViewerOptions) {
  const port = options?.port ?? 3456;
  const assetsDir = options?.assetsDir ?? DEFAULT_ASSETS_DIR;
  const resolver = new MinecraftModelResolver(assetsDir);
  const atlas = new TextureAtlas(assetsDir);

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
        return Response.json({ targets: loaded.map((b) => serializeBuild(b, resolver)) });
      }
      if (url.pathname.startsWith("/api/texture/")) {
        const sprite = decodeURIComponent(url.pathname.slice("/api/texture/".length)).replace(/[^a-z0-9_\/]/gi, "");
        const pngBuf = atlas.getSpritePng(sprite);
        if (pngBuf) {
          return new Response(new Uint8Array(pngBuf), { headers: { "content-type": "image/png" } });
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
