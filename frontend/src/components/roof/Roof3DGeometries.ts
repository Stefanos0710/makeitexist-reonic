import * as THREE from "three";
import type { CardId } from "./roofTypes";

/** Deterministic PRNG so textures look crisp & consistent across renders. */
function makeRng(seedStart: number) {
  let seed = seedStart >>> 0;
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
}

let cachedGrainTexture: THREE.CanvasTexture | null = null;

function getGrainTexture(): THREE.CanvasTexture {
  if (cachedGrainTexture) return cachedGrainTexture;
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const img = ctx.createImageData(size, size);
  const rand = makeRng(421337);
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 110 + Math.floor(rand() * 38);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 3);
  cachedGrainTexture = tex;
  return tex;
}

function makeMat(
  color: number,
  roughness = 0.72,
  metalness = 0.04,
  bumpScale = 0.018
): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({
    color,
    roughness,
    metalness,
    bumpMap: bumpScale > 0 ? getGrainTexture() : null,
    bumpScale,
  });
}

function enableShadows(obj: THREE.Object3D): void {
  obj.traverse((child) => {
    if ((child as THREE.Mesh).isMesh) {
      const m = child as THREE.Mesh;
      if (!(m.material instanceof THREE.ShadowMaterial)) {
        m.castShadow = true;
      }
      m.receiveShadow = true;
    }
  });
}

function addGroundShadow(root: THREE.Group, y = -0.78): void {
  const catcher = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 5.5),
    new THREE.ShadowMaterial({ opacity: 0.14 })
  );
  catcher.rotation.x = -Math.PI / 2;
  catcher.position.y = y;
  catcher.receiveShadow = true;
  root.add(catcher);
}

/** Shared warm cedar roof batten + rafter base for all 12 roof swatches. */
function buildTimberSubframe(width = 2.36, depth = 1.98, withUnderlayment = false): THREE.Group {
  const g = new THREE.Group();
  const rafterMat = makeMat(0x6d4227, 0.85, 0.02, 0.025);
  const battenMat = makeMat(0x9a643d, 0.82, 0.02, 0.02);
  const fasciaMat = makeMat(0x472a18, 0.86, 0.02, 0.02);

  const rafterGeo = new THREE.BoxGeometry(0.14, 0.16, depth);
  for (const x of [-width * 0.39, 0, width * 0.39]) {
    const r = new THREE.Mesh(rafterGeo, rafterMat);
    r.position.set(x, -0.16, 0);
    g.add(r);
  }

  // Dark roof underlayment membrane beneath battens (visible through missing tiles!)
  if (withUnderlayment) {
    const membrane = new THREE.Mesh(
      new THREE.BoxGeometry(width - 0.04, 0.03, depth - 0.08),
      makeMat(0x23262b, 0.94, 0.02, 0.015)
    );
    membrane.position.set(0, -0.1, 0);
    g.add(membrane);
  }

  const battenGeo = new THREE.BoxGeometry(width - 0.06, 0.065, 0.1);
  for (const z of [-depth * 0.34, 0, depth * 0.34]) {
    const b = new THREE.Mesh(battenGeo, battenMat);
    b.position.set(0, -0.055, z);
    g.add(b);
  }

  const fascia = new THREE.Mesh(
    new THREE.BoxGeometry(width + 0.02, 0.2, 0.08),
    fasciaMat
  );
  fascia.position.set(0, -0.15, depth * 0.48);
  g.add(fascia);

  return g;
}

/**
 * Helper: build a wave-profile ExtrudeGeometry with clean normalized planar UVs
 * (0..1 across xMin..xMax and 0..1 along Z slope) so procedural moss & crack textures
 * hug every 3D valley and ridge seamlessly!
 */
function createWaveCourseGeometry(
  xMin: number,
  xMax: number,
  samples: number,
  thickness: number,
  lengthZ: number,
  profileFn: (x: number) => number
): THREE.ExtrudeGeometry {
  const shape = new THREE.Shape();
  for (let i = 0; i <= samples; i++) {
    const t = i / samples;
    const x = xMin + (xMax - xMin) * t;
    const y = profileFn(x) + thickness / 2;
    if (i === 0) shape.moveTo(x, y);
    else shape.lineTo(x, y);
  }
  for (let i = samples; i >= 0; i--) {
    const t = i / samples;
    const x = xMin + (xMax - xMin) * t;
    const y = profileFn(x) - thickness / 2;
    shape.lineTo(x, y);
  }
  shape.closePath();

  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: lengthZ,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.012,
    bevelSegments: 2,
  });

  // Assign top-down planar UVs mapped cleanly to [0..1] x [0..1]
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  const spanX = Math.max(0.001, xMax - xMin);
  const spanZ = Math.max(0.001, lengthZ);
  for (let i = 0; i < pos.count; i++) {
    const u = (pos.getX(i) - xMin) / spanX;
    const v = pos.getZ(i) / spanZ;
    uv.setXY(i, u, v);
  }
  uv.needsUpdate = true;

  return geo;
}

/* ============================================================================
   1. FIVE ROOF TILE TYPE 3D MODELS
   ============================================================================ */

function buildBeaverTail(): THREE.Group {
  const root = new THREE.Group();
  const slope = new THREE.Group();
  slope.add(buildTimberSubframe(2.32, 1.96));

  const makeScaleGeo = (tileW: number, tileLen = 0.8) => {
    const r = tileW / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-r, 0);
    shape.lineTo(-r, tileLen - r);
    shape.absarc(0, tileLen - r, r, Math.PI, 0, true);
    shape.lineTo(r, 0);
    shape.closePath();

    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.055,
      bevelEnabled: true,
      bevelThickness: 0.015,
      bevelSize: 0.012,
      bevelSegments: 2,
      curveSegments: 18,
    });
    geo.rotateX(Math.PI / 2);
    return geo;
  };

  const fullGeo = makeScaleGeo(0.56, 0.8);
  const halfGeo = makeScaleGeo(0.28, 0.8);

  const clayTones = [0xdd5e34, 0xe66b41, 0xd0532a, 0xeb784e, 0xd75930];
  const mats = clayTones.map((c) => makeMat(c, 0.64, 0.04, 0.02));

  let idx = 0;
  for (const row of [
    { z: -0.92, y: 0.22 },
    { z: 0.24, y: 0.085 },
  ]) {
    for (const x of [-0.86, -0.286, 0.286, 0.86]) {
      const m = new THREE.Mesh(fullGeo, mats[idx % mats.length]);
      m.position.set(x, row.y, row.z);
      m.rotation.x = -0.06;
      slope.add(m);
      idx++;
    }
  }

  for (const x of [-0.575, 0.0, 0.575]) {
    const m = new THREE.Mesh(fullGeo, mats[idx % mats.length]);
    m.position.set(x, 0.152, -0.34);
    m.rotation.x = -0.06;
    slope.add(m);
    idx++;
  }
  for (const x of [-1.01, 1.01]) {
    const m = new THREE.Mesh(halfGeo, mats[idx % mats.length]);
    m.position.set(x, 0.152, -0.34);
    m.rotation.x = -0.06;
    slope.add(m);
    idx++;
  }

  slope.rotation.x = 0.36;
  root.add(slope);
  addGroundShadow(root);
  enableShadows(root);
  return root;
}

function buildFlatTile(): THREE.Group {
  const root = new THREE.Group();
  const slope = new THREE.Group();
  slope.add(buildTimberSubframe(2.36, 1.98));

  const makeSlab = (w: number, len = 0.67) => {
    const hw = w / 2;
    const shape = new THREE.Shape();
    shape.moveTo(-hw, 0);
    shape.lineTo(hw, 0);
    shape.lineTo(hw, len);
    shape.lineTo(-hw, len);
    shape.closePath();
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth: 0.065,
      bevelEnabled: true,
      bevelThickness: 0.018,
      bevelSize: 0.016,
      bevelSegments: 2,
    });
    geo.rotateX(Math.PI / 2);
    return geo;
  };

  const fullGeo = makeSlab(0.75, 0.67);
  const halfGeo = makeSlab(0.36, 0.67);
  const grooveGeo = new THREE.BoxGeometry(0.032, 0.025, 0.63);
  const grooveMat = makeMat(0x182230, 0.6, 0.1, 0.01);

  const slateTones = [0x3b485b, 0x46556b, 0x344051, 0x414f64];
  const mats = slateTones.map((c) => makeMat(c, 0.48, 0.16, 0.014));

  const addCourse = (z: number, y: number, staggered: boolean, seed: number) => {
    const specs = staggered
      ? [
          { x: -0.99, geo: halfGeo, w: 0.36 },
          { x: -0.39, geo: fullGeo, w: 0.75 },
          { x: 0.39, geo: fullGeo, w: 0.75 },
          { x: 0.99, geo: halfGeo, w: 0.36 },
        ]
      : [
          { x: -0.785, geo: fullGeo, w: 0.75 },
          { x: 0.0, geo: fullGeo, w: 0.75 },
          { x: 0.785, geo: fullGeo, w: 0.75 },
        ];

    specs.forEach((sp, i) => {
      const tg = new THREE.Group();
      tg.add(new THREE.Mesh(sp.geo, mats[(seed + i) % mats.length]));
      if (sp.w > 0.5) {
        const groove = new THREE.Mesh(grooveGeo, grooveMat);
        groove.position.set(sp.w / 2 - 0.045, -0.02, 0.335);
        tg.add(groove);
      }
      tg.position.set(sp.x, y, z);
      tg.rotation.x = -0.045;
      slope.add(tg);
    });
  };

  addCourse(-0.96, 0.22, false, 0);
  addCourse(-0.34, 0.155, true, 2);
  addCourse(0.28, 0.09, false, 1);

  slope.rotation.x = 0.36;
  root.add(slope);
  addGroundShadow(root);
  enableShadows(root);
  return root;
}

function buildPantile(): THREE.Group {
  const root = new THREE.Group();
  const slope = new THREE.Group();
  slope.add(buildTimberSubframe(2.38, 1.98));

  const period = 0.78;
  const sWave = (x: number) => {
    const phase = (x / period) * Math.PI * 2;
    return 0.15 * Math.sin(phase) + 0.025 * Math.sin(2 * phase);
  };

  const clayTones = [0xe25822, 0xd84e1b, 0xe86129];
  const mats = clayTones.map((c) => makeMat(c, 0.58, 0.04, 0.018));

  const cols = [-1.17, -0.39, 0.39];
  const colW = 0.768;

  cols.forEach((xStart, cIdx) => {
    const singleGeo = createWaveCourseGeometry(xStart, xStart + colW, 28, 0.088, 1.01, sWave);
    const topTile = new THREE.Mesh(singleGeo, mats[cIdx % mats.length]);
    topTile.position.set(0, 0.225, -0.98);
    topTile.rotation.x = -0.055;
    slope.add(topTile);

    const botTile = new THREE.Mesh(singleGeo, mats[(cIdx + 1) % mats.length]);
    botTile.position.set(0, 0.13, -0.02);
    botTile.rotation.x = -0.055;
    slope.add(botTile);
  });

  slope.rotation.x = 0.36;
  root.add(slope);
  addGroundShadow(root);
  enableShadows(root);
  return root;
}

function buildFrankfurtPan(): THREE.Group {
  const root = new THREE.Group();
  const slope = new THREE.Group();
  slope.add(buildTimberSubframe(2.4, 1.98));

  const period = 0.8;
  const frankfurtProfile = (x: number) => {
    const u = ((((x + period / 2) % period) + period) % period) / period;
    const d = Math.abs(u - 0.5);
    if (d < 0.21) {
      const a = (d / 0.21) * (Math.PI / 2);
      return 0.22 * Math.cos(a) - 0.045;
    }
    return -0.045 + 0.007 * Math.cos((d - 0.36) * 20);
  };

  const concreteTones = [0x586373, 0x616d7e, 0x515c6b];
  const mats = concreteTones.map((c) => makeMat(c, 0.74, 0.06, 0.032));

  const cols = [-1.2, -0.4, 0.4];
  const colW = 0.786;

  cols.forEach((xStart, cIdx) => {
    const singleGeo = createWaveCourseGeometry(
      xStart,
      xStart + colW,
      36,
      0.108,
      1.01,
      frankfurtProfile
    );
    const topTile = new THREE.Mesh(singleGeo, mats[cIdx % mats.length]);
    topTile.position.set(0, 0.225, -0.98);
    topTile.rotation.x = -0.05;
    slope.add(topTile);

    const botTile = new THREE.Mesh(singleGeo, mats[(cIdx + 1) % mats.length]);
    botTile.position.set(0, 0.13, -0.02);
    botTile.rotation.x = -0.05;
    slope.add(botTile);
  });

  slope.rotation.x = 0.36;
  root.add(slope);
  addGroundShadow(root);
  enableShadows(root);
  return root;
}

function buildOtherCorrugated(): THREE.Group {
  const root = new THREE.Group();
  const slope = new THREE.Group();
  slope.add(buildTimberSubframe(2.4, 1.98));

  const corrFn = (x: number) => 0.115 * Math.sin((x / 0.42) * Math.PI * 2);
  const sheetGeo = createWaveCourseGeometry(-1.2, 1.2, 96, 0.055, 1.96, corrFn);
  const sheet = new THREE.Mesh(sheetGeo, makeMat(0x8c95a0, 0.86, 0.08, 0.036));
  sheet.position.set(0, 0.145, -0.98);
  slope.add(sheet);

  const boltGeo = new THREE.CylinderGeometry(0.038, 0.044, 0.04, 12);
  const boltMat = makeMat(0x334155, 0.32, 0.78, 0);
  for (const z of [-0.55, 0.55]) {
    for (const x of [-0.94, -0.1, 0.74]) {
      const bolt = new THREE.Mesh(boltGeo, boltMat);
      bolt.position.set(x, 0.145 + corrFn(x) + 0.04, z);
      slope.add(bolt);
    }
  }

  const trim = new THREE.Mesh(
    new THREE.BoxGeometry(0.11, 0.16, 2.0),
    makeMat(0x475569, 0.38, 0.55, 0.01)
  );
  trim.position.set(1.22, 0.15, 0);
  slope.add(trim);

  slope.rotation.x = 0.36;
  root.add(slope);
  addGroundShadow(root);
  enableShadows(root);
  return root;
}

/* ============================================================================
   2. THREE MOSSINESS 3D MODELS (Flat Surface-Hugging Moss & Lichen Maps — No Sparkles!)
   ============================================================================ */

/**
 * Generates a realistic flat-moss + lichen procedural diffuse & bump texture
 * that hugs the 3D tile valleys and horizontal overlap edges organically.
 */
function createFlatMossTextures(level: "clean" | "light" | "heavy", seed: number): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext("2d")!;

  const rand = makeRng(seed);

  // Base terracotta clay tone (clean vibrant -> light weathered -> heavy muted terracotta still clearly visible!)
  const baseHex =
    level === "clean" ? "#df622c" : level === "light" ? "#c75d30" : "#ab5935";
  cctx.fillStyle = baseHex;
  cctx.fillRect(0, 0, size, size);

  bctx.fillStyle = "#808080";
  bctx.fillRect(0, 0, size, size);

  // Subtle clay mineral grain
  for (let i = 0; i < 1600; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 0.7 + rand() * 1.5;
    cctx.fillStyle = rand() > 0.5 ? "rgba(255,230,205,0.08)" : "rgba(65,28,12,0.09)";
    cctx.fillRect(x, y, r, r);
  }

  if (level !== "clean") {
    // Soft feathered organic mossy blotches concentrated along horizontal lap seams & wave valleys
    // Light moss: ~15-20% coverage along seams/troughs; Heavy moss: ~45-55% realistic earthy moss leaving terracotta ridges visible
    const blobCount = level === "light" ? 42 : 98;
    const mossRgb: Array<[number, number, number]> =
      level === "light"
        ? [
            [74, 110, 26],
            [92, 128, 34],
            [58, 90, 22],
          ]
        : [
            [56, 86, 20],
            [74, 108, 28],
            [92, 124, 34],
            [46, 72, 16],
            [114, 134, 58], // muted olive lichen
          ];

    for (let i = 0; i < blobCount; i++) {
      let x = rand() * size;
      let y = rand() * size;
      if (level === "light") {
        // Hug the horizontal tile overlap edges (top/bottom seam) and the concave tile trough
        const alongSeam = rand() < 0.72;
        if (alongSeam) {
          x = rand() * size;
          y = (rand() < 0.55 ? rand() * 0.24 : 0.76 + rand() * 0.22) * size;
        } else {
          x = (0.64 + (rand() - 0.5) * 0.24) * size;
          y = rand() * size;
        }
      } else {
        // Heavy moss: thick along both horizontal overlap seams and deep wave valleys,
        // leaving weathered terracotta crests visibly peeking through (~50% coverage)
        const pattern = rand();
        if (pattern < 0.45) {
          // Dense band along horizontal overlap seams
          x = rand() * size;
          y = (rand() < 0.5 ? rand() * 0.34 : 0.64 + rand() * 0.34) * size;
        } else if (pattern < 0.85) {
          // Creeping along the shaded concave wave valley
          x = (0.62 + (rand() - 0.5) * 0.42) * size;
          y = rand() * size;
        } else {
          // Scattered spreading patches across the flanks
          x = rand() * size;
          y = rand() * size;
        }
      }

      const radius = (level === "light" ? 9 : 13) + rand() * (level === "light" ? 14 : 20);
      const [mr, mg, mb] = mossRgb[Math.floor(rand() * mossRgb.length)];
      const alpha = level === "light" ? 0.56 + rand() * 0.18 : 0.64 + rand() * 0.22;

      const grad = cctx.createRadialGradient(x, y, radius * 0.15, x, y, radius);
      grad.addColorStop(0, `rgba(${mr},${mg},${mb},${alpha.toFixed(2)})`);
      grad.addColorStop(0.6, `rgba(${mr},${mg},${mb},${(alpha * 0.68).toFixed(2)})`);
      grad.addColorStop(1, `rgba(${mr},${mg},${mb},0)`);
      cctx.fillStyle = grad;
      cctx.beginPath();
      cctx.arc(x, y, radius, 0, Math.PI * 2);
      cctx.fill();

      // Subtle flat moss surface roughness in bump map
      const bGrad = bctx.createRadialGradient(x, y, radius * 0.1, x, y, radius);
      bGrad.addColorStop(0, "rgba(210,210,210,0.4)");
      bGrad.addColorStop(1, "rgba(210,210,210,0)");
      bctx.fillStyle = bGrad;
      bctx.beginPath();
      bctx.arc(x, y, radius, 0, Math.PI * 2);
      bctx.fill();
    }

    // Fine speckled moss grain concentrated along seams/valleys
    const specks = level === "light" ? 240 : 620;
    for (let i = 0; i < specks; i++) {
      const x =
        level === "heavy" && rand() < 0.65
          ? (0.62 + (rand() - 0.5) * 0.46) * size
          : rand() * size;
      const y =
        level === "light"
          ? (rand() < 0.65 ? rand() * 0.26 : 0.74 + rand() * 0.26) * size
          : rand() < 0.55
          ? (rand() < 0.5 ? rand() * 0.34 : 0.66 + rand() * 0.34) * size
          : rand() * size;
      cctx.fillStyle = rand() > 0.45 ? "rgba(104,138,40,0.36)" : "rgba(42,66,16,0.44)";
      cctx.fillRect(x, y, 2.0, 2.0);
    }

    // Subtle flat pale-olive lichen flecks on heavy moss (restrained, natural)
    if (level === "heavy") {
      for (let i = 0; i < 10; i++) {
        const x = (0.58 + (rand() - 0.5) * 0.5) * size;
        const y = rand() * size;
        const r = 3.5 + rand() * 4.5;
        const lGrad = cctx.createRadialGradient(x, y, r * 0.2, x, y, r);
        lGrad.addColorStop(0, "rgba(182,196,138,0.58)");
        lGrad.addColorStop(0.7, "rgba(164,178,120,0.32)");
        lGrad.addColorStop(1, "rgba(164,178,120,0)");
        cctx.fillStyle = lGrad;
        cctx.beginPath();
        cctx.arc(x, y, r, 0, Math.PI * 2);
        cctx.fill();
      }
    }
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  return { map, bumpMap };
}

function buildMossSwatch(level: "clean" | "light" | "heavy"): THREE.Group {
  const root = new THREE.Group();
  const slope = new THREE.Group();
  slope.add(buildTimberSubframe(2.38, 1.96));

  const period = 0.78;
  const sWave = (x: number) => 0.125 * Math.sin((x / period) * Math.PI * 2);
  const cols = [-1.17, -0.39, 0.39];
  const colW = 0.768;

  const { map: mapA, bumpMap: bumpA } = createFlatMossTextures(
    level,
    level === "clean" ? 101 : level === "light" ? 202 : 303
  );
  const { map: mapB, bumpMap: bumpB } = createFlatMossTextures(
    level,
    level === "clean" ? 109 : level === "light" ? 219 : 319
  );

  const roughness = level === "clean" ? 0.52 : level === "light" ? 0.78 : 0.94;
  const bumpScale = level === "clean" ? 0.015 : level === "light" ? 0.032 : 0.052;

  const matA = new THREE.MeshStandardMaterial({
    map: mapA,
    bumpMap: bumpA,
    bumpScale,
    roughness,
    metalness: 0.02,
  });
  const matB = new THREE.MeshStandardMaterial({
    map: mapB,
    bumpMap: bumpB,
    bumpScale,
    roughness,
    metalness: 0.02,
  });

  cols.forEach((xStart, cIdx) => {
    const singleGeo = createWaveCourseGeometry(xStart, xStart + colW, 28, 0.086, 1.0, sWave);
    const topTile = new THREE.Mesh(singleGeo, cIdx % 2 === 0 ? matA : matB);
    topTile.position.set(0, 0.22, -0.97);
    topTile.rotation.x = -0.055;
    slope.add(topTile);

    const botTile = new THREE.Mesh(singleGeo, cIdx % 2 === 0 ? matB : matA);
    botTile.position.set(0, 0.125, -0.02);
    botTile.rotation.x = -0.055;
    slope.add(botTile);
  });

  slope.rotation.x = 0.36;
  root.add(slope);
  addGroundShadow(root);
  enableShadows(root);
  return root;
}

/* ============================================================================
   3. FOUR ROOF CONDITION 3D MODELS (ROOF ONLY: Fresh → Weathered → Cracks → Missing/Broken!)
   ============================================================================ */

interface ConditionTileTexOpts {
  baseColor: string;
  fadeBlotches: number;
  cracks: Array<Array<[number, number]>>; // normalized [0..1, 0..1] polylines
  darkStaining: number;
  seed: number;
}

function createConditionTileTexture(opts: ConditionTileTexOpts): {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const colorCanvas = document.createElement("canvas");
  colorCanvas.width = size;
  colorCanvas.height = size;
  const cctx = colorCanvas.getContext("2d")!;

  const bumpCanvas = document.createElement("canvas");
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bctx = bumpCanvas.getContext("2d")!;

  const rand = makeRng(opts.seed);

  cctx.fillStyle = opts.baseColor;
  cctx.fillRect(0, 0, size, size);

  bctx.fillStyle = "#888888";
  bctx.fillRect(0, 0, size, size);

  // Fine mineral grain
  for (let i = 0; i < 1200; i++) {
    const x = rand() * size;
    const y = rand() * size;
    cctx.fillStyle = rand() > 0.5 ? "rgba(255,240,225,0.06)" : "rgba(40,20,10,0.07)";
    cctx.fillRect(x, y, 1.8, 1.8);
  }

  // Color degradation: soft feathered sun-faded chalky washes + weathered darkening (no hard circles!)
  for (let i = 0; i < opts.fadeBlotches; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 24 + rand() * 54;
    const isLight = rand() > 0.45;
    const grad = cctx.createRadialGradient(x, y, r * 0.1, x, y, r);
    if (isLight) {
      grad.addColorStop(0, "rgba(218,198,176,0.26)");
      grad.addColorStop(0.65, "rgba(218,198,176,0.11)");
      grad.addColorStop(1, "rgba(218,198,176,0)");
    } else {
      grad.addColorStop(0, "rgba(88,72,60,0.3)");
      grad.addColorStop(0.65, "rgba(88,72,60,0.12)");
      grad.addColorStop(1, "rgba(88,72,60,0)");
    }
    cctx.fillStyle = grad;
    cctx.beginPath();
    cctx.arc(x, y, r, 0, Math.PI * 2);
    cctx.fill();
  }

  // Dark vertical rainwater weathering streaks
  for (let i = 0; i < opts.darkStaining; i++) {
    const x = rand() * size;
    const w = 6 + rand() * 16;
    const grad = cctx.createLinearGradient(x, 0, x, size);
    grad.addColorStop(0, "rgba(42,34,28,0.28)");
    grad.addColorStop(0.5, "rgba(42,34,28,0.10)");
    grad.addColorStop(1, "rgba(42,34,28,0.30)");
    cctx.fillStyle = grad;
    cctx.fillRect(x, 0, w, size);
  }

  // Sharp, realistic dark jagged cracks with pale fractured clay rim + deep bump trench!
  for (const poly of opts.cracks) {
    // Pale chipped edge highlight along crack
    cctx.strokeStyle = "rgba(236,214,192,0.62)";
    cctx.lineWidth = 6.4;
    cctx.lineCap = "round";
    cctx.lineJoin = "round";
    cctx.beginPath();
    poly.forEach(([nx, ny], idx) => {
      if (idx === 0) cctx.moveTo(nx * size + 1.8, ny * size + 1.8);
      else cctx.lineTo(nx * size + 1.8, ny * size + 1.8);
    });
    cctx.stroke();

    // Deep dark crack interior (clearly readable at card scale)
    cctx.strokeStyle = "#16110f";
    cctx.lineWidth = 4.2;
    cctx.beginPath();
    poly.forEach(([nx, ny], idx) => {
      if (idx === 0) cctx.moveTo(nx * size, ny * size);
      else cctx.lineTo(nx * size, ny * size);
    });
    cctx.stroke();

    // Deep recessed groove in bump map
    bctx.strokeStyle = "#0a0a0a";
    bctx.lineWidth = 5.5;
    bctx.beginPath();
    poly.forEach(([nx, ny], idx) => {
      if (idx === 0) bctx.moveTo(nx * size, ny * size);
      else bctx.lineTo(nx * size, ny * size);
    });
    bctx.stroke();
  }

  const map = new THREE.CanvasTexture(colorCanvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const bumpMap = new THREE.CanvasTexture(bumpCanvas);
  return { map, bumpMap };
}

/**
 * All 4 Roof Condition models are ROOF ONLY — identical overlapping 3D tile roof swatch
 * progressing cleanly through real-world physical deterioration:
 * - Excellent: vibrant uniform new terracotta tiles, crisp intact edges
 * - Good: mature slightly weathered terracotta, subtle natural variation, 100% intact
 * - Mediocre: faded blotchy color degradation + dark hairline cracks across tiles + chipped corner
 * - Poor: heavily degraded dull grey-brown tiles + prominent cracks + MISSING tiles exposing battens & dark membrane!
 */
function buildRoofConditionSwatch(
  tier: "Excellent" | "Good" | "Mediocre" | "Poor"
): THREE.Group {
  const root = new THREE.Group();
  const slope = new THREE.Group();
  slope.add(buildTimberSubframe(2.38, 1.98, tier === "Poor"));

  const period = 0.78;
  const sWave = (x: number) => 0.12 * Math.sin((x / period) * Math.PI * 2);

  // 3 columns × 2 courses = 6 individual 3D roof tiles!
  const cols = [-1.17, -0.39, 0.39];
  const colW = 0.768;

  const tileConfigs: Record<
    "Excellent" | "Good" | "Mediocre" | "Poor",
    Array<{
      col: number;
      row: 0 | 1; // 0 = top course, 1 = bottom course
      color: string;
      fade: number;
      stain: number;
      cracks: Array<Array<[number, number]>>;
      missing?: boolean;
      chippedCorner?: boolean;
      brokenHalf?: boolean;
    }>
  > = {
    Excellent: [
      { col: 0, row: 0, color: "#e35d27", fade: 0, stain: 0, cracks: [] },
      { col: 1, row: 0, color: "#e6612b", fade: 0, stain: 0, cracks: [] },
      { col: 2, row: 0, color: "#e05a24", fade: 0, stain: 0, cracks: [] },
      { col: 0, row: 1, color: "#e6612b", fade: 0, stain: 0, cracks: [] },
      { col: 1, row: 1, color: "#e35d27", fade: 0, stain: 0, cracks: [] },
      { col: 2, row: 1, color: "#e8632d", fade: 0, stain: 0, cracks: [] },
    ],
    Good: [
      { col: 0, row: 0, color: "#c95b31", fade: 4, stain: 2, cracks: [] },
      { col: 1, row: 0, color: "#be542c", fade: 5, stain: 3, cracks: [] },
      { col: 2, row: 0, color: "#cc5f35", fade: 4, stain: 2, cracks: [] },
      { col: 0, row: 1, color: "#bf562e", fade: 5, stain: 3, cracks: [] },
      { col: 1, row: 1, color: "#c85b31", fade: 4, stain: 2, cracks: [] },
      { col: 2, row: 1, color: "#b8512b", fade: 5, stain: 3, cracks: [] },
    ],
    Mediocre: [
      {
        col: 0,
        row: 0,
        color: "#a86b49",
        fade: 18,
        stain: 7,
        cracks: [[[0.22, 0.08], [0.34, 0.38], [0.28, 0.68], [0.42, 0.96]]],
      },
      { col: 1, row: 0, color: "#986448", fade: 22, stain: 8, cracks: [] },
      {
        col: 2,
        row: 0,
        color: "#b07452",
        fade: 16,
        stain: 6,
        cracks: [[[0.72, 0.14], [0.58, 0.45], [0.66, 0.72]]],
      },
      { col: 0, row: 1, color: "#9d684c", fade: 20, stain: 8, cracks: [] },
      {
        col: 1,
        row: 1,
        color: "#a46a49",
        fade: 24,
        stain: 9,
        cracks: [
          [[0.18, 0.12], [0.46, 0.44], [0.4, 0.74], [0.58, 0.96]],
          [[0.46, 0.44], [0.76, 0.56]],
        ],
      },
      {
        col: 2,
        row: 1,
        color: "#905f45",
        fade: 22,
        stain: 8,
        cracks: [[[0.62, 0.48], [0.85, 0.88]]],
        chippedCorner: true,
      },
    ],
    Poor: [
      {
        col: 0,
        row: 0,
        color: "#91664c",
        fade: 28,
        stain: 11,
        cracks: [
          [[0.22, 0.08], [0.46, 0.44], [0.36, 0.88]],
        ],
      },
      // 1 cleanly missing tile exposing the timber batten + dark roof underlayment
      { col: 1, row: 0, color: "#845d46", fade: 26, stain: 10, cracks: [], missing: true },
      {
        col: 2,
        row: 0,
        color: "#886048",
        fade: 30,
        stain: 12,
        cracks: [],
      },
      {
        col: 0,
        row: 1,
        color: "#865e47",
        fade: 28,
        stain: 11,
        cracks: [
          [[0.28, 0.12], [0.56, 0.5], [0.48, 0.94]],
          [[0.56, 0.5], [0.82, 0.66]],
        ],
      },
      {
        col: 1,
        row: 1,
        color: "#94684e",
        fade: 30,
        stain: 12,
        cracks: [],
      },
      {
        col: 2,
        row: 1,
        color: "#845c45",
        fade: 28,
        stain: 11,
        cracks: [[[0.34, 0.2], [0.6, 0.56], [0.84, 0.86]]],
        chippedCorner: true,
      },
    ],
  };

  const roughness =
    tier === "Excellent"
      ? 0.48
      : tier === "Good"
      ? 0.66
      : tier === "Mediocre"
      ? 0.84
      : 0.92;

  const list = tileConfigs[tier];
  list.forEach((cfg, idx) => {
    const xStart = cols[cfg.col];
    const zPos = cfg.row === 0 ? -0.98 : -0.02;
    const yPos = cfg.row === 0 ? 0.225 : 0.13;

    if (cfg.missing) {
      return;
    }

    const tileLen = cfg.brokenHalf ? 0.72 : 1.01;
    const tileWidth = cfg.chippedCorner ? colW * 0.93 : colW;

    const { map, bumpMap } = createConditionTileTexture({
      baseColor: cfg.color,
      fadeBlotches: cfg.fade,
      cracks: cfg.cracks,
      darkStaining: cfg.stain,
      seed: 500 + idx * 31 + (tier === "Poor" ? 100 : 0),
    });

    const geo = createWaveCourseGeometry(
      xStart,
      xStart + tileWidth,
      28,
      0.086,
      tileLen,
      sWave
    );
    const mat = new THREE.MeshStandardMaterial({
      map,
      bumpMap,
      bumpScale: tier === "Excellent" ? 0.014 : tier === "Good" ? 0.022 : 0.045,
      roughness,
      metalness: 0.03,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(0, yPos, zPos);
    mesh.rotation.x = -0.055;
    slope.add(mesh);
  });

  slope.rotation.x = 0.36;
  root.add(slope);
  addGroundShadow(root);
  enableShadows(root);
  return root;
}

/* ============================================================================
   PUBLIC FACTORY: Build any of the 12 3D Roof Swatch Models
   ============================================================================ */

export function buildRoof3DModel(cardId: CardId, option: string): THREE.Group {
  if (cardId === "tile_type") {
    switch (option) {
      case "Beaver tail":
        return buildBeaverTail();
      case "Flat tile":
        return buildFlatTile();
      case "Pantile":
        return buildPantile();
      case "Frankfurt pan tile":
        return buildFrankfurtPan();
      default:
        return buildOtherCorrugated();
    }
  }

  if (cardId === "mossiness") {
    switch (option) {
      case "Clean":
        return buildMossSwatch("clean");
      case "Light moss":
        return buildMossSwatch("light");
      default:
        return buildMossSwatch("heavy");
    }
  }

  if (
    option === "Excellent" ||
    option === "Good" ||
    option === "Mediocre" ||
    option === "Poor"
  ) {
    return buildRoofConditionSwatch(option);
  }
  return buildRoofConditionSwatch("Poor");
}
