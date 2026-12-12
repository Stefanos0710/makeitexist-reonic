import { V } from './vec'
// Turns a house description (house.json) into triangles with a colour and a material each.
// Units are metres. +x is right and +z is towards the street, seen from the front.

const LEVEL = 2.9;       // floor to floor
const WALL = 2.75;       // room wall height
const CUT = 1.35;        // wall height in the cut-away floor view
const THICK = 0.09;

// Material numbers understood by the shader in render.js.
const M = { paint: 0, plank: 1, carpet: 2, brick: 3, siding: 4, shingle: 5, concrete: 6, grass: 7,
  water: 8, wood: 9, fabric: 10, metal: 11, glass: 12, leaf: 13, tile: 14, lamp: 15, gloss: 16,
  photo: 17, stripes: 18, rug: 19 };

const rgb = hex => {
  const n = parseInt(String(hex || '#cccccc').replace('#', ''), 16) || 0;
  return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255];
};
const shade = (c, k) => c.map(v => Math.min(1, v * k));

// The description only gives colours, so the surface type is read from them.
const isRed = c => c[0] > c[1] * 1.35 && c[0] > c[2] * 1.35;
const isWood = c => c[0] > c[2] * 1.45 && c[1] > c[2] * 1.05 && c[0] < 0.82;
const isBrown = c => isWood(c) || (c[0] < 0.35 && c[0] > c[2] * 1.15);
const floorMaterial = (c, name) => isBrown(c) ? M.plank
  : /bath|toilet|shower/i.test(name) ? M.tile
  : Math.abs(c[0] - c[2]) < 0.04 && c[0] < 0.75 ? M.concrete : M.carpet;
const groundMaterial = c => c[1] > c[0] * 1.15 && c[1] > c[2] * 1.15 ? M.grass
  : c[2] > c[0] * 1.3 ? M.water : M.concrete;

let seed = 7;
const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

class Mesh {
  constructor() { this.data = []; this.decals = []; }
  vertex(p, n, c, m) { this.data.push(p[0], p[1], p[2], n[0], n[1], n[2], c[0], c[1], c[2], m); }
  tri(a, b, c, col, mat = M.paint, normals) {
    const u = V.sub(b, a), v = V.sub(c, a);
    const n = V.norm(V.cross(u, v));
    [a, b, c].forEach((p, i) => this.vertex(p, normals ? normals[i] : n, col, mat));
  }
  quad(a, b, c, d, col, mat, normals) {
    this.tri(a, b, c, col, mat, normals && [normals[0], normals[1], normals[2]]);
    this.tri(a, c, d, col, mat, normals && [normals[0], normals[2], normals[3]]);
  }
  // Axis-aligned box from min to max corner. `faces` overrides single faces with [colour, material].
  box(x0, y0, z0, x1, y1, z1, col, mat = M.paint, faces = {}) {
    if (x1 <= x0 || y1 <= y0 || z1 <= z0) return;
    const p = (x, y, z) => [x ? x1 : x0, y ? y1 : y0, z ? z1 : z0];
    const face = (name, a, b, c, d) => this.quad(a, b, c, d, ...(faces[name] || [col, mat]));
    face('front', p(0, 0, 1), p(1, 0, 1), p(1, 1, 1), p(0, 1, 1));
    face('back', p(1, 0, 0), p(0, 0, 0), p(0, 1, 0), p(1, 1, 0));
    face('left', p(0, 0, 0), p(0, 0, 1), p(0, 1, 1), p(0, 1, 0));
    face('right', p(1, 0, 1), p(1, 0, 0), p(1, 1, 0), p(1, 1, 1));
    face('top', p(0, 1, 1), p(1, 1, 1), p(1, 1, 0), p(0, 1, 0));
    face('bottom', p(0, 0, 0), p(1, 0, 0), p(1, 0, 1), p(0, 0, 1));
  }
  // Box with rounded edges, for anything upholstered.
  soft(x0, y0, z0, x1, y1, z1, col, mat = M.fabric, radius = 0.07) {
    const lo = [x0, y0, z0], hi = [x1, y1, z1];
    const r = Math.min(radius, (x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2);
    const steps = a => [lo[a], lo[a] + r * 0.35, lo[a] + r, hi[a] - r, hi[a] - r * 0.35, hi[a]];
    const point = q => {
      const core = q.map((v, a) => Math.max(lo[a] + r, Math.min(hi[a] - r, v)));
      const n = V.norm(V.sub(q, core));
      return [V.add(core, V.mul(n, r)), n];
    };
    for (let axis = 0; axis < 3; axis++) {
      const i = (axis + 1) % 3, j = (axis + 2) % 3, u = steps(i), v = steps(j);
      for (const end of [lo[axis], hi[axis]]) {
        for (let a = 0; a < 5; a++) {
          for (let b = 0; b < 5; b++) {
            const corners = [[a, b], [a + 1, b], [a + 1, b + 1], [a, b + 1]].map(([s, t]) => {
              const q = [0, 0, 0];
              q[axis] = end; q[i] = u[s]; q[j] = v[t];
              return point(q);
            });
            this.quad(...corners.map(c => c[0]), col, mat, corners.map(c => c[1]));
          }
        }
      }
    }
  }
  // Upright cylinder or cone, smooth shaded.
  round(x, y0, z, r0, r1, h, col, mat = M.paint, sides = 16) {
    const slope = (r0 - r1) / h;
    for (let i = 0; i < sides; i++) {
      const a = i / sides * Math.PI * 2, b = (i + 1) / sides * Math.PI * 2;
      const p = (t, r, y) => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
      const n = t => V.norm([Math.cos(t), slope, Math.sin(t)]);
      this.quad(p(a, r0, y0), p(b, r0, y0), p(b, r1, y0 + h), p(a, r1, y0 + h), col, mat, [n(a), n(b), n(b), n(a)]);
      this.tri([x, y0 + h, z], p(a, r1, y0 + h), p(b, r1, y0 + h), col, mat);
    }
  }
  ball(c, rx, ry, col, mat, sides = 8) {
    const at = (i, j) => {
      const t = i / sides * Math.PI * 2, f = j / (sides - 2) * Math.PI;
      const n = [Math.sin(f) * Math.cos(t), Math.cos(f), Math.sin(f) * Math.sin(t)];
      return [[c[0] + n[0] * rx, c[1] + n[1] * ry, c[2] + n[2] * rx], n];
    };
    for (let i = 0; i < sides; i++) {
      for (let j = 0; j < sides - 2; j++) {
        const k = [at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1)];
        this.quad(...k.map(v => v[0]), col, mat, k.map(v => v[1]));
      }
    }
  }
  // A crown of many small leaves.
  foliage(centre, radius, height, col, count, leaf) {
    for (let i = 0; i < count; i++) {
      const n = V.norm([rand() - 0.5, rand() - 0.5, rand() - 0.5]);
      const k = 0.55 + 0.45 * Math.sqrt(rand());
      const p = [centre[0] + n[0] * radius * k, centre[1] + n[1] * height * k, centre[2] + n[2] * radius * k];
      const a = V.norm(V.cross(n, [rand() - 0.5, 1, rand() - 0.5])), b = V.cross(n, a);
      const c = shade(col, 0.7 + rand() * 0.65);
      const out = V.norm(V.add(n, [0, 0.6, 0]));
      this.quad(V.add(p, V.mul(a, leaf)), V.add(p, V.mul(b, leaf * 0.55)), V.add(p, V.mul(a, -leaf)),
        V.add(p, V.mul(b, -leaf * 0.55)), c, M.leaf, [out, out, out, out]);
    }
  }
}

// Furniture is drawn in local space (front = +z, width along x), then turned to `facing`.
function item(mesh, it, base) {
  const col = rgb(it.color), alt = rgb(it.accent || it.color);
  const w = it.w, d = it.d, h = it.h, y = base + (it.y || 0);
  const turn = { front: [1, 0], right: [0, 1], back: [-1, 0], left: [0, -1] }[it.facing] || [1, 0];
  const spin = (px, pz) => [it.x + px * turn[0] + pz * turn[1], it.z - px * turn[1] + pz * turn[0]];
  const place = (fn, x0, y0, z0, x1, y1, z1, ...rest) => {
    const a = spin(x0, z0), b = spin(x1, z1);
    mesh[fn](Math.min(a[0], b[0]), y + y0, Math.min(a[1], b[1]), Math.max(a[0], b[0]), y + y1, Math.max(a[1], b[1]), ...rest);
  };
  const solid = isBrown(col) ? M.wood : M.paint;
  const box = (x0, y0, z0, x1, y1, z1, c = col, m = solid) => place('box', x0, y0, z0, x1, y1, z1, c, m);
  const soft = (x0, y0, z0, x1, y1, z1, c = col, m = M.fabric, r) => place('soft', x0, y0, z0, x1, y1, z1, c, m, r);
  const x = w / 2, z = d / 2;
  const legs = (top, c) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const p = spin(sx * (x - 0.05), sz * (z - 0.05));
      mesh.round(p[0], y, p[1], 0.022, 0.034, top, c, M.wood, 8);
    }
  };
  const dark = rgb('#3a2a20'), white = rgb('#f4f2ee');
  switch (it.kind) {
    case 'sofa': {
      legs(0.1, dark);
      soft(-x, 0.09, -z, x, h * 0.42, z);
      const seats = Math.max(2, Math.round((w - 0.4) / 0.75)), each = (w - 0.36) / seats;
      for (let i = 0; i < seats; i++) {
        const a = -x + 0.18 + i * each;
        soft(a + 0.008, h * 0.42, -z + 0.2, a + each - 0.008, h * 0.57, z - 0.01);
        soft(a + 0.02, h * 0.55, -z + 0.16, a + each - 0.02, h * 0.98, -z + 0.38, col, M.fabric, 0.1);
      }
      soft(-x, h * 0.3, -z, x, h * 0.85, -z + 0.2);
      for (const s of [-1, 1]) soft(Math.min(s * x, s * (x - 0.19)), h * 0.2, -z, Math.max(s * x, s * (x - 0.19)), h * 0.72, z, col, M.fabric, 0.09);
      for (const s of [-1, 1]) soft(s * (x - 0.42) - 0.2, h * 0.57, -z + 0.34, s * (x - 0.42) + 0.2, h * 0.93, -z + 0.46, alt, M.fabric, 0.06);
      break;
    }
    case 'bed': {
      legs(0.12, dark);
      box(-x, 0.1, -z, x, h * 0.48, z, alt);
      soft(-x + 0.02, h * 0.45, -z + 0.04, x - 0.02, h * 0.82, z - 0.04, white, M.fabric, 0.1);
      soft(-x - 0.02, h * 0.52, -z + 0.62, x + 0.02, h * 0.9, z, col, M.fabric, 0.11);
      for (let i = 0; i < 4; i++) {
        for (let j = 0; j < 2; j++) {
          const a = -x + i * w / 4, b = h * 0.45 + j * h * 0.55;
          box(a + 0.01, b, -z - 0.1, a + w / 4 - 0.01, b + h * 0.53, -z, alt, M.wood);
        }
      }
      box(-x, 0.1, z, x, h * 0.75, z + 0.06, alt);
      for (const s of [-1, 1]) {
        soft(s * x * 0.5 - 0.32, h * 0.8, -z + 0.04, s * x * 0.5 + 0.32, h * 1.22, -z + 0.3, white, M.fabric, 0.11);
        soft(s * x * 0.42 - 0.22, h * 0.8, -z + 0.26, s * x * 0.42 + 0.22, h * 1.08, -z + 0.46, shade(col, 0.85), M.fabric, 0.08);
      }
      break;
    }
    case 'table':
      soft(-x, h - 0.05, -z, x, h, z, col, solid, 0.02);
      box(-x + 0.07, h - 0.12, -z + 0.07, x - 0.07, h - 0.05, z - 0.07, shade(col, 0.85));
      legs(h - 0.06, alt);
      break;
    case 'chair':
      soft(-x, 0.4, -z, x, 0.52, z, col, M.fabric, 0.05);
      legs(0.42, alt);
      for (const s of [-1, 1]) box(s * (x - 0.05) - 0.025, 0.5, -z, s * (x - 0.05) + 0.025, h, -z + 0.05, alt, M.wood);
      soft(-x + 0.02, h * 0.68, -z, x - 0.02, h, -z + 0.07, col, M.fabric, 0.03);
      break;
    case 'plant':
      if (h > 2.2) {   // a tree
        mesh.round(it.x, y, it.z, 0.16, 0.09, h * 0.45, alt, M.wood, 10);
        mesh.foliage([it.x, y + h * 0.66, it.z], w * 0.5, h * 0.34, col, Math.round(900 + w * 500), 0.14);
      } else {
        mesh.round(it.x, y, it.z, w * 0.18, w * 0.27, h * 0.24, alt, M.paint);
        mesh.round(it.x, y + h * 0.22, it.z, 0.025, 0.012, h * 0.45, dark, M.wood, 6);
        mesh.foliage([it.x, y + h * 0.68, it.z], w * 0.5, h * 0.32, col, 220, Math.max(0.045, w * 0.11));
      }
      break;
    case 'bush':
      mesh.foliage([it.x, y + h * 0.45, it.z], w * 0.5, h * 0.55, col, 260, 0.075);
      break;
    case 'stairs': {
      const n = 15, going = d / n, rise = h / n, white_ = rgb('#efede8'), tread = rgb('#cbbfae');
      for (let i = 0; i < n; i++) {
        const front = z - i * going, top = (i + 1) * rise;
        box(-x + 0.05, 0, front - going, x - 0.05, top - 0.03, front, white_, M.paint);
        soft(-x + 0.06, top - 0.04, front - going, x - 0.06, top, front + 0.02, tread, M.carpet, 0.012);
        for (const s of [-1, 1]) {
          const p = spin(s * (x - 0.05), front - going / 2);
          mesh.round(p[0], y + top, p[1], 0.018, 0.018, 0.9, col, M.wood, 6);
          box(s * (x - 0.05) - 0.035, top + 0.88, front - going - 0.01, s * (x - 0.05) + 0.035, top + 0.94, front, col, M.wood);
        }
      }
      for (const s of [-1, 1]) box(s * (x - 0.05) - 0.05, 0, z - 0.05, s * (x - 0.05) + 0.05, 1.15, z + 0.05, col, M.wood);
      break;
    }
    case 'fan': {
      mesh.round(it.x, y + h, it.z, 0.02, 0.02, 0.2, alt, M.metal, 8);
      mesh.round(it.x, y + h - 0.08, it.z, 0.11, 0.09, 0.1, alt, M.metal);
      for (let i = 0; i < 5; i++) {
        const a = i / 5 * Math.PI * 2 + 0.3, dir = [Math.cos(a), 0, Math.sin(a)], side = [-dir[2], 0, dir[0]];
        const at = (r, s) => [it.x + dir[0] * r + side[0] * s, y + h - 0.03 + s * 0.18, it.z + dir[2] * r + side[2] * s];
        mesh.quad(at(0.13, -0.05), at(x, -0.085), at(x, 0.085), at(0.13, 0.05), col, M.wood);
      }
      for (let i = 0; i < 4; i++) {
        const a = i / 4 * Math.PI * 2;
        mesh.ball([it.x + Math.cos(a) * 0.12, y + h - 0.17, it.z + Math.sin(a) * 0.12], 0.065, 0.075, rgb('#fff2d0'), M.lamp);
      }
      break;
    }
    case 'fireplace': {
      const stone = rgb('#c3b4a0'), black = rgb('#1b1a19');
      box(-x, 0, -z, x, h - 0.07, z - 0.04, col, M.paint);
      box(-x * 0.68, 0, z - 0.05, x * 0.68, h * 0.74, z, stone, M.tile);
      box(-x * 0.5, 0.06, z - 0.02, x * 0.5, h * 0.6, z + 0.015, black, M.metal);
      box(-x * 0.43, 0.14, z + 0.01, x * 0.43, h * 0.52, z + 0.022, rgb('#24201e'), M.gloss);
      for (let i = 0; i < 4; i++) {
        const p = spin(-0.21 + i * 0.14, z + 0.04);
        mesh.ball([p[0], y + 0.2 + (i % 2) * 0.05, p[1]], 0.09, 0.045, rgb('#8a7a68'), M.wood, 6);
      }
      for (const s of [-1, 1]) {
        box(s * (x - 0.12) - 0.09, 0, z - 0.05, s * (x - 0.12) + 0.09, h - 0.2, z + 0.02, col, M.paint);
        for (const k of [-0.045, 0, 0.045]) box(s * (x - 0.12) + k - 0.008, 0.12, z + 0.02, s * (x - 0.12) + k + 0.008, h - 0.3, z + 0.03, col, M.paint);
      }
      box(-x - 0.02, h - 0.2, z - 0.05, x + 0.02, h - 0.07, z + 0.05, col, M.paint);
      soft(-x - 0.12, h - 0.07, -z, x + 0.12, h, z + 0.14, alt, M.paint, 0.015);
      box(-x * 0.8, 0, z, x * 0.8, 0.012, z + 0.4, stone, M.tile);
      break;
    }
    case 'cabinet': {
      box(-x, 0.09, -z, x, h - 0.04, z - 0.02);
      box(-x, 0, -z, x, 0.09, z - 0.08, shade(col, 0.45));
      soft(-x - 0.02, h - 0.04, -z, x + 0.02, h, z + 0.025, alt, isBrown(alt) ? M.wood : M.paint, 0.012);
      const doors = Math.max(1, Math.round(w / 0.5)), each = w / doors;
      for (let i = 0; i < doors; i++) {
        const a = -x + i * each;
        const split = h > 0.7 ? h - 0.24 : h - 0.06;
        box(a + 0.015, 0.12, z - 0.02, a + each - 0.015, split - 0.02, z);
        if (h > 0.7) box(a + 0.015, split, z - 0.02, a + each - 0.015, h - 0.06, z);
        box(a + each - 0.09, split - 0.2, z, a + each - 0.07, split - 0.07, z + 0.022, rgb('#c8cbcd'), M.metal);
      }
      break;
    }
    case 'tv':
      soft(-x, 0, -z, x, h, z, rgb('#17181b'), M.paint, 0.012);
      box(-x + 0.025, 0.035, z - 0.002, x - 0.025, h - 0.025, z + 0.004, rgb('#0a0c10'), M.gloss);
      break;
    case 'curtain': {
      const rod = rgb('#4b4038'), folds = Math.max(10, Math.round(w * 9));
      box(-x - 0.1, h, -0.015, x + 0.1, h + 0.03, 0.015, rod, M.metal);
      for (const s of [-1, 1]) {
        let last = null;
        for (let i = 0; i <= folds; i++) {
          const t = i / folds, wave = Math.sin(t * folds * 1.35) * 0.035;
          const top = s * (x - t * w * 0.34), waist = s * (x - t * w * 0.17);
          const points = [[top, h], [waist, h * 0.42], [s * (x - t * w * 0.2), 0.03]].map(([px, py]) => {
            const p = spin(px, wave);
            return [p[0], y + py, p[1]];
          });
          if (last) {
            for (let k = 0; k < 2; k++) mesh.quad(last[k], points[k], points[k + 1], last[k + 1], col, M.fabric);
          }
          last = points;
        }
      }
      break;
    }
    case 'lamp':
      mesh.round(it.x, y, it.z, w * 0.22, w * 0.16, 0.04, alt, M.metal);
      mesh.round(it.x, y + 0.04, it.z, 0.016, 0.016, h - w * 0.55, alt, M.metal, 8);
      mesh.round(it.x, y + h - w * 0.62, it.z, w * 0.5, w * 0.3, w * 0.62, col, M.lamp);
      break;
    case 'rug':
      box(-x, 0, -z, x, Math.max(h, 0.012), z, col, it.accent && it.accent !== it.color ? M.stripes : M.rug);
      break;
    case 'cylinder':
      mesh.round(it.x, y, it.z, w / 2, w / 2, h, col, solid);
      break;
    case 'box':
      box(-x, 0, -z, x, h, z, col, h < 0.02 ? M.rug : solid);
      break;
    default:
      box(-x, 0, -z, x, h, z);
  }
}

// One wall of a room, split around its doors and windows.
function wall(mesh, house, room, side, base, height) {
  const alongX = side === 'front' || side === 'back';
  const length = alongX ? room.w : room.d;
  const start = alongX ? room.x : room.z;
  const edge = { front: room.z + room.d, back: room.z, left: room.x, right: room.x + room.w }[side];
  const out = side === 'front' || side === 'right' ? 1 : -1;
  const paint = rgb(room.wall), siding = rgb(room.siding), white = rgb('#f1f0eb');
  const cladding = isRed(siding) ? M.brick : M.siding;

  // Is the space just beyond this point of the wall another room, or outdoors?
  const outdoors = t => {
    const px = alongX ? start + t : edge + out * 0.2;
    const pz = alongX ? edge + out * 0.2 : start + t;
    return !house.rooms.some(r => r !== room && r.level === room.level &&
      px > r.x && px < r.x + r.w && pz > r.z && pz < r.z + r.d);
  };

  // A block spanning a..b along the wall, `depth` thick, inset `offset` from the room's edge.
  const slab = (a, b, y0, y1, depth, col, mat = M.paint, offset = 0, faces) => {
    y1 = Math.min(y1, height);
    const near = edge - out * (depth + offset), far = edge - out * offset;
    const lo = Math.min(near, far), hi = Math.max(near, far);
    if (alongX) mesh.box(start + a, base + y0, lo, start + b, base + y1, hi, col, mat, faces);
    else mesh.box(lo, base + y0, start + a, hi, base + y1, start + b, col, mat, faces);
  };
  const solid = (a, b, y0, y1) => {
    if (b - a < 0.01 || y0 >= height) return;
    const exterior = outdoors((a + b) / 2);
    slab(a, b, y0, y1, THICK, paint, M.paint, 0, exterior ? { [side]: [siding, cladding] } : undefined);
    if (y0 === 0) slab(a, b, 0, 0.09, 0.015, white, M.paint, THICK);
  };

  const openings = room.openings.filter(o => o.side === side)
    .map(o => ({ ...o, a: Math.max(0, o.at - o.width / 2), b: Math.min(length, o.at + o.width / 2) }))
    .sort((p, q) => p.a - q.a);
  let done = 0;
  for (const o of openings) {
    const a = Math.max(o.a, done), b = o.b;
    if (b <= a) continue;
    solid(done, a, 0, WALL);
    done = b;
    const [bottom, top] = { window: [0.85, 2.2], door: [0, 2.15], slider: [0, 2.15], garage: [0, 2.3], open: [0, 2.45] }[o.type];
    solid(a, b, 0, bottom);
    solid(a, b, top, WALL);
    if (o.type === 'open' || bottom >= height) continue;
    const exterior = outdoors((a + b) / 2);
    // Trim on both faces of the wall.
    for (const offset of exterior ? [-0.035, THICK] : [THICK]) {
      for (const k of [a - 0.07, b]) slab(k, k + 0.07, bottom, top + 0.09, 0.035, white, M.paint, offset);
      slab(a - 0.07, b + 0.07, top, top + 0.09, 0.035, white, M.paint, offset);
      if (bottom > 0) slab(a - 0.09, b + 0.09, bottom - 0.08, bottom, 0.055, white, M.paint, offset);
    }
    if (o.type === 'window' || o.type === 'slider') {
      slab(a, b, bottom, top, 0.02, rgb('#8fb0c4'), M.glass, 0.035);
      const bars = (k0, k1, y0, y1) => slab(k0, k1, y0, y1, 0.045, white, M.paint, 0.022);
      for (const k of [a, (a + b) / 2 - 0.035, b - 0.05]) bars(k, k + 0.05, bottom, top);
      for (const k of [bottom, top - 0.05]) bars(a, b, k, k + 0.05);
      if (o.type === 'window') {
        bars(a, b, (bottom + top) / 2 - 0.028, (bottom + top) / 2 + 0.028);
        for (const k of [0.25, 0.75]) slab(a + (b - a) * k - 0.008, a + (b - a) * k + 0.008, bottom, top, 0.03, white, M.paint, 0.028);
        for (const k of [0.25, 0.75]) slab(a, b, bottom + (top - bottom) * k - 0.008, bottom + (top - bottom) * k + 0.008, 0.03, white, M.paint, 0.028);
      }
    } else {
      const col = rgb(o.color || '#f0eee9');
      slab(a, b, bottom, top, 0.045, col, M.paint, 0.025);
      const panel = shade(col, 0.88);
      if (o.type === 'garage') {
        const w = (b - a) / 6;
        for (let j = 0; j < 4; j++) {
          for (let i = 0; i < 6; i++) {
            slab(a + i * w + 0.08, a + (i + 1) * w - 0.08, j * 0.56 + 0.14, j * 0.56 + 0.46, 0.07, panel, M.paint, 0.013);
          }
        }
      } else {
        for (const [y0, y1] of [[0.2, 0.9], [1.1, 1.95]]) {
          for (const [k0, k1] of [[0.12, 0.45], [0.55, 0.88]]) {
            slab(a + (b - a) * k0, a + (b - a) * k1, y0, y1, 0.065, panel, M.paint, 0.015);
          }
        }
        slab(b - 0.14, b - 0.08, 0.96, 1.02, 0.12, rgb('#c9a44c'), M.metal, -0.01);
      }
    }
  }
  solid(done, length, 0, WALL);
}

function roof(mesh, r) {
  const col = rgb(r.color), gable = rgb(r.gable), trim = rgb('#eeede8');
  const over = 0.28, y = r.base, top = r.base + r.rise, thick = 0.1;
  const x0 = r.x - over, x1 = r.x + r.w + over, z0 = r.z - over, z1 = r.z + r.d + over;
  const cladding = isRed(gable) ? M.brick : M.siding;
  const down = p => [p[0], p[1] - thick, p[2]];
  // A roof plane: shingles on top, painted underside and a fascia board on every edge.
  const plane = (a, b, c, d) => {
    mesh.quad(a, b, c, d, col, M.shingle);
    mesh.quad(down(d), down(c), down(b), down(a), trim, M.paint);
    for (const [p, q] of [[a, b], [b, c], [c, d], [d, a]]) {
      if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) > 0.01) mesh.quad(p, q, down(q), down(p), trim, M.paint);
    }
  };
  if (r.ridge === 'shed') {   // one slope, falling towards the front
    plane([x0, y, z1], [x1, y, z1], [x1, top, r.z], [x0, top, r.z]);
  } else if (r.ridge === 'x') {
    const m = (z0 + z1) / 2;
    plane([x0, y, z1], [x1, y, z1], [x1, top, m], [x0, top, m]);
    plane([x1, y, z0], [x0, y, z0], [x0, top, m], [x1, top, m]);
    for (const x of [r.x, r.x + r.w]) mesh.tri([x, y - 0.08, r.z], [x, y - 0.08, r.z + r.d], [x, top - 0.14, m], gable, cladding);
  } else {
    const m = (x0 + x1) / 2;
    plane([x0, y, z0], [x0, y, z1], [m, top, z1], [m, top, z0]);
    plane([x1, y, z1], [x1, y, z0], [m, top, z0], [m, top, z1]);
    for (const z of [r.z, r.z + r.d]) mesh.tri([r.x, y - 0.08, z], [r.x + r.w, y - 0.08, z], [m, top - 0.14, z], gable, cladding);
  }
}

// view: 'outside' (whole house), 'floor' (one level cut open) or 'walk' (one level, full height).
export function buildHouse(house, view, level) {
  const mesh = new Mesh();
  seed = 7;
  for (const g of house.ground) {
    mesh.box(g.x, -0.3 + g.y, g.z, g.x + g.w, -0.12 + g.y, g.z + g.d, rgb(g.color), groundMaterial(rgb(g.color)));
  }
  // Land out to the horizon, in the colour of the biggest lawn.
  const lawn = house.ground.map(g => rgb(g.color)).find(c => groundMaterial(c) === M.grass);
  if (lawn) mesh.box(-250, -0.6, -250, 250, -0.36, 250, shade(lawn, 0.92), M.grass);

  const shown = l => view === 'outside' || l === level;
  const lift = l => view === 'outside' ? l * LEVEL : 0;
  for (const room of house.rooms.filter(r => shown(r.level))) {
    const base = lift(room.level);
    const floor = rgb(room.floor);
    mesh.box(room.x, base - 0.14, room.z, room.x + room.w, base, room.z + room.d, floor, floorMaterial(floor, room.name));
    const height = view === 'floor' ? CUT : view === 'outside' ? LEVEL : WALL;
    for (const side of ['front', 'back', 'left', 'right']) wall(mesh, house, room, side, base, height);
    if (view === 'walk') {
      mesh.box(room.x, WALL, room.z, room.x + room.w, WALL + 0.05, room.z + room.d, rgb('#f4f3f0'));
      const cx = room.x + room.w / 2, cz = room.z + room.d / 2;
      mesh.round(cx + 0.7, WALL - 0.025, cz + 0.5, 0.08, 0.08, 0.025, rgb('#fff4da'), M.lamp);
    }
  }
  for (const it of house.items.filter(i => shown(i.level))) item(mesh, it, lift(it.level));
  if (view === 'outside') house.roofs.forEach(r => roof(mesh, r));

  // Pictures cut out of the listing photos.
  for (const p of (house.decals || []).filter(p => shown(p.level))) {
    const facing = { front: [0, 0, 1], back: [0, 0, -1], right: [1, 0, 0], left: [-1, 0, 0] }[p.facing];
    const across = V.cross([0, 1, 0], facing);
    const centre = [p.x, lift(p.level) + p.y, p.z];
    const at = (s, t, out) => V.add(V.add(centre, V.mul(across, s * p.w / 2)), V.add([0, t * p.h / 2, 0], V.mul(facing, out)));
    const frame = rgb(p.frame || '#b09256');
    const rim = (s, t) => V.add(at(s, t, 0.035), V.add(V.mul(across, s * 0.05), [0, t * 0.05, 0]));
    for (const [a, b] of [[[-1, -1], [1, -1]], [[1, -1], [1, 1]], [[1, 1], [-1, 1]], [[-1, 1], [-1, -1]]]) {
      mesh.quad(at(...a, 0.035), at(...b, 0.035), rim(...b), rim(...a), frame, M.metal);
      mesh.quad(rim(...a), rim(...b), at(b[0] * 1.08, b[1] * 1.1, 0), at(a[0] * 1.08, a[1] * 1.1, 0), shade(frame, 0.7), M.metal);
    }
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
    const corners = [at(-1, -1, 0.03), at(1, -1, 0.03), at(1, 1, 0.03), at(-1, 1, 0.03)];
    const data = [];
    for (const i of [0, 1, 2, 0, 2, 3]) data.push(...corners[i], ...facing, ...uv[i], 0, M.photo);
    mesh.decals.push({ photo: p.photo, corners: p.corners, data });
  }
  return mesh;
}
