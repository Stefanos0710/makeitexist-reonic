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
  const cm = M.cutMask, cutTex = new THREE.DataTexture(cm ? cm.cut : new Uint8Array(1), cm ? cm.W : 1, cm ? cm.H : 1, THREE.RedFormat, THREE.UnsignedByteType);
  cutTex.minFilter = cutTex.magFilter = THREE.NearestFilter; cutTex.needsUpdate = true;
  const uCutShift = { value: new THREE.Vector2(...(M.shift || [0, 0])) }, uCutDim = { value: new THREE.Vector2(cm ? cm.W * cm.px : 1e9, cm ? cm.H * cm.px : 1e9) };   // metres covered by the mask: where it is set, the roof plane is cut away (roof terrace, loggia)
  const hook = (mat, key) => { mat.customProgramCacheKey = () => key; mat.onBeforeCompile = sh => { sh.uniforms.uHi = uHi; sh.uniforms.uCut = { value: cutTex }; sh.uniforms.uCutDim = uCutDim; sh.uniforms.uCutShift = uCutShift;
    sh.vertexShader = "attribute float faceId;\nvarying float vFace;\nvarying vec2 vXZ;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vFace = faceId; vXZ = (modelMatrix * vec4(position, 1.0)).xz;");
    sh.fragmentShader = "varying float vFace;\nvarying vec2 vXZ;\nuniform float uHi;\nuniform sampler2D uCut;\nuniform vec2 uCutDim;\nuniform vec2 uCutShift;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n if (vFace > 0.5 && texture2D(uCut, (vXZ + uCutShift) / uCutDim + 0.5).r > 0.5) discard;\n if (abs(vFace - uHi) < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.3), 0.5);"); }; return mat; };
  const roofPhoto = hook(new THREE.MeshStandardMaterial(aerial ? { map: aerial, roughness: 0.88, metalness: 0, flatShading: true, side: THREE.DoubleSide } : { color: 0x8a766b, roughness: 0.88, flatShading: true }), "roofPhoto");
  const roofColor = hook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, flatShading: true, side: THREE.DoubleSide }), "roofColor");
  if (M.nbGeo) { const nb = new THREE.Mesh(M.nbGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, flatShading: true })); nb.castShadow = nb.receiveShadow = true; scene.add(nb); }
  if (M.shift) ground.position.set(-M.shift[0], 0, -M.shift[1]);   // the aerial photo is displaced against LoD2: move it into the LoD2 frame
  const rg = M.roofGeo, roofMesh = new THREE.Mesh(rg, roofPhoto); roofMesh.castShadow = roofMesh.receiveShadow = true; scene.add(roofMesh);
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
  if (M.obstLines && M.obstLines.lines.length) { const og = new THREE.BufferGeometry(); og.setAttribute("position", new THREE.Float32BufferAttribute(M.obstLines.lines, 3)); og.setAttribute("color", new THREE.Float32BufferAttribute(M.obstLines.col, 3)); scene.add(new THREE.LineSegments(og, new THREE.LineBasicMaterial({ vertexColors: true }))); }
  const edges = new THREE.LineSegments(M.edgeGeo, new THREE.LineBasicMaterial({ color: 0x1b2430, transparent: true, opacity: 0.5 })); scene.add(edges);

  // ----- face labels
  const label = (text, sub, x, y, z) => { const c = document.createElement("canvas"); c.width = 256; c.height = 112; const t = c.getContext("2d"); t.textAlign = "center";
    t.font = "700 52px system-ui"; t.lineWidth = 9; t.strokeStyle = "rgba(0,0,0,.75)"; t.strokeText(text, 128, 48); t.fillStyle = "#fff"; t.fillText(text, 128, 48);
    if (sub) { t.font = "600 30px system-ui"; t.lineWidth = 7; t.strokeText(sub, 128, 94); t.fillStyle = "#e9eef5"; t.fillText(sub, 128, 94); }
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); sp.scale.set(6.4, 2.8, 1); sp.position.set(x, y, z); sp.renderOrder = 9; return sp; };
  const labels = new THREE.Group(); scene.add(labels);
  const putLabels = mode => { labels.clear(); const placed = [];
    if (mode === "faces") { const put = []; for (const k of M.marks.slice().sort((a, b) => (b.kind === 3) - (a.kind === 3) || b.m2 - a.m2)) { const near = put.filter(q => Math.hypot(q.x - k.x, q.z - k.z) < 3.5).length; put.push(k); labels.add(label(k.kind === 3 ? "hole" : "obstacle", k.kind === 3 ? "roof opening" : k.m2.toFixed(1) + " m²", k.x, k.y + 1.6 + near * 2.2, k.z)); placed.push([k.x, k.z]); } }
    for (const f of faces.slice().sort((a, b) => b.area_m2 - a.area_m2)) { const p = M.labelAt[f.id]; if (!p || f.area_m2 < 6) continue; if (placed.some(([x, z]) => Math.hypot(x - p[0], z - p[2]) < 3.2)) continue; placed.push([p[0], p[2]]);
      if (false) 0; labels.add(mode === "sun" ? label(f.sun_kwh_kw ? f.sun_kwh_kw + "" : "–", "", p[0], p[1] + 1.2, p[2]) : label(Math.round(f.pitch_deg) + "°", f.azimuth_deg == null ? "flat" : dirOf(f.azimuth_deg), p[0], p[1] + 1.2, p[2])); } };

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
    photo: `<span>Roofs: real aerial image on the exact LoD2 geometry · walls and windows are generic</span><span><i class="dot" style="background:#e8d870"></i>hovered face</span>`,
    faces: `<span><i class="dot" style="background:#16844a"></i>faces south</span><span><i class="dot" style="background:#e8a014"></i>east / west</span><span><i class="dot" style="background:#567096"></i>north</span><span><i class="dot" style="background:#b3bccc"></i>flat</span><span><i class="dot" style="background:#c7c7cc"></i>other buildings</span><span><i class="dot" style="background:#f58014"></i>obstacle on the roof (chimney, unit, dormer)</span><span><i class="dot" style="background:#db1a4d"></i>hole / roof opening</span>`,
    sun: `<span><i class="dot" style="background:#1f3385"></i>550</span><span><i class="dot" style="background:#2e8cc7"></i></span><span><i class="dot" style="background:#f2d94d"></i></span><span><i class="dot" style="background:#ed5924"></i>1150 kWh per kWp and year (Solar API, matched per face)</span>` };
  const setMode = k => {
    roofMesh.material = k === "photo" ? roofPhoto : roofColor;
    if (k !== "photo") rg.setAttribute("color", new THREE.BufferAttribute(k === "sun" ? M.cols.sun : M.cols.faces, 3));
    labels.visible = k !== "photo"; if (k !== "photo") putLabels(k);
    document.querySelectorAll(".modes button[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === k)); document.querySelector("#v3dleg").innerHTML = LEG[k];
  };
  document.querySelectorAll(".modes button[data-mode]").forEach(b => b.onclick = () => setMode(b.dataset.mode));
  document.querySelector("#v3dReset").onclick = () => { cam.position.copy(home); controls.target.copy(ctr); controls.update(); };
  document.querySelector("#v3dTop").onclick = () => { cam.position.set(ctr.x + 0.01, ctr.y + reach * 1.7, ctr.z + 0.01); controls.target.copy(ctr); controls.update(); };

  const tip = document.querySelector("#v3dtip"), ray = new THREE.Raycaster(), mouse = new THREE.Vector2(), fidAttr = rg.getAttribute("faceId");
  const rows = () => document.querySelectorAll(".facerow");
  const show = id => { uHi.value = id; rows().forEach(r => r.classList.toggle("hot", +r.dataset.id === id)); };
  const obst = f => (f.obst_n || f.hole_n) ? `<br><span style="color:#ffb36b">${f.obst_n ? f.obst_n + " obstacle" + (f.obst_n > 1 ? "s" : "") + " (" + f.obst_m2 + " m²)" : ""}${f.obst_n && f.hole_n ? ", " : ""}${f.hole_n ? f.hole_n + " hole (" + f.hole_m2 + " m²)" : ""}</span>` : "";
  const info = f => `<b>${f.azimuth_deg == null ? "Flat" : dirOf(f.azimuth_deg) + " (" + Math.round(f.azimuth_deg) + "°)"}, ${f.pitch_deg}° pitch</b><br>${f.area_m2} m²` + (f.sun_kwh_kw ? `<br>${f.sun_kwh_kw} kWh per kWp and year` : "") + (f.solar_pitch_deg != null ? `<br>Solar API: ${f.solar_pitch_deg}°` : "") + obst(f);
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
  document.querySelector("#v3dfaces").innerHTML = faces.length ? `<table class="ftab"><thead><tr><th></th><th>Roof face</th><th>Pitch (${M.source} / Solar API)</th><th>Area</th><th>Sun per kWp·a</th><th>Obstacles</th></tr></thead><tbody>` +
    faces.slice().sort((a, b) => b.area_m2 - a.area_m2).map(f => `<tr class="facerow" data-id="${f.id}"><td><i class="dot" style="background:${sw(f)}"></i></td><td>${f.azimuth_deg == null ? "Flat" : dirOf(f.azimuth_deg) + " " + Math.round(f.azimuth_deg) + "°"}</td><td>${diff(f)}</td><td>${f.area_m2} m²</td><td>${f.sun_kwh_kw ?? "–"}</td><td>${f.obst_n || f.hole_n ? `<span style="color:#c4570a">${f.obst_n ? f.obst_n + " obstacle" + (f.obst_n > 1 ? "s" : "") + ", " + f.obst_m2 + " m²" : ""}${f.hole_n ? (f.obst_n ? " · " : "") + "hole " + f.hole_m2 + " m²" : ""} · free ≈ ${Math.max(0, f.area_m2 - f.obst_m2 - f.hole_m2).toFixed(1)} m²</span>` : "free"}</td></tr>`).join("") +
    `</tbody></table><div class="cap">${faces.length} roof faces, ${tot.toFixed(0)} m². ${M.note} Hover a row to find the face.</div>` : `<div class="cap">${M.note}</div>`;
  rows().forEach(r => { r.onmouseenter = () => show(+r.dataset.id); r.onmouseleave = () => show(-1); });
  setMode("photo");

  let raf = 0; const loop = () => { controls.update(); renderer.render(scene, cam); raf = requestAnimationFrame(loop); }; loop();
  active = { dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); scene.traverse(o => { o.geometry?.dispose?.(); const mt_ = o.material; (Array.isArray(mt_) ? mt_ : mt_ ? [mt_] : []).forEach(x => { x.map?.dispose?.(); x.dispose(); }); }); renderer.dispose(); renderer.domElement.remove(); } };
};

// ================= primary model: exact LoD2 solids =================
function buildLod({ d, m, L, center, kx, ky, ew, eh, faceCol, img }) {
  const gz = L.ground_z, tid = L.target_id;
  const V = p => [(p[0] - center[1]) * kx, p[2] - gz, -(p[1] - center[0]) * ky];
  const segs = (((d.raw.solar || {}).solarPotential || {}).roofSegmentStats || []).filter(s => s.center);
  const sunOf = s => { const q = (s.stats || {}).sunshineQuantiles || []; return q.length ? Math.round(q[q.length >> 1]) : null; };
  const rp = [], ruv = [], rid = [], rcF = [], rcS = [], wp = [], wn = [], wc = [], wt = [], faces = [], labelAt = {}, ed = [];
  const nbRoofs = {};   // neighbour roofs: calm solid colour per building (the photo is smeared by trees and shadows there)
  const acc = { x: 0, z: 0, n: 0, top: 0, minx: 1e9, maxx: -1e9, minz: 1e9, maxz: -1e9 };
  let nextId = 1;
  for (const b of L.buildings) {
    const isT = b.id === tid, plaster = isT ? PLASTER[0] : PLASTER[hash(b.id) % PLASTER.length];
    const surf = b.surfaces.map(s => ({ t: s.t, rings: s.rings.map(r => r.map(V)) }));
    const gv = surf.filter(s => s.t === "ground").flatMap(s => s.rings[0]);
    const bc = gv.length ? [gv.reduce((a, p) => a + p[0], 0) / gv.length, gv.reduce((a, p) => a + p[2], 0) / gv.length] : [0, 0];
    for (const s of surf) {
      if (s.t === "ground") continue;
      const ring = s.rings[0], n0 = newell(ring), cen = ring.reduce((a, p) => [a[0] + p[0] / ring.length, a[1] + p[1] / ring.length, a[2] + p[2] / ring.length], [0, 0, 0]);
      let want = n0;
      if (s.t === "roof") want = n0[1] < 0 ? n0.map(v => -v) : n0;
      else { const hx = cen[0] - bc[0], hz = cen[2] - bc[1]; want = (n0[0] * hx + n0[2] * hz) < 0 ? n0.map(v => -v) : n0; }
      const T = triangulate(s.rings, want); const dg = (window.__v3dStats ||= {}).tri ||= { ok: 0, fail: 0, lost: 0, lostM2: 0, failT: [] };
      if (!T) { dg.fail++; if (dg.failT.length < 8) dg.failT.push([s.t, s.rings[0].length, isT]); continue; }
      { const a = T.tris.reduce((acc, [A, B, C]) => { const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]]; return acc + Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2; }, 0);
        if (a < T.area * 0.98 - 0.05) { dg.lost++; dg.lostM2 += T.area - a; if (dg.failT.length < 8) dg.failT.push([s.t, s.rings[0].length, isT, +T.area.toFixed(1), +a.toFixed(1)]); } else dg.ok++; }
      if (s.t === "roof") {
        const nn = T.normal[1] < 0 ? T.normal.map(v => -v) : T.normal, pitch = Math.acos(Math.min(1, nn[1])) / RAD, az = pitch < 2 ? null : (Math.atan2(nn[0], -nn[2]) / RAD + 360) % 360;
        let fid = 0, F = null;
        if (isT && T.area >= 1.5) {
          fid = nextId++; F = { id: fid, pitch_deg: +pitch.toFixed(1), azimuth_deg: az == null ? null : +az.toFixed(1), area_m2: +T.area.toFixed(1), solar_pitch_deg: null, sun_kwh_kw: null };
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
        if (isT && pitch > 10 && pitch < 75) {   // eaves overhang: a strip continuing the roof plane past each low edge (LoD2 has none; real roofs overhang ~0.4 m)
          const hz = Math.hypot(nn[0], nn[2]) || 1, ox = nn[0] / hz, oz = nn[2] / hz, minY = Math.min(...ring.map(q => q[1])), OV = 0.4, drop = OV * Math.tan(pitch * RAD);
          for (let i = 0; i < ring.length - 1; i++) {
            const A = ring[i], B = ring[i + 1]; if (A[1] > minY + 0.15 || B[1] > minY + 0.15 || Math.hypot(B[0] - A[0], B[2] - A[2]) < 1) continue;
            const A2 = [A[0] + ox * OV, A[1] - drop, A[2] + oz * OV], B2 = [B[0] + ox * OV, B[1] - drop, B[2] + oz * OV], pts = [A, B, B2, A2];
            const cr = (u, v, w) => { const a = [v[0] - u[0], v[1] - u[1], v[2] - u[2]], b = [w[0] - u[0], w[1] - u[1], w[2] - u[2]]; return a[1] * b[2] - a[2] * b[1] ? [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]] : [0, 0, 0]; };
            for (const t of [[0, 1, 2], [0, 2, 3]]) { const c = cr(pts[t[0]], pts[t[1]], pts[t[2]]), o = (c[1] >= 0) ? t : [t[0], t[2], t[1]];
              for (const k of o) { const q = pts[k]; rp.push(q[0], q[1], q[2]); ruv.push(q[0] / ew + 0.5, 0.5 - q[2] / eh); rid.push(fid); rcF.push(...cf); rcS.push(...cs); } }
          }
        }
        if (isT) { for (const p of ring) acc.top = Math.max(acc.top, p[1]); for (let i = 0; i < ring.length - 1; i++) ed.push(ring[i][0], ring[i][1] + 0.02, ring[i][2], ring[i + 1][0], ring[i + 1][1] + 0.02, ring[i + 1][2]); }
      } else {
        const top = Math.max(...ring.map(p => p[1])), lowest = Math.min(...ring.map(p => p[1])), sg = Math.sign(want[0] * T.normal[0] + want[1] * T.normal[1] + want[2] * T.normal[2]) || 1;
        for (const tri of T.tris) for (const p of tri) { wp.push(p[0], p[1] < lowest + 0.05 ? p[1] - 1.2 : p[1], p[2]); wn.push(T.normal[0] * sg, T.normal[1] * sg, T.normal[2] * sg); wc.push(...plaster); wt.push(top); }
      }
      if (isT) for (const p of ring) { acc.x += p[0]; acc.z += p[2]; acc.n++; acc.minx = Math.min(acc.minx, p[0]); acc.maxx = Math.max(acc.maxx, p[0]); acc.minz = Math.min(acc.minz, p[2]); acc.maxz = Math.max(acc.maxz, p[2]); }
    }
  }
  const nbGeo = neighbourRoofs(nbRoofs, img, ew, eh);
  const detail0 = 0;
  const det = m && acc.n ? addDetail({ m, rp, ruv, rid, rcF, rcS, wp, wn, wc, wt, ew, eh, at: [acc.x / acc.n, acc.z / acc.n], nbTris: Object.values(nbRoofs).flat() }) : 0;
  if (det && det.stat) for (const F of faces) { const st = det.stat[F.id]; if (st) { F.obst_n = st.n; F.obst_m2 = +st.m2.toFixed(1); F.hole_n = st.hn; F.hole_m2 = +st.hm2.toFixed(1); } }
  const SH = det && det.shift ? det.shift : [0, 0]; for (let k = 0; k < ruv.length; k += 2) { ruv[k] += SH[0] / ew; ruv[k + 1] -= SH[1] / eh; }   // the photo is displaced by SH against the LoD2 model: sample it there
  const roofGeo = new THREE.BufferGeometry(); roofGeo.setAttribute("position", new THREE.Float32BufferAttribute(rp, 3)); roofGeo.setAttribute("uv", new THREE.Float32BufferAttribute(ruv, 2));
  roofGeo.setAttribute("faceId", new THREE.Float32BufferAttribute(rid, 1)); roofGeo.setAttribute("color", new THREE.Float32BufferAttribute(rcF, 3)); roofGeo.computeVertexNormals();
  const wallGeo = new THREE.BufferGeometry(); wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3)); wallGeo.setAttribute("normal", new THREE.Float32BufferAttribute(wn, 3));
  wallGeo.setAttribute("color", new THREE.Float32BufferAttribute(wc, 3)); wallGeo.setAttribute("topH", new THREE.Float32BufferAttribute(wt, 1));
  const edgeGeo = new THREE.BufferGeometry(); edgeGeo.setAttribute("position", new THREE.Float32BufferAttribute(ed, 3));
  (window.__v3dStats ||= {}).detailBlocks = det ? det.added : 0; window.__v3dStats.cutPixels = det ? det.cut.reduce((a, v) => a + (v ? 1 : 0), 0) : 0; window.__v3dStats.eaveStrips = rp.length / 9;
  const cx = acc.n ? acc.x / acc.n : 0, cz = acc.n ? acc.z / acc.n : 0, span = Math.max(acc.maxx - acc.minx, acc.maxz - acc.minz, 8);
  return { obstLines: det ? { lines: det.lines, col: det.lineCol } : null, marks: det ? det.marks.filter(k => k.m2 >= 1.2) : [], shift: SH, cutMask: det || null, roofGeo, wallGeo, edgeGeo, nbGeo, cols: { faces: new Float32Array(rcF), sun: new Float32Array(rcS) }, faces, labelAt, source: "LoD2",
    ctr: new THREE.Vector3(cx, acc.top * 0.45, cz), reach: Math.max(26, span * 2.2),
    note: "Exact roof and wall polygons from the LoD2 building model (LDBV), each face matched to a Google Solar segment for the sun yield. LoD2 has no eaves overhang and may miss dormers or later changes." };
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

// ================= details LoD2 does not model: dormers, chimneys, roof terraces/parapets, balconies, eaves =================
// The measured Solar surface (DSM) is compared with the exact LoD2 roof: where it is clearly higher on a roof (dormer, chimney, parapet) or where the
// building mask extends past the LoD2 roof (balcony slab, eaves overhang), straight-edged blocks are added. Small blobs are dropped as noise.
function addDetail({ m, rp, ruv, rid, rcF, rcS, wp, wn, wc, wt, ew, eh, at, nbTris }) {
  const W = m.w, H = m.h, px = m.pixel_m, n = W * H;
  const hts = Float32Array.from(b64(m.heights_b64, Int16Array), v => v / 100), mask = b64(m.mask_b64, Uint8Array);
  const X = i => (i - (W - 1) / 2) * px, Z = j => (j - (H - 1) / 2) * px, lod = new Float32Array(n).fill(NaN);
  const nbFlat = []; for (const t of nbTris || []) for (const v of t) nbFlat.push(v[0], v[1], v[2]);
  const raster = (flat, sx, sz, f) => {          // rasterise LoD2 roof triangles (moved by s into the photo frame) into the pixel grid
    for (let t = 0; t < flat.length; t += 9) {
      const ax = flat[t] + sx, ay = flat[t + 1], az = flat[t + 2] + sz, bx = flat[t + 3] + sx, by = flat[t + 4], bz = flat[t + 5] + sz, cx = flat[t + 6] + sx, cy = flat[t + 7], cz = flat[t + 8] + sz;
      const den = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(den) < 1e-9) continue;
      const i0 = Math.max(0, Math.floor(Math.min(ax, bx, cx) / px + (W - 1) / 2) - 1), i1 = Math.min(W - 1, Math.ceil(Math.max(ax, bx, cx) / px + (W - 1) / 2) + 1);
      const j0 = Math.max(0, Math.floor(Math.min(az, bz, cz) / px + (H - 1) / 2) - 1), j1 = Math.min(H - 1, Math.ceil(Math.max(az, bz, cz) / px + (H - 1) / 2) + 1);
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) {
        const x = X(i), z = Z(j), l1 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / den, l2 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / den, l3 = 1 - l1 - l2;
        if (l1 < -0.02 || l2 < -0.02 || l3 < -0.02) continue;
        f(j * W + i, l1 * ay + l2 * by + l3 * cy, t / 9);
      }
    }
  };
  // register: the Google image and the LoD2 model are not perfectly aligned (up to about a metre). Find the shift of the LoD2 roofs that best matches the measured building mask.
  const cov0 = new Uint8Array(n), mark = q => { cov0[q] = 1; }; raster(rp, 0, 0, mark); raster(nbFlat, 0, 0, mark);
  const R = Math.round(2.0 / px), near = []; for (let q = 0; q < n; q++) if (Math.hypot(X(q % W) - at[0], Z((q / W) | 0) - at[1]) < 26) near.push(q);
  let best = [0, 0], bestErr = 1e18;
  for (let dy = -R; dy <= R; dy++) for (let dx = -R; dx <= R; dx++) {
    let err = 0; for (const q of near) { const i = q % W - dx, j = ((q / W) | 0) - dy; if (((i >= 0 && j >= 0 && i < W && j < H) ? cov0[j * W + i] : 0) !== mask[q]) err++; }
    if (err < bestErr || (err === bestErr && Math.abs(dx) + Math.abs(dy) < Math.abs(best[0]) + Math.abs(best[1]))) { bestErr = err; best = [dx, dy]; }
  }
  let err0 = 0; for (const q of near) if (cov0[q] !== mask[q]) err0++;
  const SX = best[0] * px, SZ = best[1] * px; (window.__v3dStats ||= {}).alignShiftM = [+SX.toFixed(2), +SZ.toFixed(2)]; window.__v3dStats.alignErr = [err0, bestErr, near.length];
  const fidAt = new Int16Array(n);   // which target roof face covers a pixel
  raster(rp, SX, SZ, (q, y, ti) => { if (!(lod[q] > y)) { lod[q] = y; fidAt[q] = rid[ti * 3]; } });
  const nbCov = new Uint8Array(n); raster(nbFlat, SX, SZ, q => { nbCov[q] = 1; });   // roofs of neighbouring buildings: never turn those into balcony slabs
  const res = []; for (let q = 0; q < n; q++) if (mask[q] && lod[q] === lod[q] && Math.abs(hts[q] - lod[q]) < 1.5) res.push(hts[q] - lod[q]);
  if (res.length < 50) return 0;
  res.sort((a, b) => a - b); const bias = res[res.length >> 1];   // the DSM and LoD2 ground references differ by a constant: calibrate it away
  const core = new Uint8Array(n);   // roof pixels at least 2 px inside the LoD2 outline: raised blocks right at the roof edge are misalignment, not dormers
  for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { let all = 1; for (let b = -1; b <= 1 && all; b++) for (let a = -1; a <= 1; a++) if (lod[(j + b) * W + i + a] !== lod[(j + b) * W + i + a]) { all = 0; break; } core[j * W + i] = all; }
  const top = new Float32Array(n).fill(NaN), base = new Float32Array(n), kind = new Uint8Array(n);   // kind 1 = raised block on a roof, 2 = slab beyond the LoD2 roof
  for (let q = 0; q < n; q++) {
    if (!mask[q] || Math.hypot(X(q % W) - at[0], Z((q / W) | 0) - at[1]) > 17) continue; const t = hts[q] - bias;   // only around the target house: neighbours stay clean LoD2 solids
    if (lod[q] === lod[q]) { if (core[q] && t - lod[q] > 0.6 && t - lod[q] < 6) { top[q] = t; base[q] = lod[q]; kind[q] = 1; } else if (core[q] && lod[q] - t > 0.7 && lod[q] - t < 5) { top[q] = t; base[q] = lod[q]; kind[q] = 3; } }
    else if (t > 2.2 && !nbCov[q]) { top[q] = t; base[q] = t - 0.25; kind[q] = 2; }
  }
  for (const kd of [1, 2, 3]) {   // morphological opening: drop everything thinner than 3 px (about 0.75 m): ragged edges, eaves noise, wires
    const keep = new Uint8Array(n);
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { let all = 1; for (let b = -1; b <= 1 && all; b++) for (let a = -1; a <= 1; a++) { const r = (j + b) * W + i + a; if (kind[r] !== kd || top[r] !== top[r]) { all = 0; break; } } if (all) keep[j * W + i] = 1; }
    const open = new Uint8Array(n);
    for (let q = 0; q < n; q++) if (keep[q]) { const i = q % W, j = (q / W) | 0; for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) open[(j + b) * W + i + a] = 1; }
    for (let q = 0; q < n; q++) if (kind[q] === kd && top[q] === top[q] && !open[q]) top[q] = NaN;
  }
  const rr = Math.max(2, Math.round(1.6 / px)), cov = new Uint8Array(n), tmp = new Uint8Array(n);   // slabs must hang on the building: within 1.6 m of a LoD2 roof
  for (let q = 0; q < n; q++) cov[q] = lod[q] === lod[q] ? 1 : 0;
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let v = 0; for (let k = Math.max(0, i - rr); k <= Math.min(W - 1, i + rr) && !v; k++) v = cov[j * W + k]; tmp[j * W + i] = v; }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { let v = 0; for (let k = Math.max(0, j - rr); k <= Math.min(H - 1, j + rr) && !v; k++) v = tmp[k * W + i]; cov[j * W + i] = v; }
  const marks = [], stat = {}, boxes = [];   // obstacle/hole blocks and per-face totals (filled below)
  const seen = new Uint8Array(n), keepMin = Math.max(8, Math.round(1.2 / (px * px)));   // blobs below ~1.2 m² are noise
  for (let s = 0; s < n; s++) {
    if (top[s] !== top[s] || seen[s]) continue;
    const comp = [s], st = [s]; seen[s] = 1;
    while (st.length) { const q = st.pop(), i = q % W, j = (q / W) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= W || y >= H) continue; const r = y * W + x; if (!seen[r] && top[r] === top[r] && kind[r] === kind[s]) { seen[r] = 1; comp.push(r); st.push(r); } } }
    if (comp.length < keepMin || (kind[s] === 2 && comp.filter(q => cov[q]).length < 0.7 * comp.length)) { for (const q of comp) top[q] = NaN; continue; }
    if (kind[s] === 1 && comp.length * px * px > 12) { for (const q of comp) top[q] = NaN; continue; }
    if (kind[s] === 1 || kind[s] === 3) {   // real chimneys, units, dormers and openings are compact; a jagged outline is a misfit where roof parts meet
      const inC = new Set(comp); let per = 0;
      for (const q of comp) { const i = q % W, j = (q / W) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= W || y >= H || !inC.has(y * W + x)) per++; } }
      const compact = 4 * Math.PI * comp.length / (per * per);
      ((window.__v3dStats ||= {}).compact ||= []).push([kind[s], comp.length, +compact.toFixed(2)]);
      if (compact < (kind[s] === 3 ? 0.55 : 0.45)) { for (const q of comp) top[q] = NaN; continue; }   /* measured: real blocks 0.50-0.75, real terrace 0.59; misfits 0.41, shadowed dip 0.52 */
    }   // > 12 m² raised above LoD2 is a model mismatch (part of the building), not a chimney or dormer
    if (kind[s] === 3) {   // a real roof opening has roof on every side: one touching the roof edge is misalignment at the eaves, not a hole
      const inC = new Set(comp); let edge = 0, roof = 0;
      for (const q of comp) { const i = q % W, j = (q / W) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const x = i + a, y = j + b; if (x < 0 || y < 0 || x >= W || y >= H) { edge++; continue; } const r = y * W + x; if (inC.has(r)) continue; if (lod[r] === lod[r]) roof++; else edge++; } }
      if (roof < 0.95 * (roof + edge)) { for (const q of comp) top[q] = NaN; continue; }
    }
    if (kind[s] === 3) {   // a real recess is large, compact and clearly deep; a ragged patch on a dark roof is measurement noise
      let i0 = 1e9, i1 = -1, j0 = 1e9, j1 = -1; for (const q of comp) { const i = q % W, j = (q / W) | 0; i0 = Math.min(i0, i); i1 = Math.max(i1, i); j0 = Math.min(j0, j); j1 = Math.max(j1, j); }
      const bw = i1 - i0 + 1, bh = j1 - j0 + 1, dep = comp.reduce((a, q) => a + (lod[q] - top[q]), 0) / comp.length;
      const mean = comp.reduce((a, q) => a + top[q], 0) / comp.length, sd = Math.sqrt(comp.reduce((a, q) => a + (top[q] - mean) ** 2, 0) / comp.length);
      ((window.__v3dStats ||= {}).cuts ||= []).push([comp.length, +dep.toFixed(2), +(comp.length / (bw * bh)).toFixed(2), +(Math.min(bw, bh) * px).toFixed(2), +sd.toFixed(2)]);
      if (comp.length < 2.5 / (px * px) || comp.length / (bw * bh) < 0.7 || Math.min(bw, bh) * px < 1.2 || dep < 0.8 || sd > 0.6)  /* sd: a real terrace floor is flat, a dip on a dark roof is bumpy */ { for (const q of comp) top[q] = NaN; continue; }
    }
    const hs = comp.map(q => top[q]).sort((a, b) => a - b), med = Math.round(hs[hs.length >> 1] * 10) / 10;   // one flat, straight top per block instead of 25 cm stair steps
    if (kind[s] === 1 || kind[s] === 3) { const cnt = {}; let sx = 0, sz = 0; for (const q of comp) { cnt[fidAt[q]] = (cnt[fidAt[q]] || 0) + 1; sx += X(q % W); sz += Z((q / W) | 0); } const fid = +Object.keys(cnt).sort((a, b) => cnt[b] - cnt[a])[0]; marks.push({ kind: kind[s], fid, m2: comp.length * px * px, x: sx / comp.length - SX, y: med, z: sz / comp.length - SZ }); }
    for (const q of comp) { if ((kind[s] === 1 && med < lod[q] + 0.2) || (kind[s] === 3 && med > lod[q] - 0.4)) top[q] = NaN; else top[q] = med; }
    if (kind[s] === 1) { const P = comp.filter(q => top[q] === top[q]); if (P.length >= keepMin) boxes.push({ P, top: med, base: Math.min(...P.map(q => lod[q])) - 0.05, fid: fidAt[P[0]] }); for (const q of comp) top[q] = NaN; }   // chimneys, units, dormers are rectangles: draw a straight box, not 25 cm stair steps
  }
  const grey = [0.36, 0.37, 0.4], conc = [0.8, 0.79, 0.76], plast = [0.9, 0.88, 0.82], OBST = [0.96, 0.5, 0.08], HOLE = [0.86, 0.1, 0.3];
  const lines = [], lineCol = [];   // outlines + labels for obstacles (orange) and the roof opening (red); per-face totals
  const ln = (ax, az, bx, bz, y, c) => { lines.push(ax, y + 0.04, az, bx, y + 0.04, bz); lineCol.push(...c, ...c); };
  let added = 0; const cut = new Uint8Array(n);
  const side = (x1, z1, x2, z2, nx, nz, y0, y1, col) => { if (y1 - y0 < 0.03) return; const P = [[x1, y0, z1], [x2, y0, z2], [x2, y1, z2], [x1, y1, z1]]; for (const k of [0, 1, 2, 0, 2, 3]) { wp.push(...P[k]); wn.push(nx, 0, nz); wc.push(...col); wt.push(y1); } };
  const quad = (x0, z0, x1, z1, y, kd) => {
    for (const k of [[x0, z0], [x0, z1], [x1, z0], [x0, z1], [x1, z1], [x1, z0]]) { rp.push(k[0], y, k[1]); ruv.push(k[0] / ew + 0.5, 0.5 - k[1] / eh); rid.push(0); const c = kd === 1 ? OBST : kd === 3 ? HOLE : kd === 2 ? conc : grey; rcF.push(...c); rcS.push(...c); }
  };
  for (const bx of boxes) {   // oriented rectangle from the principal axes of the measured footprint
    const xs = bx.P.map(q => X(q % W) - SX), zs = bx.P.map(q => Z((q / W) | 0) - SZ), k = xs.length, mx = xs.reduce((a, v) => a + v, 0) / k, mz = zs.reduce((a, v) => a + v, 0) / k;
    let cxx = 0, czz = 0, cxz = 0; for (let t = 0; t < k; t++) { const dx = xs[t] - mx, dz = zs[t] - mz; cxx += dx * dx; czz += dz * dz; cxz += dx * dz; }
    const th = 0.5 * Math.atan2(2 * cxz, cxx - czz), ux = Math.cos(th), uz = Math.sin(th), vx = -uz, vz = ux;
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9; for (let t = 0; t < k; t++) { const dx = xs[t] - mx, dz = zs[t] - mz, u = dx * ux + dz * uz, v = dx * vx + dz * vz; u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v); }
    u0 -= px / 2; u1 += px / 2; v0 -= px / 2; v1 += px / 2;
    const C = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => [mx + u * ux + v * vx, mz + u * uz + v * vz]);
    let yAt = () => Math.round(bx.top * 10) / 10;
    { let sxx = 0, szz = 0, sxz = 0, sxh = 0, szh = 0, sh = 0; for (let t = 0; t < k; t++) { const dx = xs[t] - mx, dz = zs[t] - mz, h = hts[bx.P[t]] - bias; sxx += dx * dx; szz += dz * dz; sxz += dx * dz; sxh += dx * h; szh += dz * h; sh += h; }
      const det = sxx * szz - sxz * sxz, h0 = sh / k;
      if (k >= 12 && Math.abs(det) > 1e-6) { const ga = (sxh * szz - szh * sxz) / det, gb = (szh * sxx - sxh * sxz) / det, slope = Math.atan(Math.hypot(ga, gb)) / RAD;
        let rss = 0; for (let t = 0; t < k; t++) { const r = hts[bx.P[t]] - bias - (h0 + ga * (xs[t] - mx) + gb * (zs[t] - mz)); rss += r * r; } const rmse = Math.sqrt(rss / k);
        ((window.__v3dStats ||= {}).boxFit ||= []).push([+(k * px * px).toFixed(1), +slope.toFixed(0), +rmse.toFixed(2)]);
        if (k * px * px >= 3 && rmse < 0.2 && slope > 10 && slope < 60) ((window.__v3dStats ||= {}).sloped ||= []).push(+slope.toFixed(0)), yAt = (x, z) => Math.max(bx.base + 0.3, h0 + ga * (x - mx) + gb * (z - mz)); } }
    const Y = C.map(([x, z]) => yAt(x, z));
    for (const t of [[0, 1, 2], [0, 2, 3]]) { const A = C[t[0]], B = C[t[1]], D = C[t[2]], up = (B[1] - A[1]) * (D[0] - A[0]) - (B[0] - A[0]) * (D[1] - A[1]) >= 0, o = up ? t : [t[0], t[2], t[1]];
      for (const ix of o) { const Q = C[ix]; rp.push(Q[0], Y[ix], Q[1]); ruv.push(Q[0] / ew + 0.5, 0.5 - Q[1] / eh); rid.push(0); rcF.push(...OBST); rcS.push(...OBST); } }
    for (let e = 0; e < 4; e++) { const e2 = (e + 1) % 4, A = C[e], B = C[e2], ex = (A[0] + B[0]) / 2 - mx, ez = (A[1] + B[1]) / 2 - mz, nl = Math.hypot(ex, ez) || 1, nx = ex / nl, nz = ez / nl;
      const P4 = [[A[0], bx.base, A[1]], [B[0], bx.base, B[1]], [B[0], Y[e2], B[1]], [A[0], Y[e], A[1]]]; for (const ix of [0, 1, 2, 0, 2, 3]) { wp.push(...P4[ix]); wn.push(nx, 0, nz); wc.push(...plast); wt.push(Math.max(Y[e], Y[e2])); }
      lines.push(A[0], Y[e] + 0.04, A[1], B[0], Y[e2] + 0.04, B[1]); lineCol.push(...OBST, ...OBST); }
    const st = stat[bx.fid] ||= { n: 0, m2: 0, hn: 0, hm2: 0 }; st.m2 += (u1 - u0) * (v1 - v0); added++;
  }
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const q = j * W + i; if (top[q] !== top[q]) continue;
    const x0 = X(i) - px / 2 - SX, x1 = X(i) + px / 2 - SX, z0 = Z(j) - px / 2 - SZ, z1 = Z(j) + px / 2 - SZ, t = Math.round(top[q] * 10) / 10, b = base[q], kd = kind[q], col = kd === 2 ? conc : plast;
    top[q] = t; quad(x0, z0, x1, z1, t, kd); added++;
    { const f = fidAt[q], st = stat[f] ||= { n: 0, m2: 0, hn: 0, hm2: 0 }; if (kd === 1) st.m2 += px * px; else if (kd === 3) st.hm2 += px * px; }
    if (kd === 3) cut[q] = 255;
    for (const [a, c, nx, nz, ax, az, bx, bz] of [[1, 0, 1, 0, x1, z0, x1, z1], [-1, 0, -1, 0, x0, z0, x0, z1], [0, 1, 0, 1, x0, z1, x1, z1], [0, -1, 0, -1, x0, z0, x1, z0]]) {
      const x = i + a, y = j + c, r = (x < 0 || y < 0 || x >= W || y >= H) ? -1 : y * W + x, nt = r >= 0 && top[r] === top[r] ? Math.round(top[r] * 10) / 10 : NaN;
      if (kd === 1 && !(r >= 0 && kind[r] === 1 && top[r] === top[r])) ln(ax, az, bx, bz, t, OBST);
      if (kd === 3) { if (r >= 0 && kind[r] === 3 && top[r] === top[r]) continue; ln(ax, az, bx, bz, t, HOLE); const hi = r >= 0 && lod[r] === lod[r] ? lod[r] : b; side(ax, az, bx, bz, nx, nz, t, hi, plast); continue; }   // recess wall: from the floor up to the roof plane
      if (nt !== nt) side(ax, az, bx, bz, nx, nz, b, t, col); else if (t > nt + 0.04) side(ax, az, bx, bz, nx, nz, Math.max(nt, b), t, col);
    }
    if (kd === 2) for (const k of [0, 1, 2, 0, 2, 3]) { const P = [[x0, b, z0], [x1, b, z0], [x1, b, z1], [x0, b, z1]]; wp.push(...P[k]); wn.push(0, -1, 0); wc.push(...conc); wt.push(b); }
  }
  for (const mk of marks) { const st = stat[mk.fid] ||= { n: 0, m2: 0, hn: 0, hm2: 0 }; if (mk.kind === 1) st.n++; else st.hn++; }
  return { added, cut, W, H, px, shift: [SX, SZ], lines, lineCol, marks, stat };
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
