// 3D roof viewer: measured surface (Google Solar DSM), roof faces fitted as planes, walls along the LoD2 outline, trees, sky and a sun with shadows.
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Sky } from "three/addons/objects/Sky.js";

let active = null;                                   // current viewer, disposed when a new dossier is shown
const RAD = Math.PI / 180;
const b64 = (s, T) => { const bin = atob(s), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new T(u.buffer); };
const lerp = (a, b, t) => a + (b - a) * t;
const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
const DIRS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
const dirOf = az => DIRS[Math.floor(((az % 360) + 22.5) / 45) % 8];
const SUN_RAMP = [[0.12, 0.2, 0.52], [0.18, 0.55, 0.78], [0.95, 0.85, 0.3], [0.93, 0.35, 0.14]];
const sunColor = v => { const t = Math.min(1, Math.max(0, (v - 550) / 600)) * 3, k = Math.min(2, Math.floor(t)); return SUN_RAMP[k].map((c, i) => lerp(c, SUN_RAMP[k + 1][i], t - k)); };

// sun position for latitude, day of year and local solar time (equation of time ignored)
function sunPos(lat, day, hour) {
  const decl = 23.44 * RAD * Math.sin(2 * Math.PI * (284 + day) / 365), ha = (hour - 12) * 15 * RAD, la = lat * RAD;
  const el = Math.asin(Math.sin(la) * Math.sin(decl) + Math.cos(la) * Math.cos(decl) * Math.cos(ha));
  let az = Math.acos(Math.min(1, Math.max(-1, (Math.sin(decl) - Math.sin(el) * Math.sin(la)) / (Math.cos(el) * Math.cos(la)))));
  if (ha > 0) az = 2 * Math.PI - az;
  return { el, az };
}

window.show3d = async (d, azRGB) => {
  if (active) { active.dispose(); active = null; }
  const m = d.raw.model3d, W = m.w, H = m.h, px = m.pixel_m, n = W * H, faces = m.faces || [];
  const hts = Float32Array.from(b64(m.heights_b64, Int16Array), v => v / 100), fit = Float32Array.from(b64(m.fit_b64, Int16Array), v => v / 100);
  const mask = b64(m.mask_b64, Uint8Array), target = b64(m.target_b64, Uint8Array), face = b64(m.face_b64, Uint8Array);
  const kx = Math.cos(m.center[0] * RAD) * 111320, ky = 110540;
  const X = i => (i - (W - 1) / 2) * px, Z = j => (j - (H - 1) / 2) * px;     // x east, z south, y up
  const img = await new Promise((ok, no) => { const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = m.rgb; });
  const cv = document.createElement("canvas"); cv.width = W; cv.height = H; const cx = cv.getContext("2d", { willReadFrequently: true });
  cx.drawImage(img, 0, 0, W, H); const rgb = cx.getImageData(0, 0, W, H).data;

  // roof height field: fitted planes on the target, lightly smoothed measurement on other buildings, 0 elsewhere
  const roofH = new Float32Array(n);
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
    const q = j * W + i; if (!mask[q]) continue;
    if (target[q]) { roofH[q] = fit[q]; continue; }
    let s = 0, c = 0; for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < W && b < H && mask[b * W + a]) { s += hts[b * W + a]; c++; } }
    roofH[q] = s / c;
  }
  const px2i = x => Math.round(x / px + (W - 1) / 2), pz2j = z => Math.round(z / px + (H - 1) / 2);
  const roofAt = (x, z, r = 1) => { const i = px2i(x), j = pz2j(z); let best = 0; for (let dj = -r; dj <= r; dj++) for (let di = -r; di <= r; di++) { const a = i + di, b = j + dj; if (a >= 0 && b >= 0 && a < W && b < H && mask[b * W + a]) best = Math.max(best, roofH[b * W + a]); } return best; };
  for (let pass = 0; pass < 2; pass++) {           // 3x3 majority filter: removes single-pixel speckle on face borders
    const src = face.slice();
    for (let j = 1; j < H - 1; j++) for (let i = 1; i < W - 1; i++) { const q = j * W + i; if (!target[q]) continue; const cnt = {}; let bestId = src[q], bestN = 0;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) { const v = src[q + dj * W + di]; if (!target[q + dj * W + di]) continue; cnt[v] = (cnt[v] || 0) + 1; if (cnt[v] > bestN) { bestN = cnt[v]; bestId = v; } }
      if (bestN >= 5) face[q] = bestId; }
  }
  const byId = Object.fromEntries(faces.map(f => [f.id, f]));
  const faceCol = f => f.azimuth_deg == null || f.pitch_deg < 6 ? [0.7, 0.74, 0.8] : azRGB(f.azimuth_deg).map(v => v / 255);

  // ----- renderer, scene, sky, lights
  const host = document.querySelector("#v3d");
  const renderer = new THREE.WebGLRenderer({ antialias: true }); renderer.setPixelRatio(Math.min(2, devicePixelRatio));
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.62;
  host.prepend(renderer.domElement);
  const scene = new THREE.Scene(); scene.fog = new THREE.Fog(0xc9d8e6, 90, 420);
  const sky = new Sky(); sky.scale.setScalar(5000); scene.add(sky);
  Object.assign(sky.material.uniforms, { turbidity: { value: 5 }, rayleigh: { value: 1.6 }, mieCoefficient: { value: 0.004 }, mieDirectionalG: { value: 0.82 } });
  const hemi = new THREE.HemisphereLight(0xcfe3ff, 0x7d8a6a, 0.9); scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff1de, 3.1); sun.castShadow = true;
  const ext = Math.max(W, H) * px * 0.55; Object.assign(sun.shadow.camera, { left: -ext, right: ext, top: ext, bottom: -ext, near: 1, far: 400 });
  sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.06; scene.add(sun, sun.target);

  // ----- ground: the aerial photo, fading into a plain far field; shadows fall on a transparent overlay so the photo keeps its colours
  const aerial = new THREE.Texture(img); aerial.colorSpace = THREE.SRGBColorSpace; aerial.anisotropy = 8; aerial.needsUpdate = true;
  const fade = document.createElement("canvas"); fade.width = fade.height = 128; { const g = fade.getContext("2d"), gr = g.createRadialGradient(64, 64, 40, 64, 64, 64); gr.addColorStop(0, "#fff"); gr.addColorStop(1, "#000"); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); }
  const groundMat = new THREE.MeshBasicMaterial({ map: aerial, alphaMap: new THREE.CanvasTexture(fade), transparent: true, toneMapped: false });
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(W * px, H * px).rotateX(-Math.PI / 2), groundMat);
  const shadowCatcher = new THREE.Mesh(new THREE.PlaneGeometry(W * px, H * px).rotateX(-Math.PI / 2), new THREE.ShadowMaterial({ opacity: 0.42 })); shadowCatcher.position.y = 0.015; shadowCatcher.receiveShadow = true;
  const far = new THREE.Mesh(new THREE.CircleGeometry(900, 48).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x8c9a78 })); far.position.y = -0.06;
  scene.add(ground, shadowCatcher, far);

  // ----- roofs: one non-indexed mesh, one cell = 2 triangles carrying its face id, flat shaded so the fitted faces stay crisp
  const full = (i, j) => i >= 0 && j >= 0 && i < W - 1 && j < H - 1 && mask[j * W + i] && mask[j * W + i + 1] && mask[(j + 1) * W + i] && mask[(j + 1) * W + i + 1];
  const cells = []; for (let j = 0; j < H - 1; j++) for (let i = 0; i < W - 1; i++) if (full(i, j)) cells.push(i, j);
  const nc = cells.length / 2, pos = new Float32Array(nc * 18), uv = new Float32Array(nc * 12), fid = new Float32Array(nc * 6);
  const cols = { faces: new Float32Array(nc * 18), sun: new Float32Array(nc * 18) };
  for (let c = 0; c < nc; c++) {
    const i = cells[c * 2], j = cells[c * 2 + 1], qa = j * W + i, qb = qa + 1, qc = qa + W, qe = qc + 1;
    const corners = [[i, j, qa], [i + 1, j, qb], [i, j + 1, qc], [i + 1, j + 1, qe]], tri = [0, 2, 1, 1, 2, 3];
    const votes = {}; for (const q of [qa, qb, qc, qe]) if (face[q]) votes[face[q]] = (votes[face[q]] || 0) + 1;
    const f = +(Object.entries(votes).sort((a, b) => b[1] - a[1])[0] || [0])[0], F = byId[f];
    const isT = target[qa] || target[qb] || target[qc] || target[qe];
    const cf = F ? faceCol(F) : isT ? [0.6, 0.6, 0.63] : [0.78, 0.78, 0.8], cs = F && F.sun_kwh_kw ? sunColor(F.sun_kwh_kw) : isT ? [0.6, 0.6, 0.63] : [0.78, 0.78, 0.8];
    tri.forEach((t, v) => { const [ci, cj, q] = corners[t], o = c * 6 + v; pos.set([X(ci), roofH[q], Z(cj)], o * 3); uv.set([ci / (W - 1), 1 - cj / (H - 1)], o * 2); fid[o] = f; cols.faces.set(cf, o * 3); cols.sun.set(cs, o * 3); });
  }
  const rg = new THREE.BufferGeometry(); rg.setAttribute("position", new THREE.BufferAttribute(pos, 3)); rg.setAttribute("uv", new THREE.BufferAttribute(uv, 2));
  rg.setAttribute("faceId", new THREE.BufferAttribute(fid, 1)); rg.setAttribute("color", new THREE.BufferAttribute(cols.faces, 3));
  const uHi = { value: -1 };
  const hook = (mat, key) => { mat.customProgramCacheKey = () => key; mat.onBeforeCompile = sh => { sh.uniforms.uHi = uHi;
    sh.vertexShader = "attribute float faceId;\nvarying float vFace;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vFace = faceId;");
    sh.fragmentShader = "varying float vFace;\nuniform float uHi;\n" + sh.fragmentShader.replace("#include <color_fragment>", "#include <color_fragment>\n if (abs(vFace - uHi) < 0.5) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(1.0, 0.86, 0.3), 0.5);"); }; return mat; };
  const roofPhoto = hook(new THREE.MeshStandardMaterial({ map: aerial, roughness: 0.88, metalness: 0, flatShading: true }), "roofPhoto");
  const roofColor = hook(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, metalness: 0, flatShading: true }), "roofColor");
  const roofMesh = new THREE.Mesh(rg, roofPhoto); roofMesh.castShadow = roofMesh.receiveShadow = true; scene.add(roofMesh);

  // face boundaries as thin lines
  const lines = []; for (let c = 0; c < nc; c++) { const i = cells[c * 2], j = cells[c * 2 + 1], q = j * W + i, f = face[q]; if (!f) continue;
    const nbr = [[i + 1, j, 0], [i, j + 1, 1]]; for (const [a, b, dirn] of nbr) { if (a >= W - 1 || b >= H - 1) continue; const g = face[b * W + a]; if (!g || g === f) continue;
      const [p, r] = dirn === 0 ? [[i + 1, j], [i + 1, j + 1]] : [[i, j + 1], [i + 1, j + 1]]; lines.push(X(p[0]), roofH[p[1] * W + p[0]] + 0.03, Z(p[1]), X(r[0]), roofH[r[1] * W + r[0]] + 0.03, Z(r[1])); } }
  const lg = new THREE.BufferGeometry(); lg.setAttribute("position", new THREE.Float32BufferAttribute(lines, 3));
  const edges = new THREE.LineSegments(lg, new THREE.LineBasicMaterial({ color: 0x1b2430, transparent: true, opacity: 0.55 })); edges.visible = false; scene.add(edges);

  // ----- walls along the LoD2 outlines (fallback: along the building mask), plaster with procedural windows
  const viz = ((d.raw.buildings || {}).viz) || {}, bld = (d.raw.buildings || {}).building || {};
  const wp = [], wn = [], wc = [], wt = [];
  const toXZ = r => r.map(p => [(p[0] - m.center[1]) * kx, -(p[1] - m.center[0]) * ky]);
  const inRing = (pt, r) => { let c = false; for (let a = 0, b = r.length - 1; a < r.length; b = a++) { const [x1, z1] = r[a], [x2, z2] = r[b]; if ((z1 > pt[1]) !== (z2 > pt[1]) && pt[0] < (x2 - x1) * (pt[1] - z1) / (z2 - z1) + x1) c = !c; } return c; };
  const wallSeg = (x1, z1, x2, z2, nx, nz, col, topAt) => {
    const len = Math.hypot(x2 - x1, z2 - z1), steps = Math.max(1, Math.ceil(len / 0.4));
    for (let s = 0; s < steps; s++) {
      const a = s / steps, b = (s + 1) / steps, ax = lerp(x1, x2, a), az = lerp(z1, z2, a), bx = lerp(x1, x2, b), bz = lerp(z1, z2, b), ta = topAt(ax, az), tb = topAt(bx, bz);
      if (ta < 0.4 && tb < 0.4) continue;
      const P = [[ax, 0, az], [bx, 0, bz], [bx, tb, bz], [ax, ta, az]];
      const ex = [P[0], P[1], P[2], P[0], P[2], P[3]], tops = [ta, tb, tb, ta, tb, ta];
      const e1 = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], e2 = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]];
      const cx_ = e1[1] * e2[2] - e1[2] * e2[1], cz_ = e1[0] * e2[1] - e1[1] * e2[0], flip = (cx_ * nx + cz_ * nz) < 0;
      const order = flip ? [0, 2, 1, 3, 5, 4] : [0, 1, 2, 3, 4, 5];
      order.forEach(k => { wp.push(...ex[k]); wn.push(nx, 0, nz); wc.push(...col); wt.push(tops[k]); });
    }
  };
  const eave = bld.eave_m || 3, topFor = isT => (x, z) => { const r = roofAt(x, z, 2); return r > 0.5 ? r : isT ? eave : 0; };   // no roof in the data = no wall (outline reaches beyond the crop)
  const rings = [...(viz.target || []).map(r => [toXZ(r), true]), ...(viz.neighbours || []).flat().map(r => [toXZ(r), false])];
  if (rings.length) {
    for (const [r, isT] of rings) for (let k = 0; k < r.length - 1; k++) {
      const [x1, z1] = r[k], [x2, z2] = r[k + 1], len = Math.hypot(x2 - x1, z2 - z1); if (len < 0.2) continue;
      let nx = (z2 - z1) / len, nz = -(x2 - x1) / len; if (inRing([(x1 + x2) / 2 + nx * 0.15, (z1 + z2) / 2 + nz * 0.15], r)) { nx = -nx; nz = -nz; }
      wallSeg(x1, z1, x2, z2, nx, nz, isT ? [0.93, 0.9, 0.84] : [0.88, 0.88, 0.86], (x, z) => topFor(isT)(x - nx * 0.4, z - nz * 0.4));
    }
  } else {
    for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) {
      const q = j * W + i; if (!mask[q]) continue;
      if (i < W - 1 && mask[q + 1]) { const fa = full(i, j - 1), fb = full(i, j); if (fa !== fb) wallSeg(X(i), Z(j), X(i + 1), Z(j), 0, fa ? 1 : -1, [0.9, 0.88, 0.84], (x, z) => roofAt(x, z, 0)); }
      if (j < H - 1 && mask[q + W]) { const fl = full(i - 1, j), fr = full(i, j); if (fl !== fr) wallSeg(X(i), Z(j), X(i), Z(j + 1), fl ? 1 : -1, 0, [0.9, 0.88, 0.84], (x, z) => roofAt(x, z, 0)); }
    }
  }
  const wg = new THREE.BufferGeometry(); wg.setAttribute("position", new THREE.Float32BufferAttribute(wp, 3)); wg.setAttribute("normal", new THREE.Float32BufferAttribute(wn, 3));
  wg.setAttribute("color", new THREE.Float32BufferAttribute(wc, 3)); wg.setAttribute("topH", new THREE.Float32BufferAttribute(wt, 1));
  const storey = Math.min(3.4, Math.max(2.6, (bld.eave_m || bld.height_m || 6) / Math.max(1, bld.floors || 2)));
  const wallMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide });
  wallMat.customProgramCacheKey = () => "walls";
  wallMat.onBeforeCompile = sh => {
    sh.uniforms.uStorey = { value: storey };
    sh.vertexShader = "attribute float topH;\nvarying float vTop;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n" + sh.vertexShader.replace("#include <begin_vertex>", "#include <begin_vertex>\n vTop = topH; vWPos = (modelMatrix * vec4(position, 1.0)).xyz; vWN = normalize(mat3(modelMatrix) * normal);");
    sh.fragmentShader = "uniform float uStorey;\nvarying float vTop;\nvarying vec3 vWPos;\nvarying vec3 vWN;\n" + sh.fragmentShader.replace("#include <color_fragment>", `#include <color_fragment>
      vec2 tg = normalize(vec2(-vWN.z, vWN.x)); float u = dot(vWPos.xz, tg) / 3.0, v = vWPos.y / uStorey; vec2 cc = vec2(fract(u), fract(v));
      float inner = step(0.30, cc.x) * step(cc.x, 0.70) * step(0.32, cc.y) * step(cc.y, 0.80) * step(0.9, vWPos.y) * step(vWPos.y + 0.3, vTop);
      float frame = step(0.24, cc.x) * step(cc.x, 0.76) * step(0.26, cc.y) * step(cc.y, 0.86) * step(0.9, vWPos.y) * step(vWPos.y + 0.3, vTop);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.96), frame - inner);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.08, 0.11, 0.16) + 0.1 * vec3(0.45, 0.6, 0.8) * (0.5 + 0.5 * cc.y), inner);
      diffuseColor.rgb *= mix(0.78, 1.0, smoothstep(0.0, 0.5, vWPos.y));`);
  };
  const walls = new THREE.Mesh(wg, wallMat); walls.castShadow = walls.receiveShadow = true; scene.add(walls);

  // ----- trees: canopies where the surface is tall and not a building
  let tgtTop = 0; for (let q = 0; q < n; q++) if (target[q]) tgtTop = Math.max(tgtTop, roofH[q]);
  const treeCap = Math.max(6, tgtTop + 0.5);       // canopies never rise above the target ridge, so they cannot hide the roof from a normal view
  // one tree per local height peak of the vegetation (surface above 2.5 m that is not a building), size from the measured height
  const treePos = [], V = new Float32Array(n), R = Math.max(3, Math.round(2.4 / px));
  for (let q = 0; q < n; q++) V[q] = !mask[q] && hts[q] > 2.5 ? hts[q] : 0;
  for (let j = R; j < H - R; j += 1) for (let i = R; i < W - R; i += 1) {
    const q = j * W + i, v = V[q]; if (v < 3) continue;
    let peak = true; for (let dj = -R; dj <= R && peak; dj += 2) for (let di = -R; di <= R; di += 2) { const w = V[q + dj * W + di]; if (w > v || (w === v && (dj < 0 || (dj === 0 && di < 0)))) { peak = false; break; } }
    if (!peak || treePos.length >= 500) continue;
    let r = 0, g = 0, b = 0, c = 0; for (let dj = -2; dj <= 2; dj++) for (let di = -2; di <= 2; di++) { const o = (q + dj * W + di) * 4; r += rgb[o]; g += rgb[o + 1]; b += rgb[o + 2]; c++; }
    treePos.push({ x: X(i), z: Z(j), h: v, c: [r / c / 255, g / c / 255, b / c / 255] });
  }
  const canopy = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(1, 2), new THREE.MeshStandardMaterial({ roughness: 1 }), Math.max(1, treePos.length));
  const trunk = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.12, 0.2, 1, 6), new THREE.MeshStandardMaterial({ color: 0x4a3a2c, roughness: 1 }), Math.max(1, treePos.length));
  const mt = new THREE.Matrix4(), q4 = new THREE.Quaternion(), tmpc = new THREE.Color();
  treePos.forEach((t, k) => { const top = Math.min(t.h, treeCap), ry = Math.max(1.6, Math.min(top * 0.5, 5)), rx = Math.max(1.5, Math.min(t.h * 0.26, 4.2)), cy = Math.max(ry, top - ry), rot = (t.x * 7.3 + t.z * 3.1) % 6.28;
    q4.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rot); mt.compose(new THREE.Vector3(t.x, cy, t.z), q4, new THREE.Vector3(rx, ry, rx)); canopy.setMatrixAt(k, mt);
    tmpc.setRGB(Math.min(1, t.c[0] * 1.25 + 0.04), Math.min(1, t.c[1] * 1.35 + 0.07), Math.min(1, t.c[2] * 1.1 + 0.03)); canopy.setColorAt(k, tmpc);
    mt.compose(new THREE.Vector3(t.x, Math.max(0.2, cy - ry) / 2, t.z), new THREE.Quaternion(), new THREE.Vector3(1, Math.max(0.4, cy - ry), 1)); trunk.setMatrixAt(k, mt); });
  if (!treePos.length) { canopy.count = 0; trunk.count = 0; }
  canopy.castShadow = canopy.receiveShadow = trunk.castShadow = true; scene.add(canopy, trunk);

  // ----- face labels
  const label = (text, sub, x, y, z) => { const c = document.createElement("canvas"); c.width = 256; c.height = 112; const t = c.getContext("2d"); t.textAlign = "center";
    t.font = "700 52px system-ui"; t.lineWidth = 9; t.strokeStyle = "rgba(0,0,0,.75)"; t.strokeText(text, 128, 48); t.fillStyle = "#fff"; t.fillText(text, 128, 48);
    t.font = "600 30px system-ui"; t.lineWidth = 7; t.strokeText(sub, 128, 94); t.fillStyle = "#e9eef5"; t.fillText(sub, 128, 94);
    const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false, transparent: true })); sp.scale.set(6.4, 2.8, 1); sp.position.set(x, y, z); sp.renderOrder = 9; return sp; };
  const labels = new THREE.Group(), acc = {};
  for (let j = 0; j < H; j++) for (let i = 0; i < W; i++) { const f = face[j * W + i]; if (f) { const a = acc[f] || (acc[f] = [0, 0, 0, 0]); a[0] += X(i); a[1] += Z(j); a[2] += roofH[j * W + i]; a[3]++; } }
  const labelOf = (f, mode) => mode === "sun" ? [f.sun_kwh_kw ? f.sun_kwh_kw + "" : "–", ""] : [Math.round(f.pitch_deg) + "°", f.azimuth_deg == null ? "flat" : dirOf(f.azimuth_deg)];
  const putLabels = mode => { labels.clear(); const placed = []; for (const f of faces.slice().sort((a, b) => b.area_m2 - a.area_m2)) { const a = acc[f.id]; if (!a || f.area_m2 < 9) continue; const cxm = a[0] / a[3], czm = a[1] / a[3]; if (placed.some(([x, z]) => Math.hypot(x - cxm, z - czm) < 3.4)) continue; placed.push([cxm, czm]); const [t, s] = labelOf(f, mode); labels.add(label(t, s, a[0] / a[3], a[2] / a[3] + 1.5, a[1] / a[3])); } };
  scene.add(labels);

  // ----- camera
  let tx = 0, tz = 0, ty = 0, cnt = 0; for (let q = 0; q < n; q++) if (target[q]) { tx += X(q % W); tz += Z((q / W) | 0); ty += roofH[q]; cnt++; }
  const ctr = new THREE.Vector3(cnt ? tx / cnt : 0, cnt ? ty / cnt / 2 : 2, cnt ? tz / cnt : 0), reach = Math.max(30, Math.sqrt(cnt * px * px) * 3.4);
  const cam = new THREE.PerspectiveCamera(38, 1, 0.5, 8000), home = new THREE.Vector3(ctr.x + reach * 0.45, ctr.y + reach * 1.15, ctr.z + reach * 0.85);
  cam.position.copy(home);
  const controls = new OrbitControls(cam, renderer.domElement); controls.target.copy(ctr); controls.enableDamping = true; controls.maxPolarAngle = Math.PI * 0.495; controls.minDistance = 5; controls.maxDistance = 200; controls.update();
  const size = () => { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const ro = new ResizeObserver(size); ro.observe(host); size();

  // ----- sun
  const dateSel = document.querySelector("#sunDate"), hourIn = document.querySelector("#sunHour"), sunLbl = document.querySelector("#sunLbl");
  const setSun = () => {
    const { el, az } = sunPos(m.center[0], +dateSel.value, +hourIn.value), up = Math.max(el, -0.1), hh = Math.floor(+hourIn.value), mm = Math.round((+hourIn.value - hh) * 60);
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));   // x east, z = -north
    sun.position.copy(ctr).addScaledVector(dir, 160); sun.target.position.copy(ctr); sun.target.updateMatrixWorld();
    const day = Math.max(0, Math.min(1, el / (12 * RAD))); sun.intensity = 3.1 * day; hemi.intensity = lerp(0.12, 0.9, day);
    sun.color.setRGB(1, lerp(0.62, 0.95, Math.min(1, el / (25 * RAD))), lerp(0.4, 0.88, Math.min(1, el / (25 * RAD))));
    sky.material.uniforms.sunPosition.value.copy(dir.clone().multiplyScalar(1000)); renderer.toneMappingExposure = lerp(0.12, 0.62, day);
    sunLbl.textContent = `${String(hh).padStart(2, "0")}:${String(mm).padStart(2, "0")} solar time · ` + (el > 0 ? `sun ${Math.round(el / RAD)}° high, from ${dirOf(az / RAD)}` : "sun below the horizon");
  };
  dateSel.oninput = hourIn.oninput = setSun; setSun();

  // ----- modes, hover, table
  const LEG = {
    photo: `<span>Real aerial image on the measured roof, windows are generic</span><span><i class="dot" style="background:#e8d870"></i>hovered face</span>`,
    faces: `<span><i class="dot" style="background:#16844a"></i>faces south</span><span><i class="dot" style="background:#e8a014"></i>east / west</span><span><i class="dot" style="background:#567096"></i>north</span><span><i class="dot" style="background:#b3bccc"></i>flat</span><span><i class="dot" style="background:#c7c7cc"></i>other buildings</span>`,
    sun: `<span><i class="dot" style="background:#1f3385"></i>550</span><span><i class="dot" style="background:#2e8cc7"></i></span><span><i class="dot" style="background:#f2d94d"></i></span><span><i class="dot" style="background:#ed5924"></i>1150 kWh per kWp and year (Solar API)</span>` };
  let mode = "photo";
  const setMode = k => {
    mode = k; roofMesh.material = k === "photo" ? roofPhoto : roofColor;
    if (k !== "photo") { rg.setAttribute("color", new THREE.BufferAttribute(k === "sun" ? cols.sun : cols.faces, 3)); }
    edges.visible = k !== "photo"; labels.visible = k !== "photo"; if (k !== "photo") putLabels(k);
    document.querySelectorAll(".modes button[data-mode]").forEach(b => b.classList.toggle("on", b.dataset.mode === k)); document.querySelector("#v3dleg").innerHTML = LEG[k];
  };
  document.querySelectorAll(".modes button[data-mode]").forEach(b => b.onclick = () => setMode(b.dataset.mode));
  let trees = true; document.querySelector("#v3dTrees").onclick = e => { trees = !trees; canopy.visible = trunk.visible = trees; e.target.classList.toggle("on", trees); };
  document.querySelector("#v3dReset").onclick = () => { cam.position.copy(home); controls.target.copy(ctr); controls.update(); };
  document.querySelector("#v3dTop").onclick = () => { cam.position.set(ctr.x + 0.01, ctr.y + reach * 1.7, ctr.z + 0.01); controls.target.copy(ctr); controls.update(); };

  const tip = document.querySelector("#v3dtip"), ray = new THREE.Raycaster(), mouse = new THREE.Vector2();
  const rows = () => document.querySelectorAll(".facerow");
  const show = id => { uHi.value = id; rows().forEach(r => r.classList.toggle("hot", +r.dataset.id === id)); };
  const info = f => `<b>${f.azimuth_deg == null ? "Flat" : dirOf(f.azimuth_deg) + " (" + Math.round(f.azimuth_deg) + "°)"}, ${f.pitch_deg}° pitch</b><br>${f.area_m2} m² measured` + (f.sun_kwh_kw ? `<br>${f.sun_kwh_kw} kWh per kWp and year` : "") + `<br>fit ±${Math.round(f.rmse_m * 100)} cm`;
  renderer.domElement.addEventListener("pointermove", e => {
    const r = renderer.domElement.getBoundingClientRect(); mouse.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(mouse, cam); const hit = ray.intersectObject(roofMesh)[0]; let id = -1;
    if (hit) { const i = px2i(hit.point.x), j = pz2j(hit.point.z); id = i >= 0 && j >= 0 && i < W && j < H ? face[j * W + i] || -1 : -1; }
    if (id > 0 && byId[id]) { tip.innerHTML = info(byId[id]); tip.style.display = "block"; tip.style.left = (e.clientX - r.left + 14) + "px"; tip.style.top = (e.clientY - r.top + 14) + "px"; } else tip.style.display = "none";
    if (id !== uHi.value) show(id);
  });
  renderer.domElement.addEventListener("pointerleave", () => { tip.style.display = "none"; show(-1); });

  const tot = faces.reduce((t, f) => t + f.area_m2, 0), solarTot = faces.reduce((t, f) => t + f.solar_area_m2, 0);
  const sw = f => `rgb(${faceCol(f).map(v => Math.round(v * 255)).join(",")})`;
  document.querySelector("#v3dfaces").innerHTML = faces.length ? `<table class="ftab"><thead><tr><th></th><th>Face</th><th>Pitch (measured / Solar)</th><th>Area measured</th><th>Sun per kWp·a</th><th>Fit</th></tr></thead><tbody>` +
    faces.slice().sort((a, b) => b.area_m2 - a.area_m2).map(f => `<tr class="facerow" data-id="${f.id}"><td><i class="dot" style="background:${sw(f)}"></i></td><td>${f.azimuth_deg == null ? "Flat" : dirOf(f.azimuth_deg) + " " + Math.round(f.azimuth_deg) + "°"}</td><td>${f.pitch_deg}° / ${f.solar_pitch_deg}°</td><td>${f.area_m2} m²</td><td>${f.sun_kwh_kw ?? "–"}</td><td>±${Math.round(f.rmse_m * 100)} cm</td></tr>`).join("") +
    `</tbody></table><div class="cap">${faces.length} faces fitted to the measured surface, ${tot.toFixed(0)} m² (Solar API: ${solarTot.toFixed(0)} m², it measures from a coarser model). Pitch deviates from the Solar value where the roof is not one clean plane. Hover a row to find the face.</div>` : "";
  rows().forEach(r => { r.onmouseenter = () => show(+r.dataset.id); r.onmouseleave = () => show(-1); });
  setMode("photo");

  let raf = 0; const loop = () => { controls.update(); renderer.render(scene, cam); raf = requestAnimationFrame(loop); }; loop();
  active = { dispose() { cancelAnimationFrame(raf); ro.disconnect(); controls.dispose(); scene.traverse(o => { o.geometry?.dispose?.(); const mt_ = o.material; (Array.isArray(mt_) ? mt_ : mt_ ? [mt_] : []).forEach(x => { x.map?.dispose?.(); x.dispose(); }); }); renderer.dispose(); renderer.domElement.remove(); } };
};
