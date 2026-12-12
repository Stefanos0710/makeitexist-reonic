// 3D viewer. Primary model: the exact LoD2-BY roof and wall polygons (straight, closed solids) with the aerial photo on the roofs and the Solar API data matched per roof face.
// Fallback (no LoD2 3D data imported): the measured Solar elevation grid, with roof faces fitted as planes.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Sky } from "three/addons/objects/Sky.js";

let active = null;                                   // current viewer, disposed when a new dossier is shown
const RAD = Math.PI / 180;
const b64 = (s, T) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); };
const lerp = (a, b, t) => a + (b - a) * t;
const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const dirOf = az => DIRS[Math.floor(((az % 360) + 22.5) / 45) % 8];
const SUN_RAMP = [[0.12, 0.2, 0.52], [0.18, 0.55, 0.78], [0.95, 0.85, 0.3], [0.93, 0.35, 0.14]];
const sunColor = v => { const t = Math.min(1, Math.max(0, (v - 550) / 600)) * 3, k = Math.min(2, Math.floor(t)); return SUN_RAMP[k].map((c, i) => lerp(c, SUN_RAMP[k + 1][i], t - k)); };
const PLASTER = [[0.93, 0.9, 0.84], [0.9, 0.88, 0.8], [0.86, 0.86, 0.84], [0.92, 0.84, 0.76], [0.88, 0.9, 0.86]];
const hash = s => { let h = 7; for (const c of String(s)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; };

function sunPos(lat, day, hour) {     // local solar time, equation of time ignored
  const decl = 23.44 * RAD * Math.sin(2 * Math.PI * (284 + day) / 365), ha = (hour - 12) * 15 * RAD, la = lat * RAD;
  const el = Math.asin(Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha));
  let az = Math.acos(Math.min(1, Math.max(-1, (Math.sin(decl) - Math.sin(el) * Math.sin(la)) / (Math.cos(el) * Math.cos(la)))));
  if (ha > 0) az = 2 * Math.PI - az;
  return { el, az };
}

// ---------- polygon -> triangles (3D polygon with holes; the winding is fixed against the wanted outward normal)
function newell(r) { let nx = 0, ny = 0, nz = 0; for (let i = 0; i < r.length; i++) { const a = r[i], b = r[(i + 1) % r.length]; nx += (a[1] - b[1]) * (a[2] + b[2]); ny += (a[2] - b[2]) * (a[0] + b[0]); nz += (a[0] - b[0]) * (a[1] + b[1]); } return [nx, ny, nz]; }
function triangulate(rings, want) {
  const rs = rings.map(r => { const f = r[0], l = r[r.length - 1]; return (Math.abs(f[0] - l[0]) + Math.abs(f[1] - l[1]) + Math.abs(f[2] - l[2]) < 1e-6) ? r.slice(0, -1) : r; }).filter(r => r.length >= 3);
  if (!rs.length) return null;
  let n = newell(rs[0]); const len = Math.hypot(...n); if (len < 1e-9) return null; n = n.map(v => v / len);
  const k = Math.abs(n[0]) > Math.abs(n[1]) && Math.abs(n[0]) > Math.abs(n[2]) ? 0 : Math.abs(n[1]) > Math.abs(n[2]) ? 1 : 2, u = k === 0 ? 1 : 0, v = k === 2 ? 1 : 2;
  const to2 = r => r.map(p => new THREE.Vector2(p[u], p[v]));
  const tris = THREE.ShapeUtils.triangulateShape(to2(rs[0]), rs.slice(1).map(to2)), all = rs.flat(), out = [];
  for (const [a, b, c] of tris) {
    const A = all[a], B = all[b], C = all[c], e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    out.push((cr[0] * want[0] + cr[1] * want[1] + cr[2] * want[2]) < 0 ? [A, C, B] : [A, B, C]);
  }
  return { tris: out, normal: n, area: len / 2 };
}

window.show3d = async (d, azRGB) => {
  if (active) { active.dispose(); active = null; }
  const m = d.raw.model3d || null, L = d.raw.lod2_3d || null;
  if (!m && !L) return;
  const center = m ? m.center : [d.geo.lat, d.geo.lng], kx = Math.cos(center[0] * RAD) * 111320, ky = 110540;
  const ew = m ? m.w * m.pixel_m : 150, eh = m ? m.h * m.pixel_m : 150;                   // metres covered by the aerial image
  const img = m ? await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = m.rgb; }) : null;
  const faceCol = f => f.azimuth_deg == null || f.pitch_deg < 6 ? [0.7, 0.74, 0.8] : azRGB(f.azimuth_deg).map(v => v / 255);

  // ----- renderer, scene, sky, lights
  const host = document.querySelector("#v3d");
  const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.62;
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xc9d8e6, 110, 460);
  const sky = new Sky(); sky.scale.setScalar(5000); scene.add(sky);
  Object.assign(sky.material.uniforms, { turbidity: { value: 5 }, rayleigh: { value: 1.6 }, mieCoefficient: { value: 0.004 }, mieDirectionalG: { value: 0.82 } });
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x7d8a6a, 0.9); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1de, 3.1); sun.castShadow = true;
  const sx = Math.max(ew, eh) * 0.55; Object.assign(sun.shadow.camera, { left: -sx, right: sx, top: sx, bottom: -sx, near: 1, far: 420 });
  sun.shadow.mapSize.set(4096, 4096); sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.05; scene.add(sun, sun.target);

  // ----- ground: the aerial photo fading into a plain far field; shadows fall on a transparent overlay so the photo keeps its colours
  const aerial = img ? new THREE.Texture(img) : null; if (aerial) { aerial.colorSpace = THREE.SRGBColorSpace; aerial.anisotropy = 8; aerial.needsUpdate = true; }
  const fade = document.createElement("canvas"); fade.width = fade.height = 128; { const g = fade.getContext("2d"), gr = g.createRadialGradient(64, 64, 38, 64, 64, 64); gr.addColorStop(0, "#fff"); gr.addColorStop(1, "#000"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(ew, eh).rotateX(-Math.PI / 2), aerial ? new THREE.MeshBasicMaterial({ map: aerial, alphaMap: new THREE.CanvasTexture(fade), transparent: true, toneMapped: false }) : new THREE.MeshLambertMaterial({ color: 0x9aa886 }));
  const catcher = new THREE.Mesh(new THREE.PlaneGeometry(ew, eh).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.42 })); catcher.position.y = 0.015; catcher.receiveShadow = true;
  const far = new THREE.Mesh(new THREE.CircleGeometry(900, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x8c9a78 })); far.position.y = -0.06;
  ground.renderOrder = 0; catcher.renderOrder = 1; catcher.material.depthWrite = false;   // photo first, shadows over it: both are transparent, so the draw order must not depend on camera distance
  scene.add(ground, catcher, far);

  // ----- build the model (exact LoD2 solids, else the measured surface)
  const bld = (d.raw.buildings || {}).building || {};
  const ctx = { d, m, L, center, kx, ky, ew, eh, faceCol, bld, img };
  const M = L ? buildLod(ctx) : buildDsm(ctx);
  const faces = M.faces, byId = Object.fromEntries(faces.map(f => [f.id, f]));

  // ----- materials: photo roof / flat colours, plaster walls with procedural windows
  const uHi = { value: -1 };
  const opens = (M.R && M.R.openings) || [], cutC = document.createElement("canvas"); cutC.width = cutC.height = opens.length ? 512 : 1;
  { const g = cutC.getContext("2d"); g.fillStyle = "#f00"; for (const o of opens) { g.beginPath(); o.corners.forEach(([x, z], i) => g[i ? "lineTo" : "moveTo"]((x / ew + 0.5) * 512, (z / eh + 0.5) * 512)); g.fill(); } }
  const cutTex = new THREE.CanvasTexture(cutC); cutTex.flipY = false; cutTex.minFilter = cutTex.magFilter = THREE.NearestFilter;
  const uCutShift = { value: new THREE.Vector2(0, 0) }, uCutDim = { value: new THREE.Vector2(opens.length ? ew : 1e9, opens.length ? eh : 1e9) };   // where set, the roof plane is cut away (roof terrace, loggia)
  const hook = (mat, key) => { mat.customProgramCacheKey = () => key; mat.onBeforeCompile = sh => { sh.uniforms.uHi = uHi; sh.uniforms.uCut = { value: cutTex }; sh.uniforms.uCutDim = uCutDim; sh.uniforms.uCutShift = uCutShift;
    sh.vertexShader = "attribute float faceId;\nvarying float vFace;\nvarying vec2 vXZ;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vFace = faceId; vXZ = (modelMatrix * vec4(position, 1.0)).xz;");
    sh.fragmentShader = "varying float vFace;\nvarying vec2 vXZ;\nuniform float uHi;\nuniform sampler2D uCut;\nuniform vec2 uCutDim;\nuniform vec2 uCutShift;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n if (vFace > 0.5 && texture2D(uCut, (vXZ + uCutShift) / uCutDim + 0.5).r > 0.5) discard;\n if (abs(vFace - uHi) < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.3), 0.5);"); }; return mat; };
  const roofPhoto = hook(new THREE.MeshStandardMaterial(aerial ? { map: aerial, roughness: 0.88, metalness: 0, flatShading: true, side: THREE.DoubleSide } : { color: 0x8a766b, roughness: 0.88, flatShading: true }), "roofPhoto");
  const roofColor = hook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, flatShading: true, side: THREE.DoubleSide }), "roofColor");
  let nbMesh = null; if (M.nbGeo) { nbMesh = new THREE.Mesh(M.nbGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true })); nbMesh.castShadow = nbMesh.receiveShadow = true; scene.add(nbMesh); }
  if (M.shift) ground.position.set(-M.shift[0], 0, -M.shift[1]);   // the aerial photo is displaced against LoD2: move it into the LoD2 frame
  const rg = M.roofGeo, roofMesh = new THREE.Mesh(rg, roofPhoto); roofMesh.castShadow = roofMesh.receiveShadow = true; scene.add(roofMesh);
  for (const [geo, col] of [[M.fasciaGeo, 0xf1ede5], [M.soffitGeo, 0xcfc8bc]]) if (geo) { const me = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: col, roughness: 0.8, side: THREE.DoubleSide })); me.castShadow = me.receiveShadow = true; scene.add(me); }
  const storey = Math.min(3.4, Math.max(2.6, (bld.eave_m || bld.height_m || 6) / Math.max(1, bld.floors || 2)));
  const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  wallMat.customProgramCacheKey = () => "walls";
  wallMat.onBeforeCompile = sh => {
    sh.uniforms.uStorey = { value: storey };
    sh.vertexShader = "attribute float topH;\nvarying float vTop;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vTop = topH; vWPos = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);");
    sh.fragmentShader = "uniform float uStorey;\nvarying float vTop;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n" + sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      vec2 tg = normalize(vec2(-vWN.z, vWN.x)); float u = dot(vWPos.xz, tg) / 3.0, v = vWPos.y / uStorey; vec2 cc = vec2(fract(u), fract(v));
      float ok = step(0.9, vWPos.y) * step(vWPos.y + 0.55, vTop);
      float inner = step(0.30, cc.x) * step(cc.x, 0.70) * step(0.32, cc.y) * step(cc.y, 0.80) * ok;
      float frame = step(0.24, cc.x) * step(cc.x, 0.76) * step(0.26, cc.y) * step(cc.y, 0.86) * ok;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96), frame - inner);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.11, 0.16) + 0.1 * vec3(0.45, 0.6, 0.8) * (0.5 + 0.5 * cc.y), inner);
      diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, 0.5, vWPos.y));`);
  };
  const walls = new THREE.Mesh(M.wallGeo, wallMat); walls.castShadow = walls.receiveShadow = true; scene.add(walls);
  const OB = roofObjects(M); scene.add(OB.g); if (OB.lines) scene.add(OB.lines);
  let model = null, dimsG = null;   // built on first use
  const edges = new THREE.LineSegments(M.edgeGeo, new THREE.LineBasicMaterial({ color: 0x1b2430, transparent: true, opacity: 0.5 })); scene.add(edges);

  // ----- face labels
  const label = (text, sub, x, y, z) => { const c = document.createElement("canvas"); c.width = 256; c.height = 112; const t = c.getContext("2d"); t.textAlign = "center";
    t.font = "700 52px system-ui"; t.lineWidth = 9; t.strokeStyle = "rgba(0,0,0,.75)"; t.strokeText(text, 128, 48); t.fillStyle = "#fff"; t.fillText(text, 128, 48);
    if (sub) { t.font = "600 30px system-ui"; t.lineWidth = 7; t.strokeText(sub, 128, 94); t.fillStyle = "#e9eef5"; t.fillText(sub, 128, 94); }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); sp.scale.set(6.4, 2.8, 1); sp.position.set(x, y, z); sp.renderOrder = 9; return sp; };
  const labels = new THREE.Group(); scene.add(labels);
  const putLabels = mode => { labels.clear(); const placed = [];
    if (mode === "faces") { const put = []; for (const k of (M.marks || []).slice().sort((a, b) => b.o.m2 - a.o.m2)) { const near = put.filter(q => Math.hypot(q.x - k.x, q.z - k.z) < 3.5).length; put.push(k); const sp = label(OBJ_NAME[k.o.kind], `${k.o.w.toFixed(1)} × ${k.o.l.toFixed(1)} m`, k.x, k.y + 1.4 + near * 1.7, k.z); sp.scale.multiplyScalar(0.7); labels.add(sp); placed.push([k.x, k.z]); } }
    for (const f of faces.slice().sort((a, b) => b.area_m2 - a.area_m2)) { const p = M.labelAt[f.id]; if (!p || f.area_m2 < 6) continue; if (placed.some(([x, z]) => Math.hypot(x - p[0], z - p[2]) < 3.2)) continue; placed.push([p[0], p[2]]);
      labels.add(mode === "sun" ? label(f.sun_kwh_kw ? f.sun_kwh_kw + "" : "–", "", p[0], p[1] + 1.2, p[2]) : label(Math.round(f.pitch_deg) + "°", f.azimuth_deg == null ? "flat" : dirOf(f.azimuth_deg), p[0], p[1] + 1.2, p[2])); } };

  // ----- camera
  const ctr = M.ctr, reach = M.reach, cam = new THREE.PerspectiveCamera(38, 1, 0.5, 8000), home = new THREE.Vector3(ctr.x + reach * 0.45, ctr.y + reach * 1.05, ctr.z + reach * 0.9);
  cam.position.copy(home);
  const controls = new OrbitControls(cam, renderer.domElement); controls.target.copy(ctr); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 5; controls.maxDistance = 200; controls.update();
  const size = () => { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const ro = new ResizeObserver(size); ro.observe(host); size();

  // ----- sun
  const dateSel = { value: 172 }, hourIn = { value: 14 }, sunLbl = {};   // fixed sun: 21 June, 14:00 solar time
  const setSun = () => {
    const { el, az } = sunPos(center[0], +dateSel.value, +hourIn.value), hh = Math.floor(+hourIn.value), mm = Math.round((+hourIn.value - hh) * 60);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));   // x east, z = -north
    sun.position.copy(ctr).addScaledVector(dir, 160); sun.target.position.copy(ctr); sun.target.updateMatrixWorld();
    const day = Math.max(0, Math.min(1, el / (12 * RAD))); sun.intensity = 3.1 * day; hemi.intensity = lerp(0.12, 0.9, day);
    const w = Math.min(1, el / (25 * RAD)); sun.color.setRGB(1, lerp(0.62, 0.95, w), lerp(0.4, 0.88, w));
    sky.material.uniforms.sunPosition.value.copy(dir.clone().multiplyScalar(1000)); renderer.toneMappingExposure = lerp(0.12, 0.62, day);
    sunLbl.textContent = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} solar time · ` + (el > 0 ? `sun ${Math.round(el / RAD)}° high, from ${dirOf(az / RAD)}` : "sun below the horizon");
  };
  setSun();

  // ----- modes, hover, table
  const LEG = {
    photo: `<span>Roofs: real aerial image on the exact LoD2 geometry · chimneys, dormers, skylights measured · walls and windows are generic</span><span><i class="dot" style="background:#e8d870"></i>hovered face</span>`,
    faces: `<span><i class="dot" style="background:#16844a"></i>faces south</span><span><i class="dot" style="background:#e8a014"></i>east / west</span><span><i class="dot" style="background:#567096"></i>north</span><span><i class="dot" style="background:#b3bccc"></i>flat</span><span><i class="dot" style="background:#c7c7cc"></i>other buildings</span><span><i class="dot" style="background:#f58014"></i>chimney, vent, dormer (surface model)</span><span><i class="dot" style="background:#2fc4ff"></i>skylight (aerial image)</span><span><i class="dot" style="background:#3d5cff"></i>existing panel?</span><span><i class="dot" style="background:#db1a4d"></i>roof opening</span>`,
    dims: `<span>Measured: footprint edges and heights from LoD2 (LDBV), roof objects: width × length in the roof plane, + height above the roof</span>`,
    model: "",
    sun: `<span><i class="dot" style="background:#1f3385"></i>550</span><span><i class="dot" style="background:#2e8cc7"></i></span><span><i class="dot" style="background:#f2d94d"></i></span><span><i class="dot" style="background:#ed5924"></i>1150 kWh per kWp and year (Solar API, matched per face)</span>` };
  const lawn = new THREE.MeshStandardMaterial({ color: 0x8fb070, roughness: 1 }), groundMat = ground.material, farMat = far.material, nbMat = nbMesh && nbMesh.material, clay = new THREE.MeshStandardMaterial({ color: 0xe9e5de, roughness: 0.9, flatShading: true });
  const plainWalls = new THREE.MeshStandardMaterial({ color: 0xf2eee6, roughness: 0.92, side: THREE.DoubleSide });
  const pvN = M.R ? Object.values(M.R.panels).reduce((a, v) => a + v.n, 0) : 0, kwp = pvN * 0.43;
  LEG.model = `<span>Clean model: exact LoD2 shell, roof tinted like the real covering, measured chimneys, dormers, skylights and trees · windows and door are placed per storey, not surveyed</span>` +
    (pvN ? `<span><i class="dot" style="background:#16233d"></i>${pvN} PV modules ≈ ${kwp.toFixed(1)} kWp (430 Wp, 1.13 × 1.76 m, 0.4 m edge setback, 0.3 m around roof objects, not on north faces)</span>` : "");
  const setMode = k => {
    const isModel = k === "model";
    if (isModel && !model) { model = buildModel(M, bld, M.R ? M.R.dims.eave_y : (bld.eave_m || 6)); scene.add(model.g); }
    if (k === "dims" && !dimsG) { dimsG = buildDims(M, label); scene.add(dimsG); }
    if (model) model.g.visible = isModel; if (dimsG) dimsG.visible = k === "dims";
    roofMesh.visible = !isModel; walls.material = isModel ? plainWalls : wallMat; edges.visible = !isModel;
    ground.material = isModel ? lawn : groundMat; far.material = isModel ? lawn : farMat; if (nbMesh) nbMesh.material = isModel ? clay : nbMat;
    if (OB.lines) OB.lines.visible = k === "faces" || k === "dims";
    const pvB = document.querySelector("#v3dPv"); if (pvB) pvB.style.display = isModel && pvN ? "" : "none";
    roofMesh.material = k === "photo" ? roofPhoto : roofColor;
    if (k !== "photo" && !isModel) rg.setAttribute("color", new THREE.BufferAttribute(k === "sun" ? M.cols.sun : M.cols.faces, 3));
    labels.visible = k === "faces" || k === "sun"; if (labels.visible) putLabels(k);
    document.querySelectorAll(".modes button[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === k)); document.querySelector("#v3dleg").innerHTML = LEG[k];
  };
  document.querySelectorAll(".modes button[data-mode]").forEach(b => b.onclick = () => setMode(b.dataset.mode));
  { const b = document.querySelector("#v3dPv"); if (b) b.onclick = () => { if (!model) return; model.pv.visible = !model.pv.visible; b.classList.toggle("on", model.pv.visible); }; b?.classList.add("on"); }
  document.querySelector("#v3dReset").onclick = () => { cam.position.copy(home); controls.target.copy(ctr); controls.update(); };
  document.querySelector("#v3dTop").onclick = () => { cam.position.set(ctr.x + 0.01, ctr.y + reach * 1.7, ctr.z + 0.01); controls.target.copy(ctr); controls.update(); };

  const tip = document.querySelector("#v3dtip"), ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), fidAttr = rg.getAttribute("faceId");
  const rows = () => document.querySelectorAll(".facerow");
  const show = id => { uHi.value = id; rows().forEach(r => r.classList.toggle("hot", +r.dataset.id === id)); };
  const objTxt = f => (f.objs || []).map(o => `${OBJ_NAME[o.kind]} ${o.w.toFixed(1)}×${o.l.toFixed(1)} m${o.h ? " +" + o.h.toFixed(1) + " m" : ""}`).join(", ");
  const obst = f => f.objs && f.objs.length ? `<br><span style="color:#ffb36b">${objTxt(f)}</span>` : "";
  const info = f => `<b>${f.azimuth_deg == null ? "Flat" : dirOf(f.azimuth_deg) + " (" + Math.round(f.azimuth_deg) + "°)"}, ${f.pitch_deg}° pitch</b><br>${f.area_m2} m²` + (f.eave_m ? ` · eave ${f.eave_m} m` + (f.rafter_m ? `, rafter ${f.rafter_m} m` : "") : "") + (f.sun_kwh_kw ? `<br>${f.sun_kwh_kw} kWh per kWp and year` : "") + (f.solar_pitch_deg != null ? `<br>Solar API: ${f.solar_pitch_deg}°` : "") + obst(f) + (f.pv_n ? `<br>PV layout: ${f.pv_n} modules` : "");
  renderer.domElement.addEventListener("pointermove", e => {
    const r = renderer.domElement.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, cam); const hit = ray.intersectObject(roofMesh)[0]; let id = -1;
    if (hit && hit.face) id = fidAttr.getX(hit.face.a) || -1;
    if (id > 0 && byId[id]) { tip.innerHTML = info(byId[id]); tip.style.display = "block"; tip.style.left = (e.clientX - r.left + 14) + "px"; tip.style.top = (e.clientY - r.top + 14) + "px"; } else tip.style.display = "none";
    if (id !== uHi.value) show(id);
  });
  renderer.domElement.addEventListener("pointerleave", () => { tip.style.display = "none"; show(-1); });

  const sw = f => `rgb(${faceCol(f).map(v => Math.round(v * 255)).join(",")})`, tot = faces.reduce((t, f) => t + f.area_m2, 0);
  const diff = f => f.solar_pitch_deg == null ? "–" : `${f.pitch_deg}° / ${f.solar_pitch_deg}°`;
  document.querySelector("#v3dfaces").innerHTML = faces.length ? `<table class="ftab"><thead><tr><th></th><th>Roof face</th><th>Pitch (${M.source} / Solar API)</th><th>Area</th><th>Eave × rafter</th><th>Sun per kWp·a</th><th>On the roof</th><th>PV</th></tr></thead><tbody>` +
    faces.slice().sort((a, b) => b.area_m2 - a.area_m2).map(f => `<tr class="facerow" data-id="${f.id}"><td><i class="dot" style="background:${sw(f)}"></i></td><td>${f.azimuth_deg == null ? "Flat" : dirOf(f.azimuth_deg) + " " + Math.round(f.azimuth_deg) + "°"}</td><td>${diff(f)}</td><td>${f.area_m2} m²</td><td>${f.eave_m ? f.eave_m + (f.rafter_m ? " × " + f.rafter_m : "") + " m" : "–"}</td><td>${f.sun_kwh_kw ?? "–"}</td><td>${f.objs && f.objs.length ? `<span style="color:#c4570a">${objTxt(f)}</span> · free ≈ ${Math.max(0, f.area_m2 - f.obst_m2 - f.hole_m2).toFixed(1)} m²` : "free"}</td><td>${f.pv_n || "–"}</td></tr>`).join("") +
    `</tbody></table><div class="cap">${faces.length} roof faces, ${tot.toFixed(0)} m². ${M.note} Hover a row to find the face.</div>` : `<div class="cap">${M.note}</div>`;
  rows().forEach(r => { r.onmouseenter = () => show(+r.dataset.id); r.onmouseleave = () => show(-1); });
  setMode("photo");

  let raf = 0; const loop = () => { controls.update(); renderer.render(scene, cam); raf = requestAnimationFrame(loop); }; loop();
  active = { dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); scene.traverse(o => { o.geometry?.dispose?.(); const mt_ = o.material; (Array.isArray(mt_) ? mt_ : mt_ ? [mt_] : []).forEach(x => { x.map?.dispose?.(); x.dispose(); }); }); renderer.dispose(); renderer.domElement.remove(); } };
};

// ================= primary model: exact LoD2 solids =================
function buildLod({ d, m, L, center, kx, ky, ew, eh, faceCol, img }) {
  const gz = L.ground_z, tid = L.target_id, R = d.raw.roof3d || null;
  const V = p => [(p[0] - center[1]) * kx, p[2] - gz, -(p[1] - center[0]) * ky];
  const segs = (((d.raw.solar || {}).solarPotential || {}).roofSegmentStats || []).filter(s => s.center);
  const sunOf = s => { const q = (s.stats || {}).sunshineQuantiles || []; return q.length ? Math.round(q[q.length >> 1]) : null; };
  const rp = [], ruv = [], rid = [], rcF = [], rcS = [], wp = [], wn = [], wc = [], wt = [], faces = [], labelAt = {}, ed = [];
  const tWalls = [], eaves = [], redge = new Map();   // for the clean model: target walls (windows), eaves (gutters), shared roof edges (ridge and hip caps)
  const nbRoofs = {};   // neighbour roofs: calm solid colour per building (the photo is smeared by trees and shadows there)
  const acc = { x: 0, z: 0, n: 0, top: 0, minx: 1e9, maxx: -1e9, minz: 1e9, maxz: -1e9 };
  let nextId = 1;
  for (const b of L.buildings) {
    const isT = b.id === tid, plaster = isT ? PLASTER[0] : PLASTER[hash(b.id) % PLASTER.length];
    const surf = b.surfaces.map(s => ({ t: s.t, rings: s.rings.map(r => r.map(V)) }));
    const gv = surf.filter(s => s.t === "ground").flatMap(s => s.rings[0]);
    const bc = gv.length ? [gv.reduce((a, p) => a + p[0], 0) / gv.length, gv.reduce((a, p) => a + p[2], 0) / gv.length] : [0, 0];
    for (let si = 0; si < surf.length; si++) {
      const s = surf[si];
      if (s.t === "ground") continue;
      const ring = s.rings[0], n0 = newell(ring), cen = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length, a[2] + p[2] / ring.length], [0, 0, 0]);
      let want = n0;
      if (s.t === "roof") want = n0[1] < 0 ? n0.map(v => -v) : n0;
      else { const hx = cen[0] - bc[0], hz = cen[2] - bc[1]; want = (n0[0] * hx + n0[2] * hz) < 0 ? n0.map(v => -v) : n0; }
      const T = triangulate(s.rings, want);
      if (!T) continue;
      if (s.t === "roof") {
        const nn = T.normal[1] < 0 ? T.normal.map(v => -v) : T.normal, pitch = Math.acos(Math.min(1, nn[1])) / RAD, az = pitch < 2 ? null : (Math.atan2(nn[0], -nn[2]) / RAD + 360) % 360;
        let fid = 0, F = null;
        if (isT && T.area >= 1.5) {
          fid = nextId++; F = { id: fid, si, pitch_deg: +pitch.toFixed(1), azimuth_deg: az == null ? null : +az.toFixed(1), area_m2: +T.area.toFixed(1), solar_pitch_deg: null, sun_kwh_kw: null };
          // the Solar API segment of this face: similar slope direction and slope, centre close by
          let best = null, bs = 1e9;
          for (const sg of segs) {
            const sx = (sg.center.longitude - center[1]) * kx, sz = -(sg.center.latitude - center[0]) * ky, dist = Math.hypot(sx - cen[0], sz - cen[2]);
            const da = az == null || sg.pitchDegrees < 6 ? 0 : Math.abs(((sg.azimuthDegrees - az + 540) % 360) - 180), dp = Math.abs(sg.pitchDegrees - pitch);
            if (da > 22 || dp > 12 || dist > 8) continue;
            const sc = dist + da * 0.15 + dp * 0.3; if (sc < bs) { bs = sc; best = sg; }
          }
          if (best) { F.solar_pitch_deg = +best.pitchDegrees.toFixed(1); F.sun_kwh_kw = sunOf(best); }
          faces.push(F); labelAt[fid] = [cen[0], cen[1], cen[2]];
        }
        const cf = F ? faceCol(F) : isT ? [0.6, 0.6, 0.63] : [0.78, 0.78, 0.8], cs = F && F.sun_kwh_kw ? sunColor(F.sun_kwh_kw) : isT ? [0.6, 0.6, 0.63] : [0.78, 0.78, 0.8];
        if (!isT) { (nbRoofs[b.id] ||= []).push(...T.tris); continue; }
        for (const tri of T.tris) for (const p of tri) { rp.push(p[0], p[1], p[2]); ruv.push(p[0] / ew + 0.5, 0.5 - p[2] / eh); rid.push(fid); rcF.push(...cf); rcS.push(...cs); }
        const minY = Math.min(...ring.map(q => q[1]));
        for (let i = 0; i < ring.length - 1; i++) {   // shared edges of two roof faces = ridges, hips, valleys
          const A = ring[i], B = ring[i + 1]; if (A[1] < minY + 0.15 && B[1] < minY + 0.15) continue;
          const k = [A, B].map(q => q.map(v => v.toFixed(1)).join(",")).sort().join("|"), e = redge.get(k); if (e) e.n++; else redge.set(k, { A, B, n: 1, fid });
        }
        if (!R && pitch > 10 && pitch < 75) {   // no roof3d: typical eaves overhang: a strip continuing the roof plane past each low edge (LoD2 has none; real roofs overhang ~0.4 m)
          const hz = Math.hypot(nn[0], nn[2]) || 1, ox = nn[0] / hz, oz = nn[2] / hz, OV = 0.4, drop = OV * Math.tan(pitch * RAD);
          for (let i = 0; i < ring.length - 1; i++) {
            const A = ring[i], B = ring[i + 1]; if (A[1] > minY + 0.15 || B[1] > minY + 0.15 || Math.hypot(B[0] - A[0], B[2] - A[2]) < 1) continue;
            const A2 = [A[0] + ox * OV, A[1] - drop, A[2] + oz * OV], B2 = [B[0] + ox * OV, B[1] - drop, B[2] + oz * OV], pts = [A, B, B2, A2];
            eaves.push({ A: A2, B: B2, out: [ox, oz], fid });
            const cr = (u, v, w) => { const a = [v[0] - u[0], v[1] - u[1], v[2] - u[2]], b = [w[0] - u[0], w[1] - u[1], w[2] - u[2]]; return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; };
            for (const t of [[0, 1, 2], [0, 2, 3]]) { const c = cr(pts[t[0]], pts[t[1]], pts[t[2]]), o = (c[1] >= 0) ? t : [t[0], t[2], t[1]];
              for (const k of o) { const q = pts[k]; rp.push(q[0], q[1], q[2]); ruv.push(q[0] / ew + 0.5, 0.5 - q[2] / eh); rid.push(fid); rcF.push(...cf); rcS.push(...cs); } }
          }
        }
        for (const p of ring) acc.top = Math.max(acc.top, p[1]);
        for (let i = 0; i < ring.length - 1; i++) ed.push(ring[i][0], ring[i][1] + 0.02, ring[i][2], ring[i + 1][0], ring[i + 1][1] + 0.02, ring[i + 1][2]);
      } else {
        const top = Math.max(...ring.map(p => p[1])), lowest = Math.min(...ring.map(p => p[1])), sg = Math.sign(want[0] * T.normal[0] + want[1] * T.normal[1] + want[2] * T.normal[2]) || 1;
        for (const tri of T.tris) for (const p of tri) { wp.push(p[0], p[1] < lowest + 0.05 ? p[1] - 1.2 : p[1], p[2]); wn.push(T.normal[0] * sg, T.normal[1] * sg, T.normal[2] * sg); wc.push(...plaster); wt.push(top); }
        if (isT) tWalls.push({ ring, n: [T.normal[0] * sg, T.normal[2] * sg] });
      }
      if (isT) for (const p of ring) { acc.x += p[0]; acc.z += p[2]; acc.n++; acc.minx = Math.min(acc.minx, p[0]); acc.maxx = Math.max(acc.maxx, p[0]); acc.minz = Math.min(acc.minz, p[2]); acc.maxz = Math.max(acc.maxz, p[2]); }
    }
  }
  const nbGeo = neighbourRoofs(nbRoofs, img, ew, eh);
  const trim = [], soff = [];
  if (R) {   // roof overhang (the LoD2 roof ends at the wall line): one measured eave and verge depth per house
    const fidOf = Object.fromEntries(faces.map(f => [f.si, f.id])), push3 = (pts, fid) => { const F = faces.find(f => f.id === fid), cf = F ? faceCol(F) : [0.6, 0.6, 0.63], cs = F && F.sun_kwh_kw ? sunColor(F.sun_kwh_kw) : [0.6, 0.6, 0.63];
      for (const q of pts) { rp.push(q[0], q[1], q[2]); ruv.push(q[0] / ew + 0.5, 0.5 - q[2] / eh); rid.push(fid); rcF.push(...cf); rcS.push(...cs); } };
    for (const e of R.overhangs) {   // mitred strips continuing the roof plane; fascia board along the outer edge, soffit underneath back to the wall
      const fid = fidOf[e.si] || 0, T = 0.2, dn = p => [p[0], p[1] - T, p[2]];
      push3([e.a, e.b, e.b2, e.a, e.b2, e.a2], fid);
      if (e.eave) eaves.push({ A: e.a2, B: e.b2, out: e.n, fid });
      const ia = e.eave ? [e.a[0], e.a2[1] - T, e.a[2]] : dn(e.a), ib = e.eave ? [e.b[0], e.b2[1] - T, e.b[2]] : dn(e.b);
      trim.push(e.a2, e.b2, dn(e.b2), e.a2, dn(e.b2), dn(e.a2));
      soff.push(dn(e.a2), dn(e.b2), ib, dn(e.a2), ib, ia);
    }
  }
  const SH = R ? R.shift : [0, 0];
  const objs = R ? R.obstacles : [], opens = R ? R.openings : [];
  for (const F of faces) {   // per face: obstacles found on it (from the server: DSM + photo), free area for modules
    const on = objs.filter(o => o.si === F.si), op = opens.filter(o => o.si === F.si);
    F.objs = on; F.obst_n = on.length; F.obst_m2 = +on.reduce((a, o) => a + o.m2, 0).toFixed(1); F.hole_n = op.length; F.hole_m2 = +op.reduce((a, o) => a + o.m2, 0).toFixed(1);
    const dm = R && R.dims.faces[F.si]; if (dm) { F.eave_m = dm.eave_m; F.rafter_m = dm.rafter_m; }
    const pv = R && R.panels[F.si]; F.pv_n = pv ? pv.n : 0;
  }
  for (let k = 0; k < ruv.length; k += 2) { ruv[k] += SH[0] / ew; ruv[k + 1] -= SH[1] / eh; }   // the photo is displaced by SH against the LoD2 model: sample it there
  const roofGeo = new THREE.BufferGeometry(); roofGeo.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3)); roofGeo.setAttribute("uv", new THREE.Float32BufferAttribute(ruv, 2));
  roofGeo.setAttribute("faceId", new THREE.Float32BufferAttribute(rid, 1)); roofGeo.setAttribute("color", new THREE.Float32BufferAttribute(rcF, 3)); roofGeo.computeVertexNormals();
  const wallGeo = new THREE.BufferGeometry(); wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3)); wallGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wn, 3));
  wallGeo.setAttribute("color", new THREE.Float32BufferAttribute(wc, 3)); wallGeo.setAttribute("topH", new THREE.Float32BufferAttribute(wt, 1));
  const edgeGeo = new THREE.BufferGeometry(); edgeGeo.setAttribute("position", new THREE.Float32BufferAttribute(ed, 3));
  const cx = acc.n ? acc.x / acc.n : 0, cz = acc.n ? acc.z / acc.n : 0, span = Math.max(acc.maxx - acc.minx, acc.maxz - acc.minz, 8);
  const marks = objs.map(o => { const c = o.corners.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]); return { o, x: c[0], z: c[1], y: o.top ?? Math.max(...o.base) }; });
  const trimGeo = (pts) => { if (!pts.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts.flat(), 3)); g.computeVertexNormals(); return g; };
  return { R, shift: SH, roofGeo, fasciaGeo: trimGeo(trim), soffitGeo: trimGeo(soff), wallGeo, edgeGeo, nbGeo, cols: { faces: new Float32Array(rcF), sun: new Float32Array(rcS) }, faces, labelAt, source: "LoD2", marks,
    tWalls, eaves, ridges: [...redge.values()].filter(e => e.n >= 2), byFid: Object.fromEntries(faces.map(f => [f.id, f])),
    ctr: new THREE.Vector3(cx, acc.top * 0.45, cz), reach: Math.max(26, span * 2.2),
    note: "Exact roof and wall polygons from the LoD2 building model (LDBV), each face matched to a Google Solar segment for the sun yield. Chimneys, dormers and vents are measured in the Google surface model (half-maximum footprint), skylights and existing panels in the 10 cm aerial image; sizes are in the roof plane." };
}

// ================= fallback: measured Solar surface with fitted roof planes =================
function buildDsm({ d, m, center, kx, ky, ew, eh, faceCol }) {
  const W = m.w, H = m.h, px = m.pixel_m, n = W * H, faces = (m.faces || []).map(f => ({ ...f, solar_pitch_deg: f.solar_pitch_deg ?? null }));
  const fit = Float32Array.from(b64(m.fit_b64, Int16Array), v => v / 100), hts = Float32Array.from(b64(m.heights_b64, Int16Array), v => v / 100);
  const mask = b64(m.mask_b64, Uint8Array), target = b64(m.target_b64, Uint8Array), face = b64(m.face_b64, Uint8Array);
  const X = i => (i - (W - 1) / 2) * px, Z = j => (j - (H - 1) / 2) * px;
  const roofH = new Float32Array(n);
  for (let q = 0; q < n; q++) if (mask[q]) roofH[q] = target[q] ? fit[q] : hts[q];
  const byId = Object.fromEntries(faces.map(f => [f.id, f]));
  const full = (i, j) => i >= 0 && j >= 0 && i < W - 1 && j < H - 1 && mask[j * W + i] && mask[j * W + i + 1] && mask[(j + 1) * W + i] && mask[(j + 1) * W + i + 1];
  const rp = [], ruv = [], rid = [], rcF = [], rcS = [], labelAcc = {};
  for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) {
    if (!full(i, j)) continue;
    const qa = j * W + i, qb = qa + 1, qc = qa + W, qe = qc + 1, corners = [[i, j, qa], [i + 1, j, qb], [i, j + 1, qc], [i + 1, j + 1, qe]];
    const f = face[qa] || face[qb] || face[qc] || face[qe], F = byId[f], isT = target[qa];
    const cf = F ? faceCol(F) : isT ? [0.6, 0.6, 0.63] : [0.78, 0.78, 0.8], cs = F && F.sun_kwh_kw ? sunColor(F.sun_kwh_kw) : isT ? [0.6, 0.6, 0.63] : [0.78, 0.78, 0.8];
    for (const t of [0, 2, 1, 1, 2, 3]) { const [ci, cj, q] = corners[t]; rp.push(X(ci), roofH[q], Z(cj)); ruv.push(ci / (W - 1), 1 - cj / (H - 1)); rid.push(f || 0); rcF.push(...cf); rcS.push(...cs); }
    if (f) { const a = labelAcc[f] || (labelAcc[f] = [0, 0, 0, 0]); a[0] += X(i); a[1] += roofH[qa]; a[2] += Z(j); a[3]++; }
  }
  const labelAt = {}; for (const [f, a] of Object.entries(labelAcc)) labelAt[f] = [a[0] / a[3], a[1] / a[3], a[2] / a[3]];
  const roofGeo = new THREE.BufferGeometry(); roofGeo.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3)); roofGeo.setAttribute("uv", new THREE.Float32BufferAttribute(ruv, 2));
  roofGeo.setAttribute("faceId", new THREE.Float32BufferAttribute(rid, 1)); roofGeo.setAttribute("color", new THREE.Float32BufferAttribute(rcF, 3));
  const wp = [], wn = [], wc = [], wt = [];
  const wall = (x1, z1, x2, z2, nx, nz) => {
    const i1 = Math.round(x1 / px + (W - 1) / 2), j1 = Math.round(z1 / px + (H - 1) / 2), i2 = Math.round(x2 / px + (W - 1) / 2), j2 = Math.round(z2 / px + (H - 1) / 2);
    const ta = roofH[j1 * W + i1], tb = roofH[j2 * W + i2], P = [[x1, 0, z1], [x2, 0, z2], [x2, tb, z2], [x1, ta, z1]];
    for (const tri of [[0, 1, 2], [0, 2, 3]]) {
      const e1 = [P[tri[1]][0] - P[tri[0]][0], P[tri[1]][1] - P[tri[0]][1], P[tri[1]][2] - P[tri[0]][2]], e2 = [P[tri[2]][0] - P[tri[0]][0], P[tri[2]][1] - P[tri[0]][1], P[tri[2]][2] - P[tri[0]][2]];
      const flip = ((e1[1] * e2[2] - e1[2] * e2[1]) * nx + (e1[0] * e2[1] - e1[1] * e2[0]) * nz) < 0, o = flip ? [tri[0], tri[2], tri[1]] : tri;
      for (const k of o) { wp.push(...P[k]); wn.push(nx, 0, nz); wc.push(...PLASTER[0]); wt.push(Math.max(ta, tb)); }
    }
  };
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const q = j * W + i; if (!mask[q]) continue;
    if (i < W - 1 && mask[q + 1]) { const fa = full(i, j - 1), fb = full(i, j); if (fa !== fb) wall(X(i), Z(j), X(i + 1), Z(j), 0, fa ? 1 : -1); }
    if (j < H - 1 && mask[q + W]) { const fl = full(i - 1, j), fr = full(i, j); if (fl !== fr) wall(X(i), Z(j), X(i), Z(j + 1), fl ? 1 : -1, 0); }
  }
  const wallGeo = new THREE.BufferGeometry(); wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3)); wallGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wn, 3));
  wallGeo.setAttribute("color", new THREE.Float32BufferAttribute(wc, 3)); wallGeo.setAttribute("topH", new THREE.Float32BufferAttribute(wt, 1));
  let tx = 0, tz = 0, ty = 0, cnt = 0; for (let q = 0; q < n; q++) if (target[q]) { tx += X(q % W); tz += Z((q / W) | 0); ty += roofH[q]; cnt++; }
  return { roofGeo, wallGeo, edgeGeo: new THREE.BufferGeometry(), cols: { faces: new Float32Array(rcF), sun: new Float32Array(rcS) }, faces, labelAt, source: "fit",
    ctr: new THREE.Vector3(cnt ? tx / cnt : 0, cnt ? ty / cnt / 2 : 2, cnt ? tz / cnt : 0), reach: Math.max(30, Math.sqrt(cnt * px * px) * 3.4),
    note: "Approximate: no exact LoD2 3D data imported for this area, so this is the Solar elevation grid with planes fitted to the roof (import: python -m maps_agent.import_lod2 <address>)." };
}

// ================= roof objects, clean house model, dimensions (data: d.raw.roof3d from maps_agent/roof3d.py) =================
const std = (color, o = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, side: THREE.DoubleSide, ...o });
const meshOf = (polys, material) => {   // polys: [[ [x,y,z], ... ], ...] convex, fan-triangulated
  const p = []; for (const q of polys) for (let i = 1; i < q.length - 1; i++) p.push(...q[0], ...q[i], ...q[i + 1]);
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); g.computeVertexNormals();
  const me = new THREE.Mesh(g, material); me.castShadow = me.receiveShadow = true; return me;
};
const boxOn = (w, h, d, x, y, z, rot, material) => { const me = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material); me.position.set(x, y, z); me.rotation.y = rot; me.castShadow = me.receiveShadow = true; return me; };
const beam = (A, B, r, material) => {   // cylinder from A to B
  const a = new THREE.Vector3(...A), b = new THREE.Vector3(...B), len = a.distanceTo(b), me = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 10, 1), material);
  me.position.copy(a).add(b).multiplyScalar(0.5); me.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()); me.castShadow = true; return me;
};
// a rectangle from the server: corners (x,z) with the roof-plane height at each corner; scale s around the centre (planar, so y scales too)
const rectAt = (o, s, dy) => { const C = o.corners, cx = C.reduce((a, p) => a + p[0], 0) / 4, cz = C.reduce((a, p) => a + p[1], 0) / 4, cy = o.base.reduce((a, v) => a + v, 0) / 4;
  return C.map((p, i) => [cx + (p[0] - cx) * s, cy + (o.base[i] - cy) * s + dy, cz + (p[1] - cz) * s]); };
const OBJ_COL = { chimney: 0xf58014, vent: 0xf58014, dormer: 0xf58014, skylight: 0x2fc4ff, panel: 0x3d5cff, object: 0x8a6fd1, opening: 0xdb1a4d };
const OBJ_NAME = { chimney: "chimney", vent: "vent", dormer: "dormer", skylight: "skylight", panel: "panel?", object: "object", opening: "roof opening" };

function canvasTex(w, h, draw, rep) { const c = document.createElement("canvas"); c.width = w; c.height = h; draw(c.getContext("2d"), w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; if (rep) t.wrapS = t.wrapT = THREE.RepeatWrapping; return t; }

// chimneys, vents, dormers as solids; skylights and existing panels as framed glass in the roof plane. Used in every mode.
function roofObjects(M) {
  const g = new THREE.Group(), R = M.R; if (!R) return { g, lines: null };
  const plaster = std(0xdcd5ca), capM = std(0x4d5258, { roughness: 0.6 }), metal = std(0x9aa1a8, { metalness: 0.6, roughness: 0.35 }), dark = std(0x15181c);
  const glass = std(0x223548, { roughness: 0.08, metalness: 0.55, envMapIntensity: 1 }), frameM = std(0x3a3f46, { roughness: 0.45, metalness: 0.3 }), white = std(0xf3f1ec);
  const lines = [], lineCol = [];
  const outline = (P, kind) => { const c = new THREE.Color(OBJ_COL[kind]); for (let i = 0; i < 4; i++) { const a = P[i], b = P[(i + 1) % 4]; lines.push(...a, ...b); lineCol.push(c.r, c.g, c.b, c.r, c.g, c.b); } };
  for (const o of [...R.obstacles, ...R.openings]) {
    const C = o.corners, cx = C.reduce((a, p) => a + p[0], 0) / 4, cz = C.reduce((a, p) => a + p[1], 0) / 4;
    const ux = C[1][0] - C[0][0], uz = C[1][1] - C[0][1], W = Math.hypot(ux, uz), D = Math.hypot(C[3][0] - C[0][0], C[3][1] - C[0][1]), rot = Math.atan2(-uz, ux);
    const lo = Math.min(...o.base), hi = Math.max(...o.base);
    if (o.kind === "chimney") {
      const base = lo - 0.1, H = o.top - base;
      g.add(boxOn(W, H, D, cx, base + H / 2, cz, rot, plaster), boxOn(W + 0.12, 0.09, D + 0.12, cx, o.top + 0.045, cz, rot, capM), boxOn(W * 0.45, 0.04, D * 0.45, cx, o.top + 0.1, cz, rot, dark));
      outline(C.map(p => [p[0], o.top + 0.12, p[1]]), o.kind);
    } else if (o.kind === "vent") {
      const r = Math.max(0.07, Math.min(0.25, Math.min(W, D) / 2)), base = lo - 0.05;
      g.add(beam([cx, base, cz], [cx, o.top, cz], r, metal), beam([cx, o.top, cz], [cx, o.top + 0.06, cz], r * 1.6, capM));
      outline(C.map(p => [p[0], o.top + 0.08, p[1]]), o.kind);
    } else if (o.kind === "dormer") {   // corners 0,1 upslope, 2,3 downslope (front); gable roof with the ridge running down the slope
      const top = o.top, eave = Math.max(hi + 0.2, top - Math.min(0.6, (top - lo) * 0.4)), P = (i, y) => [C[i][0], y, C[i][1]];
      const m01 = [(C[0][0] + C[1][0]) / 2, top, (C[0][1] + C[1][1]) / 2], m23 = [(C[2][0] + C[3][0]) / 2, top, (C[2][1] + C[3][1]) / 2];
      const fwd = [(C[3][0] - C[0][0]) / D, (C[3][1] - C[0][1]) / D], ov = 0.18, push = (p, k) => [p[0] + fwd[0] * k, p[1], p[2] + fwd[1] * k];
      g.add(meshOf([[P(3, o.base[3]), P(2, o.base[2]), P(2, eave), P(3, eave)], [P(0, o.base[0]), P(3, o.base[3]), P(3, eave), P(0, eave)], [P(1, o.base[1]), P(2, o.base[2]), P(2, eave), P(1, eave)], [P(3, eave), P(2, eave), m23]], white));
      g.add(meshOf([[P(0, eave), push(P(3, eave), ov), push(m23, ov), m01], [P(1, eave), m01, push(m23, ov), push(P(2, eave), ov)]], capM));
      const wy0 = o.base[3] + 0.25, wy1 = eave - 0.15, s = 0.32, wl = [C[3][0] + (C[2][0] - C[3][0]) * s, C[3][1] + (C[2][1] - C[3][1]) * s], wr = [C[3][0] + (C[2][0] - C[3][0]) * (1 - s), C[3][1] + (C[2][1] - C[3][1]) * (1 - s)];
      if (wy1 - wy0 > 0.4) g.add(meshOf([[[wl[0] + fwd[0] * 0.02, wy0, wl[1] + fwd[1] * 0.02], [wr[0] + fwd[0] * 0.02, wy0, wr[1] + fwd[1] * 0.02], [wr[0] + fwd[0] * 0.02, wy1, wr[1] + fwd[1] * 0.02], [wl[0] + fwd[0] * 0.02, wy1, wl[1] + fwd[1] * 0.02]]], glass));
      outline(C.map(p => [p[0], top + 0.05, p[1]]), o.kind);
    } else if (o.kind === "opening") {
      g.add(meshOf([C.map(p => [p[0], o.floor, p[1]])], std(0xb9b2a6)));
      outline(C.map((p, i) => [p[0], o.base[i] + 0.05, p[1]]), o.kind);
    } else {   // skylight / existing panel: frame + glass, flush in the roof plane
      g.add(meshOf([rectAt(o, 1.0, 0.05)], frameM), meshOf([rectAt(o, 0.9, 0.08)], (o.kind === "panel" || o.kind === "object") ? std(0x14203a, { roughness: 0.3, metalness: 0.3 }) : glass));
      outline(rectAt(o, 1.04, 0.12), o.kind);
    }
  }
  let lg = null;
  if (lines.length) { const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3)); geo.setAttribute("color", new THREE.Float32BufferAttribute(lineCol, 3)); lg = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ vertexColors: true, depthTest: false, transparent: true })); lg.renderOrder = 8; }
  return { g, lines: lg };
}

// the clean house: tiled roof tinted like the real covering, eaves with fascia and gutters, ridge caps, real windows and a door,
// the measured roof objects, the PV layout and the trees around. Neighbours stay plain massing.
function buildModel(M, bld, eaveY) {
  const g = new THREE.Group(), R = M.R, pv = new THREE.Group();
  const tile = canvasTex(128, 128, (c, w, h) => {
    c.fillStyle = "#fff"; c.fillRect(0, 0, w, h);
    for (let r = 0; r < 4; r++) { const y = r * 32, gr = c.createLinearGradient(0, y, 0, y + 32); gr.addColorStop(0, "#fff"); gr.addColorStop(0.75, "#e6e6e6"); gr.addColorStop(1, "#8f8f8f"); c.fillStyle = gr; c.fillRect(0, y, w, 32);
      c.fillStyle = "rgba(0,0,0,.28)"; for (let x = (r % 2) * 16; x < w + 32; x += 32) c.fillRect(x - 1, y, 2, 32); }
  }, true);
  // roof: same triangles as the photo roof, uv along the eave (u) and up the slope (v), tinted per face with the covering colour from the photo
  const pos = M.roofGeo.getAttribute("position"), fid = M.roofGeo.getAttribute("faceId"), P = [], UV = [], COL = [];
  const tint = f => { const c = R && f && R.faces[f.si] && R.faces[f.si].color; if (!c) return [0.42, 0.25, 0.2]; const col = new THREE.Color(c[0] / 255, c[1] / 255, c[2] / 255), hsl = {}; col.getHSL(hsl); col.setHSL(hsl.h, Math.min(1, hsl.s * 1.05), Math.min(0.5, Math.max(0.16, hsl.l * 0.95))); return [col.r, col.g, col.b]; };
  for (let t = 0; t < pos.count; t += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, t), b = new THREE.Vector3().fromBufferAttribute(pos, t + 1), c = new THREE.Vector3().fromBufferAttribute(pos, t + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); if (n.y < 0) n.negate();
    const U = Math.abs(n.y) > 0.995 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize(), Vd = n.clone().cross(U), col = tint(M.byFid[fid.getX(t)]);
    for (const p of [a, b, c]) { P.push(p.x, p.y, p.z); UV.push(p.dot(U) / 0.3, p.dot(Vd) / 0.34); COL.push(...col); }
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); rg.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2)); rg.setAttribute("color", new THREE.Float32BufferAttribute(COL, 3)); rg.computeVertexNormals();
  const roof = new THREE.Mesh(rg, new THREE.MeshStandardMaterial({ map: tile, vertexColors: true, roughness: 0.78, flatShading: true, side: THREE.DoubleSide })); roof.castShadow = roof.receiveShadow = true; g.add(roof);
  const ridgeM = std(0x3b2b26, { roughness: 0.7 }), gutterM = std(0xb7bcc2, { metalness: 0.7, roughness: 0.3 });
  for (const e of M.ridges) { const c = tint(M.byFid[e.fid]); g.add(beam(e.A, e.B, 0.09, std(new THREE.Color(c[0] * 0.75, c[1] * 0.75, c[2] * 0.75), { roughness: 0.7 }))); }
  for (const e of M.eaves) {   // round gutter in front of the fascia board
    const [ox, oz] = e.out, F = (p, dy, k) => [p[0] + ox * k, p[1] + dy, p[2] + oz * k];
    g.add(beam(F(e.A, -0.1, 0.09), F(e.B, -0.1, 0.09), 0.075, gutterM));
  }
  // windows: a grid per storey on every target wall, only where the whole window fits inside the wall polygon (gables get attic windows)
  const floors = Math.max(1, bld.floors || Math.round(eaveY / 2.9)), st = Math.min(3.4, Math.max(2.5, eaveY / floors));
  const win = [], longest = M.tWalls.reduce((a, w) => { const L = wallLen(w); return L > a.L ? { w, L } : a; }, { w: null, L: 0 }).w;
  for (const w of M.tWalls) {
    const nl = Math.hypot(...w.n) || 1, nx = w.n[0] / nl, nz = w.n[1] / nl, tx = -nz, tz = nx, Q = w.ring.map(p => [p[0] * tx + p[2] * tz, p[1]]), d0 = w.ring.reduce((a, p) => a + p[0] * nx + p[2] * nz, 0) / w.ring.length;
    const u0 = Math.min(...Q.map(q => q[0])), u1 = Math.max(...Q.map(q => q[0])), Lw = u1 - u0; if (Lw < 1.8) continue;
    const fits = (uc, y0, ww, hh) => [[uc - ww / 2 - 0.2, y0 - 0.15], [uc + ww / 2 + 0.2, y0 - 0.15], [uc + ww / 2 + 0.2, y0 + hh + 0.2], [uc - ww / 2 - 0.2, y0 + hh + 0.2], [uc, y0 + hh + 0.2]].every(([u, y]) => inPoly(Q, u, y));
    const ncol = Math.max(1, Math.floor((Lw - 0.6) / 2.7)), sp = Lw / ncol, put = (uc, y0, ww, hh, kind) => win.push({ x: uc * tx + d0 * nx, z: uc * tz + d0 * nz, y0, ww, hh, nx, nz, rot: Math.atan2(-tz, tx), kind });
    let door = w === longest;
    for (let f = 0; f <= floors; f++) for (let c = 0; c < ncol; c++) {
      const uc = u0 + sp * (c + 0.5), attic = f === floors, ww = attic ? 0.8 : 1.2, hh = attic ? 1.0 : 1.4, y0 = attic ? f * st + 0.5 : f * st + 0.95;
      if (door && f === 0 && c === Math.floor(ncol / 2) && [[uc - 0.75, 0.05], [uc + 0.75, 0.05], [uc + 0.75, 2.45], [uc - 0.75, 2.45]].every(([u, y]) => inPoly(Q, u, y))) { put(uc, 0, 1.1, 2.2, "door"); door = false; continue; }
      if (fits(uc, y0, ww, hh)) put(uc, y0, ww, hh, "win");
    }
  }
  const inst = (list, geo, mt, f) => {   // one instanced mesh per part; f(w) -> [size xyz, centre y, offset along the outward normal]
    if (!list.length) return; const im = new THREE.InstancedMesh(geo, mt, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion();
    list.forEach((w, i) => { const [sz, y, off] = f(w); q.setFromEuler(new THREE.Euler(0, w.rot, 0)); m4.compose(new THREE.Vector3(w.x + w.nx * off, y, w.z + w.nz * off), q, new THREE.Vector3(...sz)); im.setMatrixAt(i, m4); });
    im.castShadow = im.receiveShadow = true; g.add(im);
  };
  const unit = new THREE.BoxGeometry(1, 1, 1), frameW = std(0xf7f6f2, { roughness: 0.5 }), wins = win.filter(w => w.kind === "win"), doors = win.filter(w => w.kind === "door");
  inst(win, unit, frameW, w => [[w.ww + 0.16, w.hh + 0.16, 0.06], w.y0 + w.hh / 2, 0.03]);
  inst(wins, unit, std(0x1f3247, { roughness: 0.06, metalness: 0.6 }), w => [[w.ww, w.hh, 0.04], w.y0 + w.hh / 2, 0.07]);
  inst(wins, unit, frameW, w => [[0.07, w.hh, 0.04], w.y0 + w.hh / 2, 0.1]);
  inst(wins, unit, std(0x9ea3a8, { roughness: 0.6 }), w => [[w.ww + 0.3, 0.05, 0.2], w.y0 - 0.03, 0.1]);
  inst(doors, unit, std(0x5a3d2b, { roughness: 0.7 }), w => [[w.ww, w.hh, 0.05], w.y0 + w.hh / 2, 0.07]);
  // PV layout from the server (setback 0.4 m, 0.3 m around every obstacle): monocrystalline modules with cell grid and silver frame
  if (R) {
    const cells = canvasTex(66, 102, (c, w, h) => { c.fillStyle = "#c9ced4"; c.fillRect(0, 0, w, h); c.fillStyle = "#16233d"; c.fillRect(3, 3, w - 6, h - 6); c.strokeStyle = "rgba(150,175,215,.35)"; c.lineWidth = 1;
      for (let i = 1; i < 6; i++) { const x = 3 + i * (w - 6) / 6; c.beginPath(); c.moveTo(x, 3); c.lineTo(x, h - 3); c.stroke(); } for (let j = 1; j < 10; j++) { const y = 3 + j * (h - 6) / 10; c.beginPath(); c.moveTo(3, y); c.lineTo(w - 3, y); c.stroke(); } });
    const p = [], uv = [];
    for (const v of Object.values(R.panels)) for (const q of v.quads) { const land = v.orient === "landscape", T = land ? [[0, 1], [0, 0], [1, 0], [1, 1]] : [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { p.push(...q[k]); uv.push(...T[k]); } }
    if (p.length) { const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); pg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); pg.computeVertexNormals();
      const pm = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ map: cells, roughness: 0.25, metalness: 0.35, side: THREE.DoubleSide })); pm.castShadow = pm.receiveShadow = true; pv.add(pm); }
    // trees measured in the surface model: trunk + faceted crown, sized like the real crown
    const T = R.trees || [];
    if (T.length) {
      const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.22, 1, 7), std(0x6b4f3a), T.length), crown = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 1), std(0xffffff, { flatShading: true, roughness: 0.9 }), T.length);
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), GREENS = [0x5f8f4e, 0x4f7f45, 0x6e9a55, 0x557a3f, 0x7aa35c];
      T.forEach((t, i) => { const ch = Math.max(1.8, Math.min(t.h * 0.65, t.r * 3.2)), cy = t.h - ch / 2, tk = 1 + t.h / 14, th = t.h - ch * 0.7;   // crown ~ upper two thirds, trunk into it
        m4.compose(new THREE.Vector3(t.x, th / 2, t.z), q, new THREE.Vector3(tk, th, tk)); trunk.setMatrixAt(i, m4);
        q.setFromEuler(new THREE.Euler(0, (hash(t.x + "," + t.z) % 628) / 100, 0)); m4.compose(new THREE.Vector3(t.x, cy, t.z), q, new THREE.Vector3(t.r, ch / 2, t.r)); crown.setMatrixAt(i, m4); q.identity();
        crown.setColorAt(i, new THREE.Color(GREENS[hash(t.x + ":" + t.z) % GREENS.length])); });
      trunk.castShadow = crown.castShadow = true; crown.receiveShadow = true; g.add(trunk, crown);
    }
  }
  g.add(pv);
  return { g, pv };
}
const wallLen = w => { const nl = Math.hypot(...w.n) || 1, tx = -w.n[1] / nl, tz = w.n[0] / nl, u = w.ring.map(p => p[0] * tx + p[2] * tz); return Math.max(...u) - Math.min(...u); };
function inPoly(P, x, y) { let c = false; for (let i = 0, j = P.length - 1; i < P.length; j = i++) { const [xi, yi] = P[i], [xj, yj] = P[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) c = !c; } return c; }

// dimension lines: footprint edges (offset outward, with ticks and extension lines), eave and ridge height, object sizes
function buildDims(M, label) {
  const g = new THREE.Group(), R = M.R; if (!R) return g;
  const L = [], put = (a, b) => L.push(...a, ...b), E = R.dims.edges; if (!E.length) return g;
  const cx = E.reduce((a, e) => a + e.a[0], 0) / E.length, cz = E.reduce((a, e) => a + e.a[1], 0) / E.length, y = 0.06;
  for (const e of E) {
    const dx = e.b[0] - e.a[0], dz = e.b[1] - e.a[1], l = Math.hypot(dx, dz); let nx = -dz / l, nz = dx / l;
    const mx = (e.a[0] + e.b[0]) / 2, mz = (e.a[1] + e.b[1]) / 2; if ((mx - cx) * nx + (mz - cz) * nz < 0) { nx = -nx; nz = -nz; }
    const off = 1.3, A = [e.a[0] + nx * off, y, e.a[1] + nz * off], B = [e.b[0] + nx * off, y, e.b[1] + nz * off];
    put(A, B); put([e.a[0] + nx * 0.2, y, e.a[1] + nz * 0.2], [A[0] + nx * 0.3, y, A[2] + nz * 0.3]); put([e.b[0] + nx * 0.2, y, e.b[1] + nz * 0.2], [B[0] + nx * 0.3, y, B[2] + nz * 0.3]);
    for (const P of [A, B]) put([P[0] - (dx / l + nx) * 0.25, y, P[2] - (dz / l + nz) * 0.25], [P[0] + (dx / l + nx) * 0.25, y, P[2] + (dz / l + nz) * 0.25]);
    if (e.m >= 2.5) { const sp = label(e.m.toFixed(2) + " m", "", mx + nx * (off + 0.9), 0.6, mz + nz * (off + 0.9)); sp.scale.multiplyScalar(0.62); g.add(sp); }
  }
  // heights at the corner farthest south-east (usually facing the default camera)
  const c0 = E.map(e => e.a).reduce((a, p) => p[0] + p[1] > a[0] + a[1] ? p : a), hx = c0[0] + 1.6, hz = c0[1] + 1.6;
  put([hx, 0, hz], [hx, R.dims.ridge_y, hz]);
  for (const [h, t] of [[R.dims.eave_y, "eave"], [R.dims.ridge_y, "ridge"]]) { put([hx - 0.3, h, hz - 0.3], [hx + 0.3, h, hz + 0.3]); put([hx, h, hz], [c0[0], h, c0[1]]); const sp = label(h.toFixed(2) + " m", t, hx + 1.4, h, hz + 1.4); sp.scale.multiplyScalar(0.62); g.add(sp); }
  for (const k of M.marks) { const o = k.o, txt = o.kind === "opening" ? `${o.w.toFixed(1)} × ${o.l.toFixed(1)} m` : `${o.w.toFixed(1)} × ${o.l.toFixed(1)} m` + (o.h ? ` · +${o.h.toFixed(1)} m` : "");
    const sp = label(OBJ_NAME[o.kind], txt, k.x, k.y + 1.3, k.z); sp.scale.multiplyScalar(0.55); g.add(sp); }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(L, 3));
  const ln = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0x10161d, depthTest: false, transparent: true })); ln.renderOrder = 8; g.add(ln);
  return g;
}

// neighbour roofs: one calm colour per building, taken from the aerial image where it is roof-coloured (not green from trees), pulled toward a neutral roof tone
function neighbourRoofs(nb, img, ew, eh) {
  const ids = Object.keys(nb); if (!ids.length) return null;
  let px = null, cw = 0, ch = 0;
  if (img) { const c = document.createElement("canvas"); cw = c.width = img.naturalWidth; ch = c.height = img.naturalHeight; const g = c.getContext("2d"); g.drawImage(img, 0, 0); px = g.getImageData(0, 0, cw, ch).data; }
  const NEUTRAL = [0.44, 0.41, 0.4], pos = [], col = [], stats = (window.__v3dStats ||= {}); stats.sampled = 0; stats.neutral = 0;
  for (const id of ids) {
    const rs = [], gs = [], bs = [];
    if (px) for (const t of nb[id]) { const x = (t[0][0] + t[1][0] + t[2][0]) / 3, z = (t[0][2] + t[1][2] + t[2][2]) / 3, u = Math.floor((x / ew + 0.5) * cw), v = Math.floor((0.5 - z / eh) * ch);
      if (u < 0 || v < 0 || u >= cw || v >= ch) continue; const o = (v * cw + u) * 4, r = px[o], g = px[o + 1], b = px[o + 2]; if (g - Math.max(r, b) > 8) continue; /* clearly green = tree canopy, not roof */ rs.push(r); gs.push(g); bs.push(b); }
    const med = a => { a.sort((x, y) => x - y); return a[a.length >> 1] / 255; };
    const ok = rs.length >= 6; stats[ok ? 'sampled' : 'neutral']++;
    const c0 = ok ? [med(rs), med(gs), med(bs)] : NEUTRAL, k = 0.9 + (hash(id) % 21) / 100, c = c0.map((v, i) => Math.min(1, (0.55 * v + 0.45 * NEUTRAL[i]) * k));   // slight per-building variation; most neighbours lie outside the aerial image, so neutral is the honest base
    for (const t of nb[id]) for (const p of t) { pos.push(p[0], p[1], p[2]); col.push(...c); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); g.computeVertexNormals(); return g;
}
