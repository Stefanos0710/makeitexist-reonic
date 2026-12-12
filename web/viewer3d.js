// 3D viewer. Primary model: the exact LoD2-BY roof and wall polygons (straight, closed solids) with the aerial photo on the roofs and the Solar API data matched per roof face.
// Fallback (no LoD2 3D data imported): the measured Solar elevation grid, with roof faces fitted as planes.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Sky } from "three/addons/objects/Sky.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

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
  const loadImg = src => new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = src; });
  const R0 = d.raw.roof3d && d.raw.roof3d.ground || null, landImg = R0 ? await loadImg(R0.png).catch(() => null) : null;   // aerial ground classes for the clean model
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
  const controls = new OrbitControls(cam, renderer.domElement); controls.target.copy(ctr); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 5; controls.maxDistance = 200; controls.update(); window.__v3d = { cam, controls };
  const frameTarget = () => {   // Keep the real shell inside a narrow viewport, including off-centre and stepped houses.
    for (let i = 0; i < 3; i++) {
      cam.updateMatrixWorld();
      const fit = Math.max(1, ...(M.tWalls || []).flatMap(w => w.ring.map(p => { const q = new THREE.Vector3(...p).project(cam); return Math.max(Math.abs(q.x), Math.abs(q.y)) / 0.85; })));
      if (fit <= 1) break;
      cam.position.sub(controls.target).multiplyScalar(fit).add(controls.target); controls.update();
    }
  };
  const size = () => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return;
    const oldFit = Math.max(1, 1 / cam.aspect); renderer.setSize(w, h, false); cam.aspect = w / h;
    cam.position.sub(controls.target).multiplyScalar(Math.max(1, 1 / cam.aspect) / oldFit).add(controls.target); cam.updateProjectionMatrix(); controls.update(); frameTarget(); };
  const ro = new ResizeObserver(size); ro.observe(host); size();

  // ----- sun
  const dateSel = { value: 172 }, hourIn = { value: 14 }, sunLbl = {};   // fixed sun: 21 June, 14:00 solar time
  let sunDayV = 1; const sunDay = () => sunDayV;
  const setSun = () => {
    const { el, az } = sunPos(center[0], +dateSel.value, +hourIn.value), hh = Math.floor(+hourIn.value), mm = Math.round((+hourIn.value - hh) * 60);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));   // x east, z = -north
    sun.position.copy(ctr).addScaledVector(dir, 160); sun.target.position.copy(ctr); sun.target.updateMatrixWorld();
    const day = sunDayV = Math.max(0, Math.min(1, el / (12 * RAD))); sun.intensity = 3.1 * day; hemi.intensity = lerp(0.12, 0.9, day);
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
  const lawn = new THREE.MeshStandardMaterial({ color: 0x8fb070, roughness: 1 }), groundMat = ground.material, farMat = far.material, nbMat = nbMesh && nbMesh.material, clay = patch(new THREE.MeshStandardMaterial({ color: 0xe3ded5, roughness: 0.9, flatShading: true }), "nbClay", { cut: true });
  const pvN = M.R ? Object.values(M.R.panels).reduce((a, v) => a + v.n, 0) : 0, kwp = pvN * 0.43;
  const legModel = info => {
    const credits = (info.credits || []).map(t => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")).join(" · ") || "© Google";
    const f = info.source === "streetview" ? `facade read from a Street View photo${info.date ? " (" + info.date + ")" : ""} by an AI model (${info.rows && info.of ? info.matched + " of " + info.of + " openings placed" + (info.sides ? ", " + info.sides + " other side" + (info.sides > 1 ? "s" : "") + " from another street" : "") : "colours and materials only, window layout generic"}): an estimate, check it on site · Street View ${credits}`
      : info.source ? `facade read from a site photo by an AI model: an estimate, check it on site` : "wall colour, windows and door are generic, not surveyed";
    const lot = info.lotM2 ? ` · lot outline ${info.lotM2} m² (ALKIS Parzellarkarte, LDBV, CC BY 4.0, traced from the map)` : "";
    return `<span>Clean model: exact LoD2 shell, roof covering tinted like the real roof, measured chimneys, dormers, skylights and trees · ${f}${lot}</span>` +
      (pvN ? `<span><i class="dot" style="background:#16233d"></i>${pvN} PV modules ≈ ${kwp.toFixed(1)} kWp (430 Wp, 1.13 × 1.76 m, 0.4 m edge setback, 0.3 m around roof objects, not on north faces)</span>` : "");
  };
  LEG.model = legModel({});
  let curMode = "photo", terr = null;
  const makeTerrain = () => {
    const pal = { paved: srgb(...(R0 ? R0.paved : [165, 163, 158]).map(v => v / 255)), soil: srgb(...(R0 ? R0.soil : [150, 130, 100]).map(v => v / 255)) };
    let land = null; if (landImg) { land = new THREE.Texture(landImg); land.anisotropy = 4; land.needsUpdate = true; }
    const ao = footprintAO(M.feet || [], ew, eh);
    return { g: terrainMaterial(land, pal, ao, ew, eh, new THREE.CanvasTexture(fade)), f: terrainMaterial(null, pal, ao, ew, eh, null) };
  };
  const modelView = (heading = model?.heading, turn = 28) => {   // default: three-quarter street view, else from the south-east
    const b = heading != null ? [-Math.sin(heading * RAD), Math.cos(heading * RAD)] : [0.45, 0.9], r = turn * RAD, n = Math.hypot(...b), v = [(b[0] * Math.cos(r) - b[1] * Math.sin(r)) / n, (b[0] * Math.sin(r) + b[1] * Math.cos(r)) / n];
    const dist = reach * 0.8 * Math.max(1, 1 / cam.aspect), el = 17 * RAD; cam.position.set(ctr.x + v[0] * dist * Math.cos(el), ctr.y + dist * Math.sin(el) + 1.5, ctr.z + v[1] * dist * Math.cos(el)); controls.target.copy(ctr); controls.update(); frameTarget();
  };
  const chips = document.createElement("div"); chips.style.cssText = "position:absolute;top:8px;left:8px;right:8px;display:none;gap:6px;z-index:6;flex-wrap:wrap;justify-content:flex-end;pointer-events:none";
  const chip = (txt, fn) => { const b = document.createElement("button"); b.textContent = txt; b.style.cssText = "border:0;border-radius:99px;padding:5px 11px;font:600 12px system-ui,sans-serif;background:rgba(255,255,255,.92);color:#18202a;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.25);pointer-events:auto"; b.onclick = fn; chips.appendChild(b); return b; };
  const treeChip = chip("Trees: on", () => { if (!model) return; model.trees.visible = !model.trees.visible; treeChip.textContent = "Trees: " + (model.trees.visible ? "on" : "off"); });
  const lotChip = chip("Lot: on", () => { if (model && model.lot) { model.lot.visible = !model.lot.visible; lotChip.textContent = "Lot: " + (model.lot.visible ? "on" : "off"); } });
  const sideViews = d.raw.facade?.sides || [];
  let nextSide = 0;
  const frontChip = chip("Street side", () => { nextSide = 0; modelView(); });
  if (sideViews.length) chip("Other street", () => { modelView(sideViews[nextSide].camera.heading, 0); nextSide = (nextSide + 1) % sideViews.length; });
  host.appendChild(chips);
  const setMode = k => {
    const isModel = k === "model"; curMode = k;
    if (isModel && !model) { model = houseModel(M, ctx, renderer, sky, d.raw.parcel); scene.add(model.g); terr = makeTerrain(); LEG.model = legModel(model.info); modelView(); }
    renderer.toneMappingExposure = sunDay() * (isModel ? 0.86 : 0.62) + (1 - sunDay()) * 0.12; hemi.intensity = lerp(0.12, isModel ? 1.25 : 0.9, sunDay());
    chips.style.display = isModel ? "flex" : "none"; frontChip.style.display = isModel && model.heading != null ? "" : "none"; lotChip.style.display = isModel && model.lot ? "" : "none";
    if (k === "dims" && !dimsG) { dimsG = buildDims(M, label); scene.add(dimsG); }
    if (model) model.g.visible = isModel; if (dimsG) dimsG.visible = k === "dims";
    roofMesh.visible = !isModel; walls.material = isModel ? model.wallMat : wallMat; edges.visible = !isModel;
    ground.material = isModel ? terr.g : groundMat; far.material = isModel ? terr.f : farMat; if (nbMesh) nbMesh.material = isModel ? clay : nbMat;
    if (OB.lines) OB.lines.visible = k === "faces" || k === "dims";
    const pvB = document.querySelector("#v3dPv"); if (pvB) pvB.style.display = isModel && pvN ? "" : "none";
    roofMesh.material = k === "photo" ? roofPhoto : roofColor;
    if (k !== "photo" && !isModel) rg.setAttribute("color", new THREE.BufferAttribute(k === "sun" ? M.cols.sun : M.cols.faces, 3));
    labels.visible = k === "faces" || k === "sun"; if (labels.visible) putLabels(k);
    document.querySelectorAll(".modes button[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === k)); document.querySelector("#v3dleg").innerHTML = LEG[k];
  };
  document.querySelectorAll(".modes button[data-mode]").forEach(b => b.onclick = () => setMode(b.dataset.mode));
  { const b = document.querySelector("#v3dPv"); if (b) b.onclick = () => { if (!model) return; model.pv.visible = !model.pv.visible; b.classList.toggle("on", model.pv.visible); }; b?.classList.add("on"); }
  document.querySelector("#v3dReset").onclick = () => { if (curMode === "model" && model) return modelView(); cam.position.copy(home); controls.target.copy(ctr); controls.update(); frameTarget(); };
  document.querySelector("#v3dTop").onclick = () => { cam.position.set(ctr.x + 0.01, ctr.y + reach * 1.7, ctr.z + 0.01); controls.target.copy(ctr); controls.update(); frameTarget(); };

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
    if (id > 0 && byId[id]) {
      tip.innerHTML = info(byId[id]);
      tip.style.display = "block";
      const left = Math.max(0, Math.min(e.clientX - r.left + 14, r.width - tip.offsetWidth));
      const top = Math.max(0, Math.min(e.clientY - r.top + 14, r.height - tip.offsetHeight));
      tip.style.left = `${left}px`;
      tip.style.top = `${top}px`;
    } else tip.style.display = "none";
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

  U.uFocus.value.copy(ctr); U.uCutR.value = Math.min(13, Math.max(7.5, reach * 0.3)); let raf = 0; const loop = () => { controls.update(); U.uCam.value.copy(cam.position); renderer.render(scene, cam); raf = requestAnimationFrame(loop); }; loop();
  active = { dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); scene.traverse(o => { o.geometry?.dispose?.(); const mt_ = o.material; (Array.isArray(mt_) ? mt_ : mt_ ? [mt_] : []).forEach(x => { x.map?.dispose?.(); x.dispose(); }); }); renderer.dispose(); renderer.domElement.remove(); } };
};

function houseModel(meshes, { d, bld, center, kx, ky }, renderer, sky, parcel) {
  const facade = d.raw.facade;
  const local = camera => [(camera.lng - center[1]) * kx, -(camera.lat - center[0]) * ky];
  return buildModel(meshes, bld, meshes.R?.dims?.eave_y ?? bld.eave_m ?? 6, {
    renderer, sky, parcel, FX: facade,
    camXZ: facade?.camera ? local(facade.camera) : null,
    sides: (facade?.sides || []).map(({ answer, camera }) => ({ A: answer, cam: camera, camXZ: local(camera) })),
  });
}

function previewFrontAngle(model, faces) {
  const street = model.heading == null ? null : -model.heading * RAD;
  if (model.front) {
    const front = Math.atan2(...model.front);
    if (street === null) return front + 12 * RAD;
    // Approach the facade from the same side as the main street photo.
    const offset = Math.atan2(Math.sin(street - front), Math.cos(street - front));
    return front + THREE.MathUtils.clamp(offset, -36 * RAD, 36 * RAD);
  }
  if (street !== null) return street;
  const roof = faces.reduce((largest, face) => face.azimuth_deg != null && face.area_m2 > (largest?.area_m2 ?? 0) ? face : largest, null);
  return (roof ? 180 - roof.azimuth_deg + 12 : 12) * RAD;
}

export function renderHousePreview(d, host, { snapshot = false } = {}) {
  const lod = d.raw.lod2_3d;
  const target = lod?.buildings.find(building => building.id === lod.target_id);
  const L = target ? { ...lod, buildings: [target] } : null;
  const m = L ? null : d.raw.model3d;
  if (!L && !m) throw new Error("No building geometry");

  // Keep the overview on the open building geometry when available; the Street View facade read adds windows, doors and wall colours.
  const data = L ? { ...d, raw: { ...d.raw, solar: null, model3d: null, roof3d: null } } : d;
  const center = m?.center || [d.geo.lat, d.geo.lng];
  const ctx = {
    d: data, L, m, center, kx: Math.cos(center[0] * RAD) * 111320, ky: 110540,
    ew: m ? m.w * m.pixel_m : 150, eh: m ? m.h * m.pixel_m : 150,
    bld: d.raw.buildings?.building || {}, faceCol: () => [0.6, 0.6, 0.63], img: null, wallSkirt: 0,
  };
  // Render only the selected building. For the Solar surface, the target mask clips the surrounding roofs.
  const meshes = L ? buildLod(ctx) : buildDsm({ ...ctx, m: { ...m, mask_b64: m.target_b64 } });
  if (!meshes.roofGeo.getAttribute("position").count) throw new Error("No roof geometry for the selected building");

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: snapshot });
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.95;
  const sky = new Sky();
  sky.scale.setScalar(5000);
  sky.material.uniforms.sunPosition.value.set(-400, 550, 300);

  const model = houseModel(meshes, ctx, renderer, sky);
  model.g.remove(model.pv, model.trees);
  const walls = new THREE.Mesh(meshes.wallGeo, model.wallMat);
  walls.castShadow = walls.receiveShadow = true;
  const house = new THREE.Group();
  house.add(model.g, walls, roofObjects(meshes).g);
  for (const [geometry, color] of [[meshes.fasciaGeo, 0xf1ede5], [meshes.soffitGeo, 0xcfc8bc]]) {
    if (geometry) house.add(new THREE.Mesh(geometry, std(color)));
  }

  const bounds = new THREE.Box3().setFromObject(house);
  const size = bounds.getSize(new THREE.Vector3());
  const focus = bounds.getCenter(new THREE.Vector3());
  const span = Math.max(size.x, size.y, size.z, 1);
  const edge = Math.max(0.9, span * 0.08);
  const platform = new THREE.Mesh(new RoundedBoxGeometry(size.x + edge * 2, 1.4, size.z + edge * 2, 3, 0.35), std(0xe1e8f0));
  platform.position.set(focus.x, bounds.min.y - 0.7, focus.z);
  platform.receiveShadow = true;

  const scene = new THREE.Scene();
  const sun = new THREE.DirectionalLight(0xfff1de, 2.65);
  sun.target.position.copy(focus);
  sun.position.copy(focus).addScaledVector(new THREE.Vector3(-0.55, 1.3, 0.9), span);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.normalBias = 0.035;
  Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span, near: 0.1, far: span * 4 });

  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, span * 8);
  const azimuth = previewFrontAngle(model, meshes.faces);
  camera.position.copy(focus).addScaledVector(new THREE.Vector3(Math.sin(azimuth), 0.44, Math.cos(azimuth)), span * 3);
  camera.lookAt(focus);
  camera.updateMatrixWorld();
  // Fit the projected model instead of the empty corners of its world-space bounding box.
  const projected = new THREE.Group();
  projected.applyMatrix4(camera.matrixWorldInverse);
  projected.add(house, platform);
  const view = new THREE.Box3().setFromObject(projected, true);
  scene.add(house, platform, sun, sun.target, new THREE.HemisphereLight(0xe2edff, 0xa7a396, 1.7));
  const extent = view.getSize(new THREE.Vector3());
  const mid = view.getCenter(new THREE.Vector3());
  const draw = (width = host.clientWidth, height = host.clientHeight) => {
    if (!width || !height) return;
    const aspect = width / height;
    const halfHeight = Math.max(extent.y * 0.5, extent.x / aspect * 0.5);
    const verticalCenter = mid.y + halfHeight * 0.045;
    camera.left = mid.x - halfHeight * aspect;
    camera.right = mid.x + halfHeight * aspect;
    camera.bottom = verticalCenter - halfHeight;
    camera.top = verticalCenter + halfHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height, false);
    renderer.render(scene, camera);
  };
  const source = { lod2: Boolean(L), solar: Boolean(m), streetView: model.info.source === "streetview" };
  if (snapshot) {
    const aspect = extent.x * 1.06 / (extent.y * 1.09);
    renderer.setPixelRatio(1);
    draw(Math.max(1, Math.round(896 * Math.min(1, aspect))), Math.max(1, Math.round(896 * Math.min(1, 1 / aspect))));
    let image;
    try { image = renderer.domElement.toDataURL("image/webp", 0.86); } catch { /* fall back to the canvas */ }
    if (image?.startsWith("data:image/")) {
      renderer.dispose();
      renderer.forceContextLoss();
      return { ...source, image };
    }
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
  }
  host.prepend(renderer.domElement);
  draw();
  const observer = new ResizeObserver(() => draw());
  observer.observe(host);
  window.addEventListener("pagehide", (event) => {
    if (!event.persisted) { observer.disconnect(); renderer.dispose(); }
  });
  return source;
}

// ================= primary model: exact LoD2 solids =================
function buildLod({ d, m, L, center, kx, ky, ew, eh, faceCol, img, wallSkirt = 1.2 }) {
  const gz = L.ground_z, tid = L.target_id, R = d.raw.roof3d || null;
  const V = p => [(p[0] - center[1]) * kx, p[2] - gz, -(p[1] - center[0]) * ky];
  const segs = (((d.raw.solar || {}).solarPotential || {}).roofSegmentStats || []).filter(s => s.center);
  const sunOf = s => { const q = (s.stats || {}).sunshineQuantiles || []; return q.length ? Math.round(q[q.length >> 1]) : null; };
  const rp = [], ruv = [], rid = [], rcF = [], rcS = [], wp = [], wn = [], wc = [], wt = [], wi = [], feet = [], faces = [], labelAt = {}, ed = [];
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
      if (s.t === "ground") { feet.push({ t: isT, ring: s.rings[0] }); continue; }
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
        for (const tri of T.tris) for (const p of tri) { wp.push(p[0], p[1] < lowest + 0.05 ? p[1] - wallSkirt : p[1], p[2]); wn.push(T.normal[0] * sg, T.normal[1] * sg, T.normal[2] * sg); wc.push(...plaster); wt.push(top); wi.push(isT ? 1 : 0); }
        if (isT) tWalls.push({ ring, n: [T.normal[0] * sg, T.normal[2] * sg] });
      }
      if (isT) for (const p of ring) { acc.x += p[0]; acc.z += p[2]; acc.n++; acc.minx = Math.min(acc.minx, p[0]); acc.maxx = Math.max(acc.maxx, p[0]); acc.minz = Math.min(acc.minz, p[2]); acc.maxz = Math.max(acc.maxz, p[2]); }
    }
  }
  const nbGeo = neighbourRoofs(nbRoofs, img, ew, eh);
  const trim = [], soff = [];
  if (R) {   // roof overhang (the LoD2 roof ends at the wall line): one measured eave and verge depth per house
    const fidOf = Object.fromEntries(faces.map(f => [f.si, f.id])), push3 = (pts, fid, src) => { const F = faces.find(f => f.id === fid), cf = F ? faceCol(F) : [0.6, 0.6, 0.63], cs = F && F.sun_kwh_kw ? sunColor(F.sun_kwh_kw) : [0.6, 0.6, 0.63];
      for (const [k, q] of pts.entries()) { const t = src ? src[k] : q; rp.push(q[0], q[1], q[2]); ruv.push(t[0] / ew + 0.5, 0.5 - t[2] / eh); rid.push(fid); rcF.push(...cf); rcS.push(...cs); } };
    for (const e of R.overhangs) {   // mitred strips continuing the roof plane; fascia board along the outer edge, soffit underneath back to the wall
      const fid = fidOf[e.si] || 0, T = 0.2, dn = p => [p[0], p[1] - T, p[2]];
      const ins = p => [p[0] - e.n[0] * 0.35, 0, p[2] - e.n[1] * 0.35], ua = ins(e.a), ub = ins(e.b);   // the photo past the roof edge shows trees and ground: smear the roof colour just inside the edge over the strip
      push3([e.a, e.b, e.b2, e.a, e.b2, e.a2], fid, [ua, ub, ub, ua, ub, ua]);
      if (e.eave) eaves.push({ A: e.a2, B: e.b2, a: e.a, b: e.b, out: e.n, fid });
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
  wallGeo.setAttribute("color", new THREE.Float32BufferAttribute(wc, 3)); wallGeo.setAttribute("topH", new THREE.Float32BufferAttribute(wt, 1)); wallGeo.setAttribute("isT", new THREE.Float32BufferAttribute(wi, 1));
  const edgeGeo = new THREE.BufferGeometry(); edgeGeo.setAttribute("position", new THREE.Float32BufferAttribute(ed, 3));
  const cx = acc.n ? acc.x / acc.n : 0, cz = acc.n ? acc.z / acc.n : 0, span = Math.max(acc.maxx - acc.minx, acc.maxz - acc.minz, 8);
  const marks = objs.map(o => { const c = o.corners.reduce((a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4], [0, 0]); return { o, x: c[0], z: c[1], y: o.top ?? Math.max(...o.base) }; });
  const trimGeo = (pts) => { if (!pts.length) return null; const g = new THREE.BufferGeometry(); g.setAttribute("position", new THREE.Float32BufferAttribute(pts.flat(), 3)); g.computeVertexNormals(); return g; };
  return { R, feet, shift: SH, roofGeo, fasciaGeo: trimGeo(trim), soffitGeo: trimGeo(soff), wallGeo, edgeGeo, nbGeo, cols: { faces: new Float32Array(rcF), sun: new Float32Array(rcS) }, faces, labelAt, source: "LoD2", marks,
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
  wallGeo.setAttribute("isT", new THREE.BufferAttribute(new Float32Array(wt.length).fill(1), 1));
  let tx = 0, tz = 0, ty = 0, cnt = 0; for (let q = 0; q < n; q++) if (target[q]) { tx += X(q % W); tz += Z((q / W) | 0); ty += roofH[q]; cnt++; }
  return { roofGeo, wallGeo, edgeGeo: new THREE.BufferGeometry(), cols: { faces: new Float32Array(rcF), sun: new Float32Array(rcS) }, faces, byFid: byId, labelAt, source: "fit",
    tWalls: [], eaves: [], ridges: [],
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

// ================= procedural look =================
// World-space patterns on MeshStandardMaterial: three's lights, shadows, tone mapping and fog stay, only the surface colour is computed.
// patch() injects vWP / vWN (world position / normal, instancing aware) and a colour block into the standard shader.
const GLSL = `
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float n2(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h21(i), h21(i + vec2(1.0, 0.0)), f.x), mix(h21(i + vec2(0.0, 1.0)), h21(i + vec2(1.0, 1.0)), f.x), f.y); }
float fbm2(vec2 p) { return 0.55 * n2(p) + 0.3 * n2(p * 2.1 + 3.7) + 0.15 * n2(p * 4.3 + 9.1); }
float jnt(float x, float w) { float f = min(fract(x), 1.0 - fract(x)), s = fwidth(x); return mix(smoothstep(w, w + s, f), 1.0 - 2.0 * w, clamp(s * 2.5, 0.0, 1.0)); }`;
// trees and neighbours fade out (screen-door) where they stand between the camera and the house, so the house is never hidden behind a crown
const U = { uCam: { value: new THREE.Vector3() }, uFocus: { value: new THREE.Vector3() }, uCutR: { value: 6.5 } };
const CUT = `uniform vec3 uCam; uniform vec3 uFocus; uniform float uCutR;
void cutout() { vec3 d = uFocus - uCam; float t = dot(vWP - uCam, d) / dot(d, d); if (t <= 0.0 || t >= 0.97) return;
  float fade = 1.0 - smoothstep(uCutR * 0.72, uCutR, length(uCam + d * t - vWP));
  if (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) < fade) discard; }`;
function patch(mat, key, { uni = {}, vary = "", vert = "", head = "", frag = "", cut = false } = {}) {
  mat.customProgramCacheKey = () => key;
  mat.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, uni, cut ? U : {});
    sh.vertexShader = `varying vec3 vWP;\nvarying vec3 vWN;\n${vary}\n` + sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>
      vec4 _wp = vec4(transformed, 1.0); vec3 _wn = objectNormal;
      #ifdef USE_INSTANCING
        _wp = instanceMatrix * _wp; _wn = mat3(instanceMatrix) * _wn;
      #endif
      vWP = (modelMatrix * _wp).xyz; vWN = normalize(mat3(modelMatrix) * _wn);
      ${vert}`);
    sh.fragmentShader = `varying vec3 vWP;\nvarying vec3 vWN;\n${GLSL}\n${cut ? CUT : ""}\n${head}\n` + sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>\n${cut ? `if (${cut === true ? "true" : cut}) cutout();` : ""}\n{\n${frag}\n}`);
  };
  return mat;
}
const srgb = (r, g, b) => new THREE.Color().setRGB(r, g, b, THREE.SRGBColorSpace);
const hexRGB = h => /^#[0-9a-f]{6}$/i.test(h || "") ? [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255) : null;
const colHex = (h, dflt) => { const c = hexRGB(h) || hexRGB(dflt); return srgb(...c); };
const KIND = { render: 0, brick: 1, clinker: 2, timber: 3, siding: 4, stone: 5, other: 0 };
const COVER = { clay_tile: 0, concrete_tile: 0, other: 0, slate: 1, shingle: 1, metal: 2, flat: 0 };

// walls: brick / clinker / timber / siding / stone / render, an optional different cladding above the first storey, a plinth band; neighbours stay calm plaster
function facadeMaterial(L) {
  const up = L.upKind != null;
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, side: THREE.DoubleSide }), "facade", {
    uni: { uC: { value: L.color }, uCU: { value: L.upColor || L.color }, uPC: { value: L.plinth || L.color }, uSplit: { value: up ? L.split : 1e4 }, uPl: { value: L.plinth ? 1 : 0 },
      uK: { value: L.kind }, uKU: { value: up ? L.upKind : L.kind } },
    vary: "attribute float isT;\nvarying float vT;", vert: "vT = isT;",
    head: `uniform vec3 uC, uCU, uPC; uniform float uSplit, uPl; uniform int uK, uKU; varying float vT;
      vec3 wallPattern(int kind, vec3 base, vec3 p, vec3 n) {
        vec3 t = normalize(vec3(-n.z, 0.0, n.x)); vec2 uv = vec2(dot(p, t), p.y);
        if (kind == 1 || kind == 2) {
          vec2 b = vec2(uv.x / 0.24, uv.y / 0.0715); b.x += 0.5 * mod(floor(b.y), 2.0);
          float solid = jnt(b.x, 0.03) * jnt(b.y, 0.09);
          vec3 brick = base * (0.74 + 0.5 * h21(floor(b))) * (0.92 + 0.16 * n2(uv * 40.0));
          if (kind == 2) brick *= mix(0.78, 1.12, h21(floor(b) + 7.0));
          return mix(vec3(0.40, 0.37, 0.32), brick, solid);
        }
        if (kind == 3 || kind == 4) {
          float bh = kind == 3 ? 0.14 : 0.17, f = fract(uv.y / bh);
          float k = mix(0.9 + 0.16 * (1.0 - f) - 0.3 * smoothstep(0.86, 0.98, f), 0.95, clamp(fwidth(uv.y / bh) * 2.0, 0.0, 1.0));
          float grain = kind == 3 ? 0.88 + 0.24 * n2(vec2(uv.x * 2.0, uv.y * 40.0)) : 0.97 + 0.06 * n2(uv * vec2(3.0, 40.0));
          return base * k * grain;
        }
        if (kind == 5) {
          vec2 s = uv / vec2(0.5, 0.22); s.x += 0.5 * mod(floor(s.y), 2.0);
          float solid = jnt(s.x, 0.035) * jnt(s.y, 0.07);
          return mix(vec3(0.17), base * (0.7 + 0.5 * h21(floor(s))) * (0.9 + 0.2 * n2(uv * 22.0)), solid);
        }
        return base * 1.08 * (0.935 + 0.08 * n2(uv * 120.0) + 0.05 * n2(uv * 9.0)) * (0.965 + 0.07 * n2(vec2(uv.x * 2.5, uv.y * 0.5)));
      }`,
    frag: `vec3 col = diffuseColor.rgb * 0.86;
      if (vT > 0.5) {
        bool hi = vWP.y > uSplit;
        col = wallPattern(hi ? uKU : uK, hi ? uCU : uC, vWP, vWN);
        float pl = (1.0 - smoothstep(0.30, 0.42, vWP.y)) * uPl;
        col = mix(col, uPC * (0.92 + 0.16 * n2(vWP.xz * 9.0 + vWP.y * 9.0)), pl);
      }
      diffuseColor.rgb = col * mix(0.78, 1.0, smoothstep(0.0, 0.7, vWP.y));`,
    cut: "vT < 0.5" });
}

// roof covering: per-tile tone, grooves and overlap shadow (clay / concrete), slates, standing seam metal, gravel on flat roofs, faint weathering
function roofMaterial(cov) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.78, flatShading: true, side: THREE.DoubleSide }), "roofTile", {
    uni: { uCov: { value: cov } }, vary: "varying vec2 vTU;", vert: "vTU = uv;",
    head: `uniform int uCov; varying vec2 vTU;
      vec3 roofPattern(vec3 base) {
        if (vWN.y > 0.985) return base * (0.8 + 0.32 * h21(floor(vWP.xz * 55.0))) * (0.94 + 0.12 * fbm2(vWP.xz * 0.8));
        vec2 t = vTU; float wea = fbm2(vWP.xz * 0.35 + vWP.y * 0.2); vec3 c = base;
        if (uCov == 0) {
          float row = floor(t.y), f = fract(t.y), col = floor(t.x);
          float lap = mix(0.8, 1.0, smoothstep(0.0, 0.7, f)) * (1.0 - 0.5 * smoothstep(0.9, 1.0, f));
          c = base * (0.8 + 0.34 * h21(vec2(col, row))) * (0.9 + 0.1 * cos(fract(t.x) * 6.28318)) * lap * mix(0.72, 1.0, jnt(t.x, 0.025));
        } else if (uCov == 1) {
          vec2 s = vec2(t.x * 1.9 + 0.5 * mod(floor(t.y * 3.0), 2.0), t.y * 3.0);
          float f = fract(s.y);
          c = base * (0.78 + 0.36 * h21(floor(s))) * mix(0.8, 1.0, smoothstep(0.0, 0.6, f)) * (1.0 - 0.45 * smoothstep(0.88, 1.0, f)) * mix(0.7, 1.0, jnt(s.x, 0.03));
        } else {
          c = base * (0.9 + 0.1 * n2(vec2(t.x * 14.0, t.y * 0.3))) * mix(0.62, 1.0, jnt(t.x * 0.75, 0.035));
        }
        float moss = smoothstep(0.55, 0.9, wea) * (1.0 - smoothstep(-0.3, 0.2, vWN.z)) * 0.5;      // north faces gather a little green
        return mix(c * (0.9 + 0.16 * wea), c * vec3(0.78, 0.95, 0.7), moss);
      }`,
    frag: "diffuseColor.rgb = roofPattern(diffuseColor.rgb);" });
}

// ground: lawn (blotches, tufts, blades), paving with slab joints, gravel / soil, water; weights from the server's aerial classification
function terrainMaterial(land, pal, ao, ew, eh, fadeTex) {
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, transparent: !!fadeTex, alphaMap: fadeTex || null });
  return patch(m, "terrain" + (land ? "L" : "F"), {
    uni: { uLand: { value: land }, uAO: { value: ao }, uExt: { value: new THREE.Vector2(ew, eh) }, uHas: { value: land ? 1 : 0 },
      uPave: { value: pal.paved }, uSoil: { value: pal.soil } },
    vary: "varying vec2 vLU;", vert: "vLU = uv;",
    head: `uniform sampler2D uLand, uAO; uniform vec2 uExt; uniform float uHas; uniform vec3 uPave, uSoil; varying vec2 vLU;`,
    frag: `vec2 q = vWP.xz; vec4 w = uHas > 0.5 ? smoothstep(0.38, 0.62, texture2D(uLand, vLU)) : vec4(0.0);
      float patches = n2(q * 0.45), tufts = n2(q * 7.0), blades = n2(q * vec2(60.0, 24.0));
      vec3 lawn = mix(vec3(0.075, 0.2, 0.04), vec3(0.14, 0.3, 0.06), patches) * (0.72 + 0.3 * tufts + 0.3 * blades);
      lawn = mix(lawn, lawn * vec3(1.2, 1.1, 0.7), smoothstep(0.55, 0.85, n2(q * 0.9 + 7.0)));
      vec3 pave = uPave * (0.9 + 0.12 * n2(q * 35.0) + 0.1 * n2(q * 1.3)) * mix(0.78, 1.0, jnt(q.x / 2.3, 0.006) * jnt(q.y / 2.3, 0.006));
      vec3 soil = uSoil * (0.8 + 0.3 * h21(floor(q * 38.0))) * (0.92 + 0.12 * n2(q * 3.0));
      vec3 water = vec3(0.07, 0.18, 0.25);
      float lw = clamp(1.0 - w.r - w.g - w.b, 0.0, 1.0);
      vec3 col = lawn * lw + pave * w.r + soil * w.g + water * w.b;
      float ao = texture2D(uAO, vec2(vWP.x / uExt.x + 0.5, 0.5 - vWP.z / uExt.y)).r;
      diffuseColor.rgb = col * mix(0.5, 1.0, ao);` });
}

// footprint ambient occlusion: the building outlines blurred, white = open ground
function footprintAO(feet, ew, eh) {
  const S = 512, c = document.createElement("canvas"); c.width = c.height = S; const g = c.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, 0, S, S); g.filter = `blur(${Math.max(2, Math.round(S / ew * 2.2))}px)`; g.fillStyle = "#000";
  for (const f of feet) { g.beginPath(); f.ring.forEach(([x, , z], i) => g[i ? "lineTo" : "moveTo"]((x / ew + 0.5) * S, (z / eh + 0.5) * S)); g.fill(); }
  const t = new THREE.CanvasTexture(c); t.flipY = false; return t;
}

// ================= trees =================
// broadleaf: a lumpy main crown with satellite lobes; conifer: stacked cones; leaf speckle in the shader, colour from the aerial image
function lumpyGeo(seed) {
  const g = new THREE.IcosahedronGeometry(1, 2), p = g.getAttribute("position"), n = g.getAttribute("normal"), col = [], v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const d = 0.5 * Math.sin(2.3 * v.x + seed) * Math.sin(2.9 * v.y + 0.7 * seed) * Math.sin(2.6 * v.z + 2) + 0.3 * Math.sin(5.1 * v.x + 0.4) * Math.sin(4.3 * v.y + seed) * Math.sin(5.7 * v.z + 1.1);
    const r = 1 + 0.26 * d, y = v.y < -0.35 ? v.y * 0.72 : v.y;
    p.setXYZ(i, v.x * r, y * r, v.z * r); n.setXYZ(i, v.x, v.y, v.z); const k = 0.62 + 0.38 * (v.y * 0.5 + 0.5); col.push(k, k, k);
  }
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3)); return g;
}
function leafMaterial(conifer) {
  return patch(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: false }), conifer ? "leafC" : "leafB", {
    cut: true, frag: `float sp = n2(vWP.xz * 3.3 + vWP.y * 2.1) * 0.6 + n2(vWP.xz * 9.0 - vWP.y * 7.0) * 0.4;
      diffuseColor.rgb *= (${conifer ? "0.8 + 0.4" : "0.7 + 0.55"} * sp) * (0.86 + 0.24 * vWN.y);` });
}
const GREENS = [[0.37, 0.56, 0.3], [0.31, 0.5, 0.27], [0.43, 0.6, 0.33], [0.33, 0.48, 0.25], [0.48, 0.64, 0.36]], DARKG = [[0.17, 0.3, 0.2], [0.14, 0.26, 0.18], [0.2, 0.33, 0.22]];
function buildTrees(T) {
  const g = new THREE.Group(); if (!T.length) return g;
  const br = T.filter(t => !t.conifer), co = T.filter(t => t.conifer), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), c = new THREE.Color();
  const tint = (t, pal) => {   // palette green nudged by the lightness / saturation of the crown in the aerial image (its hue is cool in shade, so only a third of it is used)
    const b = pal[hash(t.x + ":" + t.z) % pal.length], k = t.tone ? srgb(...t.tone.map(v => v / 255)) : null; c.setRGB(...b);
    if (k) { const a = {}, z = {}; c.getHSL(a); k.getHSL(z); c.setHSL(a.h + (z.h - a.h) * 0.12, Math.min(0.7, a.s * (0.8 + z.s * 0.6)), Math.min(0.55, Math.max(0.12, a.l * (0.75 + z.l * 1.1)))); } return c.clone(); };
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.14, 0.24, 1, 7), patch(std(0x6b4f3a), "trunk", { cut: true }), T.length); let ti = 0;
  const lobes = [], tiers = [];
  for (const t of br) {
    const ch = Math.max(1.8, Math.min(t.h * 0.65, t.r * 3.2)), cy = t.h - ch / 2, th = t.h - ch * 0.62, ph = (hash(t.x + "," + t.z) % 628) / 100, col = tint(t, GREENS);
    m4.compose(new THREE.Vector3(t.x, th / 2, t.z), q.identity(), new THREE.Vector3(1 + t.h / 16, th, 1 + t.h / 16)); trunk.setMatrixAt(ti++, m4);
    lobes.push({ p: [t.x, cy, t.z], s: [t.r, ch / 2, t.r], ry: ph, col });
    for (let k = 0; k < 3; k++) { const a = ph + k * 2.094 + 0.5, o = t.r * 0.55, s = 0.66 - k * 0.04; lobes.push({ p: [t.x + Math.cos(a) * o, cy + ch * (0.12 - 0.14 * k), t.z + Math.sin(a) * o], s: [t.r * s, ch / 2 * (0.74 - 0.04 * k), t.r * s], ry: ph + k, col: col.clone().offsetHSL(0, 0, (k - 1) * 0.025) }); }
  }
  for (const t of co) {
    const th = Math.min(2.2, t.h * 0.15), body = t.h - th, col = tint(t, DARKG);
    m4.compose(new THREE.Vector3(t.x, th / 2, t.z), q.identity(), new THREE.Vector3(1, th, 1)); trunk.setMatrixAt(ti++, m4);
    for (let k = 0; k < 4; k++) tiers.push({ p: [t.x, th + body * (0.2 + k * 0.2) , t.z], s: [t.r * (1.05 - k * 0.22), body * 0.36, t.r * (1.05 - k * 0.22)], ry: k * 0.9, col });
  }
  trunk.count = ti; trunk.castShadow = true; g.add(trunk);
  const add = (list, geo, mat) => { if (!list.length) return; const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((l, i) => { q.setFromEuler(e.set(0, l.ry, 0)); m4.compose(new THREE.Vector3(...l.p), q, new THREE.Vector3(...l.s)); im.setMatrixAt(i, m4); im.setColorAt(i, l.col); }); im.castShadow = im.receiveShadow = true; g.add(im); };
  const lg = [lumpyGeo(0.3), lumpyGeo(2.1), lumpyGeo(4.4)];
  lg.forEach((geo, k) => add(lobes.filter((_, i) => i % 3 === k), geo, leafMaterial(false)));
  const cone = new THREE.ConeGeometry(1, 1, 10, 1).translate(0, 0.5, 0), cc = []; for (let i = 0; i < cone.getAttribute("position").count; i++) { const k = 0.6 + 0.4 * cone.getAttribute("position").getY(i); cc.push(k, k, k); } cone.setAttribute("color", new THREE.Float32BufferAttribute(cc, 3));
  add(tiers, cone, leafMaterial(true));
  return g;
}

// the lot outline (ALKIS Parzellarkarte, traced by maps_agent/parcel.py) as a thin white ribbon on the ground
function lotRibbon(P) {
  if (!P || !P.lot || P.lot.length < 3) return null;
  const pos = [], idx = [], w = 0.14, y = 0.07, n = P.lot.length;
  for (let i = 0; i < n; i++) {
    const a = P.lot[i], b = P.lot[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1, nx = -dz / L * w, nz = dx / L * w, k = pos.length / 3;
    pos.push(a[0] - nx, y, a[1] - nz, a[0] + nx, y, a[1] + nz, b[0] + nx, y, b[1] + nz, b[0] - nx, y, b[1] - nz); idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
  }
  const geo = new THREE.BufferGeometry(); geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3)); geo.setIndex(idx);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xfaf6ea, side: THREE.DoubleSide })); m.renderOrder = 2; return m;
}

// ================= facade layout =================
// Where windows, door and garage go. Front = the wall(s) facing the camera of the photo (Street View heading), else the longest wall. The vision model gives
// positions as fractions of the building width; they are laid onto the real LoD2 wall and dropped where they do not fit inside it. All other walls get a plain rhythm.
function layoutOpenings(M, bld, eaveY, A, cam, camXZ, sides = []) {
  let floors = Math.max(1, bld.floors || Math.round(eaveY / 2.9)), st = Math.min(3.4, Math.max(2.5, eaveY / floors)); const RAD_ = Math.PI / 180;
  const walls = M.tWalls.map(w => { const nl = Math.hypot(...w.n) || 1, nx = w.n[0] / nl, nz = w.n[1] / nl, rx = nz, rz = -nx, Q = w.ring.map(p => [p[0] * rx + p[2] * rz, p[1]]);
    return { w, nx, nz, rx, rz, Q, d0: w.ring.reduce((a, p) => a + p[0] * nx + p[2] * nz, 0) / w.ring.length, u0: Math.min(...Q.map(q => q[0])), u1: Math.max(...Q.map(q => q[0])) }; });
  const longest = walls.reduce((a, o) => o.u1 - o.u0 > a.L ? { o, L: o.u1 - o.u0 } : a, { o: null, L: 0 }).o;
  if (!longest) return { items: [], front: [], matched: 0, of: 0 };
  const items = [], inside = (Q, uc, y0, ww, hh) => [[uc - ww / 2 - 0.15, y0 < 0.3 ? 0.03 : y0 - 0.1], [uc + ww / 2 + 0.15, y0 < 0.3 ? 0.03 : y0 - 0.1], [uc + ww / 2 + 0.15, y0 + hh + 0.15], [uc - ww / 2 - 0.15, y0 + hh + 0.15], [uc, y0 + hh + 0.15]].every(([u, y]) => inPoly(Q, u, y));
  const put = (o, uc, y0, ww, hh, kind) => items.push({ kind, x: uc * o.rx + o.d0 * o.nx, z: uc * o.rz + o.d0 * o.nz, y0, ww, hh, nx: o.nx, nz: o.nz, rot: Math.atan2(-o.rz, o.rx) });
  let matched = 0, of = 0, placedDoor = false, doorInPhoto = false, rowsAny = false, sidesUsed = 0; const claimed = new Set();   // claimed = walls a photo decided: no generic windows there
  // One look per direction: the street side first, then (corner houses) the other sides seen from a second street. A later look never touches a wall an earlier one claimed.
  const run = (A, cam, camXZ, main) => {
    const want = cam && cam.heading != null ? [-Math.sin(cam.heading * RAD_), Math.cos(cam.heading * RAD_)] : [longest.nx, longest.nz], rf = [want[1], -want[0]];
    const visible = walls.filter(o => {
      const uc = (o.u0 + o.u1) / 2, dx = camXZ && camXZ[0] - (uc * o.rx + o.d0 * o.nx), dz = camXZ && camXZ[1] - (uc * o.rz + o.d0 * o.nz);
      const facing = camXZ ? (dx * o.nx + dz * o.nz) / Math.max(1e-6, Math.hypot(dx, dz)) : o.nx * want[0] + o.nz * want[1];
      return facing > (camXZ ? 0.25 : 0.9) && o.u1 - o.u0 > 1.2;
    });
    const front = visible.filter(o => !claimed.has(o));
    const ok = !!(A && A.layout_ok && front.length), nr = ok && A.rows ? A.rows.length : 0, stR = nr ? eaveY / nr : 0, rows = nr && stR >= 2.3 && stR <= 3.6 ? A.rows : null;   // positions only from a clear, confident photo whose levels fit the eave height
    if (rows && main) { st = stR; floors = nr; }
    const stL = rows ? stR : st, m0 = matched;
    if (ok && A.door) doorInPhoto = true;
    if (ok) {
      const P = visible.flatMap(o => o.w.ring.map(p => p[0] * rf[0] + p[2] * rf[1])), S0 = Math.min(...P), S1 = Math.max(...P), SW = S1 - S0;
      // Street View: the model's x is a fraction of the house width IN THE PHOTO (corner to corner), so it is cast from the camera onto the wall (perspective, oblique views);
      // a site photo (no camera position) is taken as a straight-on elevation
      const tH = cam && cam.fov && camXZ ? Math.tan(cam.fov * RAD_ / 2) : 0, dep = p => -((p[0] - camXZ[0]) * want[0] + (p[2] - camXZ[1]) * want[1]), lat = p => (p[0] - camXZ[0]) * rf[0] + (p[2] - camXZ[1]) * rf[1];
      const nd = tH ? visible.flatMap(o => o.w.ring).filter(p => dep(p) > 2).map(p => lat(p) / dep(p) / tH) : [], n0 = Math.min(...nd), n1 = Math.max(...nd), persp = nd.length > 1 && n1 - n0 > 0.05;
      const hitU = (lo, hi, f) => {   // image fraction f across the house -> position along this wall
        if (!persp) return lo[0] + (S0 + f * SW - lo[1]) / (hi[1] - lo[1]) * (hi[0] - lo[0]);
        const T = (n0 + f * (n1 - n0)) * tH, ga = lat(lo[2]) - T * dep(lo[2]), gb = lat(hi[2]) - T * dep(hi[2]);
        return Math.abs(ga - gb) < 1e-6 ? NaN : lo[0] + ga / (ga - gb) * (hi[0] - lo[0]);
      };
      const at = (f, wd, kind, y0, hh) => {   // front-elevation fraction -> a wall that contains it
        of++; const lim = w => Math.max(kind === "win" || kind === "fdoor" ? 0.55 : 0.85, Math.min(w, kind === "garage" ? 5.8 : kind === "door" ? 1.5 : 3.2));
        const hits = [];
        for (const o of visible) {
          const pts = o.w.ring.map(p => [p[0] * o.rx + p[2] * o.rz, p[0] * rf[0] + p[2] * rf[1], p]), lo = pts.reduce((a, b) => b[0] < a[0] ? b : a), hi = pts.reduce((a, b) => b[0] > a[0] ? b : a);
          if (Math.abs(hi[1] - lo[1]) < 0.3) continue;
          const uc = hitU(lo, hi, f), wp = persp ? Math.abs(hitU(lo, hi, f + wd / 2) - hitU(lo, hi, f - wd / 2)) : NaN, ww = lim(wp > 0 ? wp : wd * SW);
          if (!(uc >= o.u0 && uc <= o.u1)) continue;
          const distance = camXZ ? Math.hypot(uc * o.rx + o.d0 * o.nx - camXZ[0], uc * o.rz + o.d0 * o.nz - camXZ[1]) : 0;
          hits.push({ o, uc, ww, distance });
        }
        // A corner view can see two walls; place on the nearest ray hit, never through a foreground wall.
        hits.sort((a, b) => a.distance - b.distance);
        const hit = hits[0];
        if (!hit || claimed.has(hit.o) || !inside(hit.o.Q, hit.uc, y0, hit.ww, hh)) return false;
        put(hit.o, hit.uc, y0, hit.ww, hh, kind === "fdoor" ? "win" : kind); matched++; return true; };
      if (rows) rows.forEach((row, i) => row.forEach(wn => { const fd = wn.kind === "french_door", hh = fd ? 2.1 : Math.max(0.8, Math.min(wn.h || 1.4, 2.3)); at(wn.x, wn.w, fd ? "fdoor" : "win", i * stL + (fd ? 0.05 : 0.95), hh); }));
      if (A.garage) at(A.garage.x, A.garage.w, "garage", 0.02, 2.15);
      if (A.door) placedDoor = at(A.door.x, A.door.w, "door", 0.05, 2.15) || placedDoor;
    }
    if (rows) { front.forEach(o => claimed.add(o)); rowsAny = true; }
    if (!main && matched > m0) sidesUsed++;
    return { front, rows, ok };
  };
  const first = run(A, cam, camXZ, true);
  const primaryDoor = placedDoor;
  for (const sd of sides) run(sd.A, sd.cam, sd.camXZ, false);
  for (const o of walls) {   // everything the photo does not decide: an even rhythm of windows per storey (attic windows in gables)
    if (claimed.has(o)) continue;
    const Lw = o.u1 - o.u0; if (Lw < 1.8) continue;
    const ncol = Math.max(1, Math.floor((Lw - 0.6) / 2.7)), sp = Lw / ncol; let door = !placedDoor && !doorInPhoto && o === longest;
    for (let f = 0; f <= floors; f++) for (let c = 0; c < ncol; c++) {
      const uc = o.u0 + sp * (c + 0.5), attic = f === floors, ww = attic ? 0.8 : 1.2, hh = attic ? 1.0 : 1.4, y0 = attic ? f * st + 0.5 : f * st + 0.95;
      if (door && f === 0 && c === Math.floor(ncol / 2) && inside(o.Q, uc, 0.05, 1.1, 2.2)) { put(o, uc, 0.05, 1.1, 2.2, "door"); door = false; continue; }
      if (inside(o.Q, uc, y0, ww, hh)) put(o, uc, y0, ww, hh, "win");
    }
  }
  return { items, front: first.front, primaryDoor, matched, of, rows: rowsAny, sides: sidesUsed, st };
}

// the look the vision model reported (never the measured roof colour: that comes from the aerial image)
function resolveLook(A, st) {
  const w = A && A.wall || {}, kind = KIND[w.material] ?? 0, upKind = w.upper_material && w.upper_material !== w.material ? KIND[w.upper_material] : null;
  return { kind, color: colHex(w.color, "#ece6d8"), upKind, upColor: upKind != null ? colHex(w.upper_color || w.color, "#c9d3d8") : null, split: st + 0.15, plinth: w.plinth_color ? colHex(w.plinth_color) : null,
    trim: colHex(A && A.trim_color, "#f4f2ec"), frame: colHex(A && (A.frame_color || A.trim_color), "#f4f2ec"), shutters: !A ? colHex("#7f9484") : A.shutters && A.shutters.present ? colHex(A.shutters.color, "#3c4b5c") : null,   // no facade read: a friendly default instead of bare windows
    doorCol: colHex(A && A.door && A.door.color, "#4b6558"), garageCol: colHex(A && A.garage && A.garage.color, "#e6e4df"),
    cover: COVER[A && A.roof && A.roof.covering] ?? 0, roofFallback: A && A.roof && A.roof.color };
}

// image based light for glass and metal: the sky above a flat ground, filtered once
function skyEnv(X) {
  const sc = new THREE.Scene(), s = new THREE.Mesh(X.sky.geometry, X.sky.material); s.scale.copy(X.sky.scale); sc.add(s);
  const gd = new THREE.Mesh(new THREE.CircleGeometry(400000, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x8c9a78 })); gd.position.y = -300; sc.add(gd);
  const pm = new THREE.PMREMGenerator(X.renderer), rt = pm.fromScene(sc, 0, 1, 900000); pm.dispose(); return rt.texture;
}

// ================= the clean house =================
// tiled roof tinted like the real covering, eaves with fascia and gutters, downpipes, ridge caps, facade dressed from the photo analysis (or plain), real windows
// with frames, sills and shutters, door, garage, the measured roof objects, the PV layout and the trees around. Neighbours stay plain massing.
function buildModel(M, bld, eaveY, X) {
  const g = new THREE.Group(), R = M.R, pv = new THREE.Group(), FX = X.FX, A = FX && FX.answer || null, cam = FX && FX.camera || null;
  const lay = layoutOpenings(M, bld, eaveY, A, cam, X.camXZ, X.sides), L = resolveLook(A, lay.st || 2.9), env = skyEnv(X);
  // roof: same triangles as the photo roof, uv along the eave (u) and up the slope (v), tinted per face with the measured covering colour
  const pos = M.roofGeo.getAttribute("position"), fid = M.roofGeo.getAttribute("faceId"), P = [], UV = [], COL = [];
  const tint = f => { const c = R && f && R.faces[f.si] && R.faces[f.si].color || hexRGB(L.roofFallback) && hexRGB(L.roofFallback).map(v => v * 255); if (!c) return [0.2, 0.09, 0.07];
    const col = srgb(c[0] / 255, c[1] / 255, c[2] / 255), hsl = {}; col.getHSL(hsl); col.setHSL(hsl.h, Math.min(1, hsl.s * 0.72), Math.min(0.5, Math.max(0.16, hsl.l * 1.05))); return [col.r, col.g, col.b]; };
  for (let t = 0; t < pos.count; t += 3) {
    const a = new THREE.Vector3().fromBufferAttribute(pos, t), b = new THREE.Vector3().fromBufferAttribute(pos, t + 1), c = new THREE.Vector3().fromBufferAttribute(pos, t + 2);
    const n = b.clone().sub(a).cross(c.clone().sub(a)).normalize(); if (n.y < 0) n.negate();
    const U_ = Math.abs(n.y) > 0.995 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(n).normalize(), Vd = n.clone().cross(U_), col = tint(M.byFid[fid.getX(t)]);
    for (const p of [a, b, c]) { P.push(p.x, p.y, p.z); UV.push(p.dot(U_) / 0.3, p.dot(Vd) / 0.34); COL.push(...col); }
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.Float32BufferAttribute(P, 3)); rg.setAttribute("uv", new THREE.Float32BufferAttribute(UV, 2)); rg.setAttribute("color", new THREE.Float32BufferAttribute(COL, 3)); rg.computeVertexNormals();
  const roof = new THREE.Mesh(rg, roofMaterial(L.cover)); roof.castShadow = roof.receiveShadow = true; g.add(roof);
  const ridgeM = std(0x3b2b26, { roughness: 0.7 }), gutterM = std(0xb7bcc2, { metalness: 0.7, roughness: 0.3, envMap: env, envMapIntensity: 0.7 });
  for (const e of M.ridges) { const c = tint(M.byFid[e.fid]); g.add(beam(e.A, e.B, 0.09, std(new THREE.Color(c[0] * 0.75, c[1] * 0.75, c[2] * 0.75), { roughness: 0.7 }))); }
  for (const e of M.eaves) {   // round gutter in front of the fascia board, a downpipe at the wall end of every long run
    const [ox, oz] = e.out, F = (p, dy, k) => [p[0] + ox * k, p[1] + dy, p[2] + oz * k];
    g.add(beam(F(e.A, -0.1, 0.09), F(e.B, -0.1, 0.09), 0.075, gutterM));
    const len = Math.hypot(e.B[0] - e.A[0], e.B[2] - e.A[2]);
    if (e.a && len > 3) for (const w of len > 10 ? [e.a, e.b] : [e.a]) { const top = [w[0] + ox * 0.1, w[1] - 0.2, w[2] + oz * 0.1]; g.add(beam(top, [top[0], 0.12, top[2]], 0.045, gutterM)); }
  }
  // walls' dressing: trim lines, windows (frame, glass, mullion, sill, shutters), doors, garage
  const frameM = std(L.frame, { roughness: 0.5 }), trimM = std(L.trim, { roughness: 0.6 }), glassM = std(0x6f869b, { roughness: 0.06, metalness: 0.78, envMap: env, envMapIntensity: 1.15 }), sillM = std(0xa6a39c, { roughness: 0.8 });
  const unit = new THREE.BoxGeometry(1, 1, 1), I = (list, mt, f, cut) => {   // one instanced mesh per part; f(w) -> [size xyz, centre y, offset along the outward normal, shift along the wall]
    if (!list.length) return; const im = new THREE.InstancedMesh(unit, mt, list.length), m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
    list.forEach((w, i) => { const [sz, y, off, sh = 0] = f(w); q.setFromEuler(e.set(0, w.rot, 0)); const tx = Math.cos(w.rot), tz = -Math.sin(w.rot);
      m4.compose(new THREE.Vector3(w.x + w.nx * off + tx * sh, y, w.z + w.nz * off + tz * sh), q, new THREE.Vector3(...sz)); im.setMatrixAt(i, m4); }); im.castShadow = im.receiveShadow = true; g.add(im); };
  const wins = lay.items.filter(w => w.kind === "win"), doors = lay.items.filter(w => w.kind === "door"), garages = lay.items.filter(w => w.kind === "garage");
  const heading = cam?.heading;
  const facing = heading == null ? null : [-Math.sin(heading * RAD), Math.cos(heading * RAD)];
  const frontWall = lay.front.reduce((best, wall) => {
    const alignment = facing ? Math.max(0, wall.nx * facing[0] + wall.nz * facing[1]) : 1;
    const score = (wall.u1 - wall.u0) * alignment ** 2;
    return score > best.score ? { wall, score } : best;
  }, { wall: null, score: 0 }).wall;
  const front = (lay.primaryDoor && doors[0]) || frontWall || doors[0];
  I(wins, frameM, w => [[w.ww + 0.14, w.hh + 0.14, 0.07], w.y0 + w.hh / 2, 0.035]);
  I(wins, glassM, w => [[w.ww - 0.04, w.hh - 0.04, 0.03], w.y0 + w.hh / 2, 0.078]);
  I(wins.filter(w => w.ww > 0.95), frameM, w => [[0.06, w.hh, 0.05], w.y0 + w.hh / 2, 0.1]);
  I(wins.filter(w => w.hh > 1.55 && w.y0 > 0.5), frameM, w => [[w.ww, 0.05, 0.05], w.y0 + w.hh * 0.72, 0.1]);
  I(wins, sillM, w => [[w.ww + 0.3, 0.06, 0.2], w.y0 - 0.06, 0.1]);
  if (L.shutters) {
    const sh = wins.filter(w => w.y0 > 0.4 && w.ww < 2.2), shutM = patch(std(L.shutters, { roughness: 0.65 }), "shutter", { frag: "float sl = jnt(vWP.y / 0.045, 0.1); diffuseColor.rgb *= mix(0.72, 1.0, sl);" });
    for (const s of [-1, 1]) I(sh, shutM, w => [[w.ww * 0.5, w.hh, 0.035], w.y0 + w.hh / 2, 0.045, s * (w.ww / 2 + w.ww * 0.25 + 0.09)]);
  }
  I(doors, std(L.doorCol, { roughness: 0.6 }), w => [[w.ww, w.hh, 0.06], w.y0 + w.hh / 2, 0.06]);
  I(doors, frameM, w => [[w.ww + 0.18, w.hh + 0.1, 0.08], w.y0 + w.hh / 2 + 0.04, 0.03]);
  I(doors, std(0xb9b6ae, { roughness: 0.9 }), w => [[w.ww + 0.5, 0.14, 0.55], 0.07, 0.3]);
  I(doors, glassM, w => [[w.ww * 0.52, w.hh * 0.36, 0.02], w.y0 + w.hh * 0.7, 0.095]);   // glazed light in the door leaf
  I(doors, frameM, w => [[w.ww * 0.52 + 0.08, w.hh * 0.36 + 0.08, 0.015], w.y0 + w.hh * 0.7, 0.088]);
  I(doors, std(0xc9ccd2, { roughness: 0.3, metalness: 0.9 }), w => [[0.035, 0.24, 0.045], w.y0 + w.hh * 0.45, 0.11, w.ww * 0.34]);   // handle
  I(doors, trimM, w => [[w.ww + 0.8, 0.09, 0.75], w.y0 + w.hh + 0.22, 0.42]);   // small porch canopy
  I(garages, patch(std(L.garageCol, { roughness: 0.55 }), "garage", { frag: "float sl = jnt(vWP.y / 0.54, 0.014); diffuseColor.rgb *= mix(0.78, 1.0, sl);" }), w => [[w.ww, w.hh, 0.07], w.y0 + w.hh / 2, 0.06]);
  I(garages, frameM, w => [[w.ww + 0.22, w.hh + 0.12, 0.09], w.y0 + w.hh / 2 + 0.05, 0.03]);
  // PV layout from the server (setback 0.4 m, 0.3 m around every obstacle): monocrystalline modules with cell grid and silver frame
  if (R) {
    const cells = canvasTex(66, 102, (c, w, h) => { c.fillStyle = "#c9ced4"; c.fillRect(0, 0, w, h); c.fillStyle = "#16233d"; c.fillRect(3, 3, w - 6, h - 6); c.strokeStyle = "rgba(150,175,215,.35)"; c.lineWidth = 1;
      for (let i = 1; i < 6; i++) { const x = 3 + i * (w - 6) / 6; c.beginPath(); c.moveTo(x, 3); c.lineTo(x, h - 3); c.stroke(); } for (let j = 1; j < 10; j++) { const y = 3 + j * (h - 6) / 10; c.beginPath(); c.moveTo(3, y); c.lineTo(w - 3, y); c.stroke(); } });
    const p = [], uv = [];
    for (const v of Object.values(R.panels)) for (const q of v.quads) { const land = v.orient === "landscape", T = land ? [[0, 1], [0, 0], [1, 0], [1, 1]] : [[0, 0], [1, 0], [1, 1], [0, 1]];
      for (const k of [0, 1, 2, 0, 2, 3]) { p.push(...q[k]); uv.push(...T[k]); } }
    if (p.length) { const pg = new THREE.BufferGeometry(); pg.setAttribute("position", new THREE.Float32BufferAttribute(p, 3)); pg.setAttribute("uv", new THREE.Float32BufferAttribute(uv, 2)); pg.computeVertexNormals();
      const pm = new THREE.Mesh(pg, new THREE.MeshStandardMaterial({ map: cells, roughness: 0.22, metalness: 0.4, envMap: env, envMapIntensity: 0.9, side: THREE.DoubleSide })); pm.castShadow = pm.receiveShadow = true; pv.add(pm); }
  }
  g.add(pv);
  const trees = buildTrees(R && R.trees || []); g.add(trees);
  const lot = lotRibbon(X.parcel); if (lot) g.add(lot);
  const info = { source: FX ? FX.source : null, rows: lay.rows, sides: lay.sides, matched: lay.matched, of: lay.of, wall: A && A.wall && A.wall.material, upper: A && A.wall && A.wall.upper_material, shutters: !!L.shutters,
    garage: garages.length > 0, door: doors.length > 0, date: FX && FX.pano && FX.pano.date, confidence: A && A.confidence, cover: A && A.roof && A.roof.covering,
    credits: FX ? [...new Set([FX.pano, ...(FX.sides || []).map(s => s.pano)].filter(Boolean).map(p => p.copyright).filter(Boolean))] : [] };
  return { g, pv, trees, lot, info: { ...info, lotM2: X.parcel && !X.parcel.clipped ? X.parcel.area_m2 : null }, wallMat: facadeMaterial(L), env, heading, front: front ? [front.nx, front.nz] : null };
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
{   // own scope: the room viewer shares nothing but THREE with the roof viewer
// ================= room from photos =================
// A room (or a floor plan) read from photos by a vision model (maps_agent/room.py): shell with real openings, floor material and furniture from a small
// catalogue of parametric pieces. All of it is an estimate; items only one look saw are drawn as ghosts. Frame: x right, z towards the viewer (front wall), metres, y up.
const WT = 0.12, FACE = { front: 0, right: Math.PI / 2, back: Math.PI, left: -Math.PI / 2 }, SIDES = ["back", "front", "left", "right"];
const rcol = (h, d) => new THREE.Color(typeof h === "string" && /^#[0-9a-f]{6}$/i.test(h) ? h : d);
const css = c => "#" + c.getHexString();
let ROOM_R = null, blobTex = null;
const rrnd = (() => { let s = 11; return () => (s = (s * 16807) % 2147483647) / 2147483647; })();

function canvasTex(size, draw, rx, ry) {
  const c = document.createElement("canvas"); c.width = c.height = size; draw(c.getContext("2d"), size);
  const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(rx, ry); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = ROOM_R ? ROOM_R.capabilities.getMaxAnisotropy() : 1; return t;
}

function floorTex(kind, hex, w, d) {
  const base = rcol(hex, "#bdb3a4"), sh = k => css(base.clone().multiplyScalar(k)), S = 512;
  const noise = (g, n, a) => { for (let i = 0; i < n; i++) { g.fillStyle = sh(1 - a + rrnd() * 2 * a); g.fillRect(rrnd() * S, rrnd() * S, 2 + rrnd() * 3, 2 + rrnd() * 3); } };
  const kinds = {
    plank: [1, (g) => { const pw = S / 7; for (let r = 0; r < 7; r++) { let x = -rrnd() * S * 0.5; while (x < S) { const len = S * (0.4 + rrnd() * 0.5); g.fillStyle = sh(0.88 + rrnd() * 0.24); g.fillRect(x, r * pw, len, pw); g.strokeStyle = sh(0.55); g.lineWidth = 2; g.strokeRect(x, r * pw, len, pw); x += len; } } }],
    tile: [0.8, (g) => { g.fillStyle = sh(0.55); g.fillRect(0, 0, S, S); for (let i = 0; i < 2; i++) for (let j = 0; j < 2; j++) { g.fillStyle = sh(0.97 + rrnd() * 0.06); g.fillRect(i * S / 2 + 3, j * S / 2 + 3, S / 2 - 6, S / 2 - 6); } }],
    carpet: [1, (g) => { g.fillStyle = sh(1); g.fillRect(0, 0, S, S); noise(g, 9000, 0.1); }],
    concrete: [2, (g) => { g.fillStyle = sh(1); g.fillRect(0, 0, S, S); noise(g, 6000, 0.07); for (let i = 0; i < 40; i++) { g.fillStyle = sh(0.95 + rrnd() * 0.1); g.beginPath(); g.arc(rrnd() * S, rrnd() * S, 20 + rrnd() * 50, 0, 7); g.globalAlpha = 0.18; g.fill(); g.globalAlpha = 1; } g.strokeStyle = sh(0.7); g.lineWidth = 3; g.strokeRect(0, 0, S, S); }],
    stone: [1, (g) => { g.fillStyle = sh(0.6); g.fillRect(0, 0, S, S); for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) { g.fillStyle = sh(0.9 + rrnd() * 0.2); g.fillRect(i * S / 3 + 3 + rrnd() * 6, j * S / 3 + 3 + rrnd() * 6, S / 3 - 9, S / 3 - 9); } }],
  };
  const [size, draw] = kinds[kind] || kinds.carpet;
  return canvasTex(S, draw, w / size, d / size);
}

function wallPieces(L, H, ops) {   // the wall as rectangles [u0, u1, y0, y1] around its (sorted, non-overlapping) openings
  const out = []; let u = 0;
  for (const o of ops) { if (o.u0 > u) out.push([u, o.u0, 0, H]); if (o.y0 > 0.01) out.push([o.u0, o.u1, 0, o.y0]); if (o.y1 < H - 0.01) out.push([o.u0, o.u1, o.y1, H]); u = o.u1; }
  if (u < L) out.push([u, L, 0, H]); return out;
}

function addOpening(wg, q, H) {   // window / door / french door in the wall's own frame (x along the wall, y up, z through it)
  const o = q.o, um = (q.u0 + q.u1) / 2, ww = q.u1 - q.u0, hh = q.y1 - q.y0, fc = rcol(o.color, "#f3f1ec"), fm = new THREE.MeshStandardMaterial({ color: fc, roughness: 0.5 });
  const bx = (a, b, c, x, y, z, m) => { const me = new THREE.Mesh(new THREE.BoxGeometry(a, b, c), m); me.position.set(x, y, z); me.castShadow = me.receiveShadow = true; wg.add(me); return me; };
  const glass = new THREE.MeshStandardMaterial({ color: 0xcfe2f2, transparent: true, opacity: 0.42, roughness: 0.05, metalness: 0.1, side: THREE.DoubleSide, depthWrite: false });
  const fr = 0.06, dz = WT + 0.02;
  const frame = (top = true) => { bx(fr, hh, dz, q.u0 + fr / 2, q.y0 + hh / 2, 0, fm); bx(fr, hh, dz, q.u1 - fr / 2, q.y0 + hh / 2, 0, fm); if (top) bx(ww, fr, dz, um, q.y1 - fr / 2, 0, fm); };
  if (o.kind === "opening") return;
  if (o.kind === "door") {
    frame(); const leaf = new THREE.MeshStandardMaterial({ color: fc, roughness: 0.55 });
    bx(ww - 2 * fr, hh - fr, 0.045, um, q.y0 + (hh - fr) / 2, 0, leaf);
    for (const dy of [0.27, -0.2]) bx((ww - 2 * fr) * 0.66, (hh - fr) * 0.36, 0.012, um, q.y0 + (hh - fr) / 2 + dy * (hh - fr), 0.026, new THREE.MeshStandardMaterial({ color: fc.clone().multiplyScalar(0.94), roughness: 0.6 }));
    bx(0.03, 0.03, 0.09, q.u1 - 0.12, q.y0 + 1.0, 0, new THREE.MeshStandardMaterial({ color: 0xb9bcc0, metalness: 0.9, roughness: 0.3 })); return;
  }
  frame(); const gl = new THREE.Mesh(new THREE.PlaneGeometry(ww - 2 * fr, hh - fr), glass); gl.position.set(um, q.y0 + (hh - fr) / 2, 0); wg.add(gl);
  if (o.kind === "french_door") bx(0.045, hh - fr, 0.05, um, q.y0 + (hh - fr) / 2, 0, fm);
  else { if (ww > 1.0) bx(0.04, hh - fr, 0.05, um, q.y0 + (hh - fr) / 2, 0, fm); if (hh > 1.3) bx(ww - 2 * fr, 0.035, 0.05, um, q.y0 + hh * 0.72, 0, fm); bx(ww + 0.16, 0.03, WT + 0.12, um, q.y0 - 0.015, 0.04, fm); }
}

function roomShell(room, H, plan) {
  const g = new THREE.Group(), x0 = room.x || 0, z0 = room.z || 0, w = room.w, d = room.d, walls = [];
  const dflt = { garage: "concrete", technical: "concrete", utility: "tile", bath: "tile", kitchen: "tile", hall: "tile" }[room.type] || "plank";
  const fl = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ map: floorTex(room.floor.material || dflt, room.floor.color, w, d), roughness: room.floor.material === "plank" ? 0.5 : 0.9 }));
  fl.position.set(x0 + w / 2, 0.002, z0 + d / 2); fl.receiveShadow = true; g.add(fl);
  const wallM = new THREE.MeshStandardMaterial({ color: rcol(room.wall_color, plan ? "#eceae4" : "#e9e6df"), roughness: 0.95 }), skirt = new THREE.MeshStandardMaterial({ color: 0xf2f0eb, roughness: 0.6 });
  let ceil = null;
  if (!plan) { ceil = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2), new THREE.MeshStandardMaterial({ color: rcol(room.ceiling_color, "#f4f3ef"), roughness: 1 })); ceil.position.set(x0 + w / 2, H, z0 + d / 2); g.add(ceil); }
  for (const side of SIDES) {
    const horiz = side === "back" || side === "front", L = horiz ? w : d, wg = new THREE.Group();
    wg.position.set(side === "right" ? x0 + w : x0, 0, side === "front" ? z0 + d : z0); wg.rotation.y = horiz ? 0 : -Math.PI / 2;
    const raw = room.openings.filter(o => o.wall === side).map(o => { const y0 = o.kind === "window" ? o.sill : 0; return { o, u0: Math.max(0, o.at - o.w / 2), u1: Math.min(L, o.at + o.w / 2), y0, y1: Math.min(H - 0.06, y0 + o.h) }; }).filter(q => q.u1 - q.u0 > 0.3 && q.y1 - q.y0 > 0.3).sort((a, b) => a.u0 - b.u0);
    const ops = []; for (const q of raw) if (!ops.length || q.u0 >= ops[ops.length - 1].u1 + 0.05) ops.push(q);
    for (const [u0, u1, y0, y1] of wallPieces(L, H, ops)) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(u1 - u0, y1 - y0, WT), wallM); m.position.set((u0 + u1) / 2, (y0 + y1) / 2, 0); m.castShadow = m.receiveShadow = true; wg.add(m);
      if (y0 < 0.01 && !plan) { const sk = new THREE.Mesh(new THREE.BoxGeometry(u1 - u0, 0.1, 0.02), skirt); sk.position.set((u0 + u1) / 2, 0.05, (side === "back" || side === "left" ? 1 : -1) * (WT / 2 + 0.01)); wg.add(sk); }
    }
    ops.forEach(q => addOpening(wg, q, H));
    wg.userData = { n: { back: [0, -1], front: [0, 1], left: [-1, 0], right: [1, 0] }[side], c: [x0 + (side === "left" ? 0 : side === "right" ? w : w / 2), z0 + (side === "back" ? 0 : side === "front" ? d : d / 2)] };
    g.add(wg); walls.push(wg);
  }
  return { g, walls, ceil, box: [x0, z0, x0 + w, z0 + d] };
}

function makeItem(it, H) {
  const w = it.w, d = it.d, h = it.h, c0 = rcol(it.color, "#b9b2a6"), c1 = rcol(it.accent || it.color, "#6a5846"), g = new THREE.Group();
  const isWood = c => c.r > c.b * 1.25 && c.r < 0.8, white = new THREE.Color(0xf1efe9), dark = new THREE.Color(0x2b221c), steel = new THREE.Color(0xc4c8cc);
  const M = (c, o) => new THREE.MeshStandardMaterial({ color: c, roughness: 0.85, ...o }), wood = c => M(c, { roughness: 0.55 }), fab = c => M(c, { roughness: 0.97 }), met = c => M(c, { roughness: 0.3, metalness: 0.85 }), gloss = c => M(c, { roughness: 0.15 });
  const mesh = (geo, m, px, py, pz) => { const me = new THREE.Mesh(geo, m); me.position.set(px, py, pz); me.castShadow = me.receiveShadow = true; g.add(me); return me; };
  const B = (bw, bh, bd, px, py, pz, m, r) => mesh(r ? new RoundedBoxGeometry(bw, bh, bd, 3, Math.max(0.002, Math.min(r, bw / 2 - 0.001, bh / 2 - 0.001, bd / 2 - 0.001))) : new THREE.BoxGeometry(bw, bh, bd), m, px, py + bh / 2, pz);
  const Cy = (r, ch, px, py, pz, m, seg = 18) => mesh(new THREE.CylinderGeometry(r, r, ch, seg), m, px, py + ch / 2, pz);
  const body = isWood(c0) ? wood(c0) : M(c0), lighter = new THREE.MeshStandardMaterial({ color: c0.clone().multiplyScalar(1.07), roughness: body.roughness });
  let y = it.y || 0;
  switch (it.kind) {
    case "sofa": case "armchair": {
      const n = Math.max(1, Math.round((w - 0.4) / 0.78)), arm = Math.min(0.2, w * 0.14), sw = (w - 2 * arm) / n, f = fab(c0);
      B(w, h * 0.34, d, 0, 0.1, 0, f, 0.05);
      for (let i = 0; i < n; i++) B(sw - 0.02, h * 0.2, d * 0.7, -w / 2 + arm + sw * (i + 0.5), h * 0.34 + 0.1, d * 0.14, f, 0.07);
      B(w - 2 * arm, h * 0.56, d * 0.22, 0, h * 0.34 + 0.1, -d * 0.39, f, 0.08);
      for (const s of [-1, 1]) B(arm, h * 0.62, d, s * (w / 2 - arm / 2), 0.1, 0, f, 0.06);
      for (const s of (n >= 2 ? [-1, 1] : [0])) { const p = B(Math.min(0.45, sw * 0.7), 0.4, 0.13, s * w * 0.27, h * 0.5 + 0.1, -d * 0.2, fab(c1), 0.05); p.rotation.x = -0.25; }
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) Cy(0.025, 0.1, sx * (w / 2 - 0.1), 0, sz * (d / 2 - 0.1), M(dark), 8);
      break;
    }
    case "bed": {
      const fr = wood(c1), hb = Math.max(0.95, h * 1.9);
      B(w, h * 0.42, d, 0, 0.06, 0, fr, 0.02); B(w - 0.06, h * 0.34, d - 0.08, 0, h * 0.42 + 0.06, 0.02, fab(white), 0.06); B(w - 0.02, 0.09, d * 0.66, 0, h * 0.76 + 0.06, d * 0.15, fab(c0), 0.05);
      for (const s of [-1, 1]) B(w * 0.38, 0.14, 0.38, s * w * 0.22, h * 0.76 + 0.06, -d / 2 + 0.3, fab(white), 0.06);
      B(w, hb, 0.07, 0, 0, -d / 2 + 0.035, fr, 0.02); break;
    }
    case "table": case "desk": {
      const glass = /glass/i.test(it.label), top = glass ? M(c0, { transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.2 }) : wood(c0), lm = glass || !isWood(c1) ? met(c1) : wood(c1);
      B(w, 0.045, d, 0, h - 0.045, 0, top, 0.012);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) Cy(0.025, h - 0.045, sx * (w / 2 - 0.06), 0, sz * (d / 2 - 0.06), lm, 8);
      if (it.kind === "desk") B(0.4, h - 0.1, d - 0.1, w / 2 - 0.25, 0, 0, wood(c1));
      break;
    }
    case "chair": {
      B(w, 0.05, d, 0, h * 0.45, 0, fab(c0), 0.02); B(w, h * 0.5, 0.045, 0, h * 0.5, -d / 2 + 0.03, fab(c0), 0.02);
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) Cy(0.02, h * 0.45, sx * (w / 2 - 0.04), 0, sz * (d / 2 - 0.04), wood(c1), 8);
      break;
    }
    case "shelf": {
      const m = isWood(c0) ? wood(c0) : M(c0), n = Math.max(2, Math.round(h / 0.38));
      B(0.03, h, d, -w / 2 + 0.015, 0, 0, m); B(0.03, h, d, w / 2 - 0.015, 0, 0, m); B(w, h, 0.02, 0, 0, -d / 2 + 0.01, m);
      for (let i = 0; i <= n; i++) B(w - 0.06, 0.025, d, 0, i * (h - 0.025) / n, 0, m);
      if (w < 3) for (let i = 0; i < n; i++) { let u = -w / 2 + 0.05, k = 0; while (u < w / 2 - 0.12) { const bw = 0.03 + ((i * 7 + k * 3) % 5) * 0.012, bh = (h / n) * 0.55 + ((k + i) % 4) * 0.03; B(bw, bh, d * 0.7, u + bw / 2, i * (h - 0.025) / n + 0.025, 0, M(new THREE.Color().setHSL(((i * 13 + k * 7) % 10) / 10, 0.35, 0.42))); u += bw + 0.005; k++; } }
      break;
    }
    case "wardrobe": case "cabinet": {
      const doors = Math.max(1, Math.round(w / 0.5)), each = w / doors; B(w, h, d, 0, 0, 0, body, 0.01);
      for (let i = 0; i < doors; i++) { const x = -w / 2 + each * (i + 0.5); B(each - 0.012, h - 0.1, 0.012, x, 0.05, d / 2 + 0.002, lighter, 0.004); B(0.012, Math.min(0.2, h * 0.2), 0.02, x + each * 0.38, h * 0.5, d / 2 + 0.014, met(steel)); }
      B(w + 0.03, 0.035, d + 0.03, 0, h, 0, isWood(c1) ? wood(c1) : M(c1), 0.008); break;
    }
    case "counter": {
      const tall = h > 1.4, wall = y > 0.8, doors = Math.max(1, Math.round(w / 0.6)), each = w / doors, bh = tall ? h : Math.min(h, wall ? h : 0.88);
      B(w, bh, d, 0, 0, 0, body, 0.005);
      for (let i = 0; i < doors; i++) { const x = -w / 2 + each * (i + 0.5); B(each - 0.012, bh - 0.1, 0.012, x, 0.05, d / 2 + 0.002, lighter, 0.004); B(0.012, Math.min(0.2, bh * 0.25), 0.02, x + each * 0.38, bh * 0.55, d / 2 + 0.014, met(steel)); }
      if (!tall && !wall) B(w + 0.02, 0.04, d + 0.02, 0, bh, 0, M(c1), 0.004); break;
    }
    case "tv": {
      const t = Math.max(0.035, d); B(w, h, t, 0, 0, 0, M(0x15171a, { roughness: 0.3 }), 0.008); B(w - 0.05, h - 0.05, 0.004, 0, 0.025, t / 2 + 0.001, gloss(0x0b1118));
      if (y < 0.05) B(Math.min(0.5, w * 0.4), 0.02, 0.2, 0, -0.0, 0, M(dark)); break;
    }
    case "lamp": {
      const r = Math.max(0.12, Math.min(w, d) / 2); Cy(r * 0.5, 0.025, 0, 0, 0, met(c1)); Cy(0.012, h * 0.75, 0, 0.02, 0, met(c1), 8);
      mesh(new THREE.CylinderGeometry(r * 0.75, r, h * 0.28, 20, 1, true), M(c0, { emissive: c0, emissiveIntensity: 0.35, side: THREE.DoubleSide }), 0, h * 0.86, 0); break;
    }
    case "ceiling_lamp": {
      y = H - h; const fan = /fan/i.test(it.label); Cy(0.02, h * 0.4, 0, h * 0.6, 0, met(steel), 8); Cy(0.09, 0.1, 0, h * 0.5, 0, met(c1));
      if (fan) for (let k = 0; k < 5; k++) { const a = k / 5 * Math.PI * 2, bl = B(w * 0.42, 0.012, 0.11, Math.cos(a) * w * 0.3, h * 0.5, Math.sin(a) * w * 0.3, wood(c1)); bl.rotation.y = -a; }
      else mesh(new THREE.SphereGeometry(Math.min(w, d) / 2, 16, 10), M(c0, { emissive: c0, emissiveIntensity: 0.4 }), 0, h * 0.4, 0);
      break;
    }
    case "plant": {
      const pr = Math.min(w, d) * 0.28, ph = Math.min(h * 0.3, 0.4), gr = c0.g > c0.r * 1.05 ? c0 : new THREE.Color(0x4f7a40); Cy(pr, ph, 0, 0, 0, M(c1));
      for (let k = 0; k < 5; k++) mesh(new THREE.IcosahedronGeometry(Math.min(w, d) * (0.32 - k * 0.02), 1), M(gr.clone().offsetHSL(0, 0, (k - 2) * 0.025), { roughness: 1 }), (rrnd() - 0.5) * w * 0.4, ph + (h - ph) * (0.3 + k * 0.14), (rrnd() - 0.5) * d * 0.4);
      break;
    }
    case "rug": {
      const tex = canvasTex(128, (cx, S) => { cx.fillStyle = css(c0); cx.fillRect(0, 0, S, S); cx.strokeStyle = css(c1); cx.lineWidth = 8; cx.strokeRect(10, 10, S - 20, S - 20); cx.lineWidth = 3; cx.strokeRect(26, 26, S - 52, S - 52); cx.fillStyle = css(c1.clone().lerp(c0, 0.5)); cx.beginPath(); cx.arc(S / 2, S / 2, S * 0.22, 0, 7); cx.fill(); }, 1, 1);
      B(w, 0.014, d, 0, 0, 0, M(0xffffff, { map: tex, roughness: 1 })); break;
    }
    case "curtain": {
      const f = fab(c0), ww = Math.max(0.25, w * 0.28), rod = Cy(0.012, w + 0.24, 0, 0, 0, met(steel), 8); rod.rotation.z = Math.PI / 2; rod.position.y = h;
      for (const s of [-1, 1]) for (let i = 0; i < 5; i++) B(ww / 5, h - 0.02, 0.04 + (i % 2) * 0.03, s * (w / 2 - ww / 2) + (i - 2) * ww / 5, 0.02, 0, f);
      break;
    }
    case "radiator": {
      const t = Math.max(d, 0.05); B(w, h, 0.03, 0, 0, -t / 2 + 0.015, M(0xf3f2ee), 0.01); const n = Math.max(4, Math.round(w / 0.1)); for (let i = 0; i < n; i++) B(0.012, h * 0.86, 0.02, -w / 2 + (i + 0.5) * w / n, h * 0.07, -t / 2 + 0.04, M(0xe6e4df)); break;
    }
    case "fridge": {
      B(w, h, d, 0, 0, 0, gloss(c0), 0.02); B(w - 0.02, 0.004, 0.004, 0, h * 0.66, d / 2 + 0.001, M(dark));
      B(0.025, h * 0.2, 0.03, -w / 2 + 0.06, h * 0.7, d / 2 + 0.02, met(steel)); B(0.025, h * 0.3, 0.03, -w / 2 + 0.06, h * 0.3, d / 2 + 0.02, met(steel)); break;
    }
    case "stove": {
      B(w, h, d, 0, 0, 0, gloss(c0), 0.015); for (const sx of [-1, 1]) for (const sz of [-1, 1]) Cy(0.09, 0.012, sx * w * 0.22, h, sz * d * 0.2, M(dark));
      B(w * 0.75, h * 0.4, 0.01, 0, h * 0.18, d / 2 + 0.001, gloss(0x15171a)); B(w * 0.8, 0.02, 0.03, 0, h * 0.62, d / 2 + 0.02, met(steel)); break;
    }
    case "sink": {
      const bh = Math.min(h, 0.88); B(w, bh, d, 0, 0, 0, body, 0.005); B(w + 0.02, 0.04, d + 0.02, 0, bh, 0, M(c1), 0.004); B(w * 0.5, 0.012, d * 0.55, 0, bh + 0.04, 0, met(steel));
      Cy(0.012, 0.28, 0, bh + 0.04, -d * 0.3, met(steel), 8); B(0.012, 0.012, 0.14, 0, bh + 0.3, -d * 0.3 + 0.06, met(steel)); break;
    }
    case "toilet": {
      const m = gloss(0xf4f3ee); B(w * 0.85, 0.38, d * 0.7, 0, 0, d * 0.15, m, 0.08); B(w * 0.8, 0.03, d * 0.6, 0, 0.4, d * 0.17, m, 0.02); B(w * 0.95, 0.42, d * 0.26, 0, 0.38, -d / 2 + d * 0.13, m, 0.03); break;
    }
    case "bathtub": {
      const m = gloss(0xf5f4f0); B(w, h * 0.45, d, 0, 0, 0, m, 0.03); for (const s of [-1, 1]) { B(w, h * 0.55, 0.07, 0, h * 0.45, s * (d / 2 - 0.035), m, 0.02); B(0.07, h * 0.55, d - 0.14, s * (w / 2 - 0.035), h * 0.45, 0, m, 0.02); } break;
    }
    case "shower": {
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) B(0.03, h, 0.03, sx * (w / 2 - 0.015), 0, sz * (d / 2 - 0.015), met(steel));
      B(w, 0.05, d, 0, 0, 0, gloss(0xf2f2ef)); const gl = M(0xcfe2f2, { transparent: true, opacity: 0.3, roughness: 0.05, depthWrite: false });
      B(w - 0.04, h - 0.06, 0.008, 0, 0.05, d / 2 - 0.015, gl); B(0.008, h - 0.06, d - 0.04, w / 2 - 0.015, 0.05, 0, gl); break;
    }
    case "washer": {
      B(w, h, d, 0, 0, 0, gloss(c0), 0.02); mesh(new THREE.TorusGeometry(Math.min(w, h) * 0.3, 0.025, 8, 24), met(steel), 0, h * 0.5, d / 2 + 0.005); mesh(new THREE.CircleGeometry(Math.min(w, h) * 0.28, 24), gloss(0x1a2128), 0, h * 0.5, d / 2 + 0.006); break;
    }
    case "boiler": {
      B(w, h, d, 0, 0, 0, M(c0, { roughness: 0.4 }), 0.04); B(w * 0.5, h * 0.12, 0.01, 0, h * 0.78, d / 2 + 0.003, M(dark));
      for (const s of [-1, 0, 1]) Cy(0.02, 0.22, s * w * 0.28, h, 0, met(0xb87333), 10); break;
    }
    case "water_tank": {
      const r = Math.min(w, d) / 2; Cy(r, h, 0, 0, 0, M(c0, { roughness: 0.35, metalness: 0.3 }), 28); const cap = mesh(new THREE.SphereGeometry(r, 24, 8, 0, Math.PI * 2, 0, Math.PI / 2), M(c0, { roughness: 0.35, metalness: 0.3 }), 0, h, 0); cap.scale.y = 0.3;
      for (const s of [-1, 1]) Cy(0.02, 0.2, s * r * 0.45, h, 0, met(0xb87333), 10); break;
    }
    case "heat_pump": {
      B(w, h, d, 0, 0, 0, M(c0, { roughness: 0.6 }), 0.02); const fr = Math.min(w, h) * 0.32;
      mesh(new THREE.TorusGeometry(fr, 0.02, 8, 28), met(steel), 0, h * 0.55, d / 2 + 0.004); mesh(new THREE.CircleGeometry(fr, 28), gloss(0x20262b), 0, h * 0.55, d / 2 + 0.005);
      for (let i = 0; i < 6; i++) B(w * 0.9, 0.008, 0.01, 0, h * 0.06 + i * 0.03, d / 2 + 0.003, M(0x9aa0a6)); break;
    }
    case "meter_cabinet": {
      B(w, h, d, 0, 0, 0, M(0xc6c9cc, { roughness: 0.55 }), 0.01); B(w - 0.04, h - 0.04, 0.004, 0, 0.02, d / 2 + 0.001, M(0xb7bbbf));
      const n = Math.max(2, Math.round(w / 0.3)); for (let i = 0; i < n; i++) { const x = -w / 2 + (i + 0.5) * w / n; B(0.17, 0.2, 0.02, x, h * 0.58, d / 2 + 0.012, M(white)); B(0.1, 0.04, 0.004, x, h * 0.7, d / 2 + 0.024, M(0x15171a)); }
      for (let i = 0; i < 8; i++) B(0.018, 0.05, 0.02, -w * 0.3 + i * w * 0.08, h * 0.15, d / 2 + 0.012, M(dark)); break;
    }
    case "fuse_box": {
      B(w, h, d, 0, 0, 0, M(white), 0.01); B(w - 0.03, h - 0.03, 0.004, 0, 0.015, d / 2 + 0.001, M(0xe3e2de));
      for (let r = 0; r < 2; r++) for (let i = 0; i < 10; i++) B(0.017, 0.04, 0.012, -w * 0.4 + i * w * 0.08, h * (r ? 0.3 : 0.6), d / 2 + 0.008, M(dark)); break;
    }
    case "stairs": {
      const n = Math.max(6, Math.round(h / 0.18)), going = d / n, rise = h / n, st = M(c0);
      for (let i = 0; i < n; i++) B(w, rise, going, 0, i * rise, -d / 2 + going * (i + 0.5), st);
      for (const s of [-1, 1]) { const rail = B(0.04, 0.04, Math.hypot(d, h), s * (w / 2 - 0.02), 0, 0, wood(c1)); rail.position.y = h / 2 + 0.9; rail.rotation.x = Math.atan2(h, d); } break;
    }
    case "fireplace": {
      B(w, h, d, 0, 0, 0, body, 0.01); B(w * 0.55, h * 0.5, 0.03, 0, h * 0.08, d / 2 + 0.002, M(0x1a1817)); B(w * 0.7, h * 0.58, 0.015, 0, h * 0.04, d / 2 - 0.004, M(0xc9bfae)); B(w + 0.12, 0.05, d + 0.08, 0, h - 0.05, 0.03, isWood(c1) ? wood(c1) : M(c1)); break;
    }
    case "mirror": case "picture": {
      if (y < 0.3) y = 1.2; B(w, h, 0.025, 0, 0, 0, M(c1), 0.005);
      B(w - 0.06, h - 0.06, 0.006, 0, 0.03, 0.014, it.kind === "mirror" ? M(0xcfd8de, { metalness: 1, roughness: 0.04 }) : M(c0, { roughness: 0.6 })); break;
    }
    case "cylinder": Cy(Math.min(w, d) / 2, h, 0, 0, 0, body, 24); break;
    default: B(w, h, d, 0, 0, 0, body, 0.01);
  }
  if (it.y < 0.3 && !["rug", "picture", "mirror", "curtain", "ceiling_lamp", "tv", "stairs"].includes(it.kind)) {   // soft contact shadow on the floor
    if (!blobTex) blobTex = canvasTex(64, (cx, S) => { const gr = cx.createRadialGradient(S / 2, S / 2, 2, S / 2, S / 2, S / 2); gr.addColorStop(0, "rgba(0,0,0,0.55)"); gr.addColorStop(1, "rgba(0,0,0,0)"); cx.fillStyle = gr; cx.fillRect(0, 0, S, S); }, 1, 1);
    const bl = new THREE.Mesh(new THREE.PlaneGeometry(w * 1.3, d * 1.3).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false })); bl.position.y = 0.006 - y; g.add(bl);
  }
  g.position.set(it.x, y, it.z); g.rotation.y = FACE[it.facing] || 0; if (it.kind === "ceiling_lamp") g.userData.ceilH = H;
  if (it.agreed === false) g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.material = o.material.clone(); o.material.transparent = true; o.material.opacity = Math.min(o.material.opacity ?? 1, 0.4); o.material.depthWrite = false; } });
  return g;
}

function labelSprite(text, size = 0.5) {
  const c = document.createElement("canvas"); c.width = 256; c.height = 64; const g = c.getContext("2d"); g.font = "600 26px system-ui,sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  const t = text.length > 24 ? text.slice(0, 23) + "…" : text, tw = g.measureText(t).width + 24; g.fillStyle = "rgba(24,32,42,.82)"; g.beginPath(); g.roundRect((256 - tw) / 2, 10, tw, 44, 12); g.fill(); g.fillStyle = "#fff"; g.fillText(t, 128, 33);
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); s.scale.set(size * 4, size, 1); s.renderOrder = 10; return s;
}

// showRoom(host, response): response = POST /maps/room answer ({kind: "room" | "plan", answer: {rooms: [...]}}). Returns {dispose}.
window.showRoom = (host, data) => {
  if (window.__room) window.__room.dispose();
  host.innerHTML = ""; const plan = data.kind === "plan", rooms = data.answer.rooms, W = () => host.clientWidth || 640, Hh = () => host.clientHeight || 420;
  const renderer = new THREE.WebGLRenderer({ antialias: true }); ROOM_R = renderer; blobTex = null;
  renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1)); renderer.setSize(W(), Hh()); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.2; renderer.outputColorSpace = THREE.SRGBColorSpace; host.style.position = "relative"; host.appendChild(renderer.domElement);
  const scene = new THREE.Scene(); scene.background = new THREE.Color(0xe9eef4); const camera = new THREE.PerspectiveCamera(38, W() / Hh(), 0.1, 300);
  const shells = [], labels = [], items = [];
  for (const r of rooms) {
    const H = plan ? 1.25 : r.h || 2.5, sh = roomShell(r, H, plan); sh.h = H; scene.add(sh.g); shells.push(sh);
    if (plan) { const s = labelSprite(`${r.name || r.type} · ${(r.w * r.d).toFixed(0)} m²`, 0.42); s.position.set(r.x + r.w / 2, 0.5, r.z + r.d / 2); scene.add(s); labels.push(s); }
    for (const it of r.items) {
      const m = makeItem({ ...it, x: it.x + (r.x || 0), z: it.z + (r.z || 0) }, H); scene.add(m); items.push(m);
      const s = labelSprite(it.label || it.kind, 0.28); s.position.set(it.x + (r.x || 0), (it.y || 0) + it.h + 0.2, it.z + (r.z || 0)); s.visible = false; scene.add(s); labels.push(s);
    }
  }
  const bx = [Math.min(...shells.map(s => s.box[0])), Math.min(...shells.map(s => s.box[1])), Math.max(...shells.map(s => s.box[2])), Math.max(...shells.map(s => s.box[3]))], cx = (bx[0] + bx[2]) / 2, cz = (bx[1] + bx[3]) / 2, R = Math.max(2.8, Math.hypot(bx[2] - bx[0], bx[3] - bx[1]) / 2);
  scene.add(new THREE.HemisphereLight(0xffffff, 0xc2b6a4, 1.6));
  const sun = new THREE.DirectionalLight(0xfff3e0, 2.2); sun.position.set(cx + R * 0.7, R * 2.2 + 3, cz + R * 0.9); sun.target.position.set(cx, 0, cz); sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -R * 1.3, right: R * 1.3, top: R * 1.3, bottom: -R * 1.3, near: 1, far: R * 8 }); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.02; scene.add(sun, sun.target);
  const controls = new OrbitControls(camera, renderer.domElement); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.49; controls.minDistance = 1; controls.maxDistance = R * 5;
  const home = () => { const t = new THREE.Vector3(cx, plan ? 0 : 0.7, cz); controls.target.copy(t); camera.position.set(cx + R * (plan ? 0.1 : 0.22), plan ? R * 2.1 : R * 0.95 + 0.8, cz + R * (plan ? 0.9 : 1.65)); controls.update(); }; home();
  const bar = document.createElement("div"); bar.style.cssText = "position:absolute;top:8px;right:8px;display:flex;gap:6px;z-index:6";
  const chip = (txt, fn) => { const b = document.createElement("button"); b.textContent = txt; b.style.cssText = "border:0;border-radius:99px;padding:5px 11px;font:600 12px system-ui,sans-serif;background:rgba(255,255,255,.92);color:#18202a;cursor:pointer;box-shadow:0 1px 4px rgba(0,0,0,.25)"; b.onclick = fn; bar.appendChild(b); return b; };
  let showLabels = false; const lab = chip("Labels: off", () => { showLabels = !showLabels; lab.textContent = "Labels: " + (showLabels ? "on" : "off"); }); chip("Reset view", home); host.appendChild(bar);
  const ro = new ResizeObserver(() => { renderer.setSize(W(), Hh()); camera.aspect = W() / Hh(); camera.updateProjectionMatrix(); }); ro.observe(host);
  let raf = 0; const loop = () => {
    raf = requestAnimationFrame(loop); controls.update(); const cp = camera.position;
    for (const sh of shells) {   // dollhouse: a wall the camera is outside of is hidden, the ceiling only shows from inside
      for (const wg of sh.walls) wg.visible = (cp.x - wg.userData.c[0]) * wg.userData.n[0] + (cp.z - wg.userData.c[1]) * wg.userData.n[1] < 0.05;
      if (sh.ceil) sh.ceil.visible = cp.x > sh.box[0] && cp.x < sh.box[2] && cp.z > sh.box[1] && cp.z < sh.box[3] && cp.y < sh.h;
    }
    items.forEach(m => { if (m.userData.ceilH) m.visible = cp.y < m.userData.ceilH; });   // hanging lamps go with the ceiling
    labels.forEach(l => { if (!plan) l.visible = showLabels; });
    renderer.render(scene, camera);
  }; loop();
  const dispose = () => { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); renderer.dispose(); host.innerHTML = ""; if (window.__room === api) window.__room = null; };
  const api = { dispose, camera, controls, scene }; window.__room = api; return api;
};
}
