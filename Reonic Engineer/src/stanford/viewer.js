// Camera and controls for the generated Stanford house (from the Home Testing project).
import { V } from './vec'
import { HouseRenderer } from './render'

export class Viewer {
  constructor(canvas) {
    this.canvas = canvas;
    this.gl = canvas.getContext('webgl2', { antialias: true });
    this.meshes = [];
    this.cameras = [];
    this.mode = 'orbit';
    this.keys = new Set();
    this.target = [0, 0, 0];
    this.eye = [0, 0, 5];
    this.yaw = 0.6; this.pitch = 0.5; this.distance = 5; this.size = 1;
    this.flipped = false;
    this.spot = -1;
    this.loadId = 0;
    this.listen();
    let last = performance.now();
    const frame = now => {
      if (this.dead) return;
      if (this.spin && this.mode === 'orbit') this.yaw += 0.004;
      this.step(Math.min((now - last) / 1000, 0.05));
      last = now;
      this.draw();
      this.onFrame?.();
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }

  clear() {
    this.house = false;
    this.houseRenderer?.clear();
  }

  // Show a generated house (see house.js and render.js). Camera positions are relative to its centre.
  setHouse(mesh, scene) {
    if (!this.gl) throw new Error('This browser does not support WebGL2.');
    this.clear();
    this.houseRenderer ??= new HouseRenderer(this.gl);
    this.houseRenderer.set(mesh, scene);
    this.house = true;
    this.cameras = [];
    this.flipped = false;
    this.size = scene.size;
  }

  overview() {
    this.mode = 'orbit';
    this.target = [0, 0, 0];
    this.distance = this.size * 3;
    this.pitch = 0.55;
    // Start on the side the photos were taken from.
    const c = this.cameras.reduce((sum, c) => V.add(sum, c.position), [0, 0, 0]);
    this.yaw = Math.hypot(c[0], c[2]) > 1e-3 ? Math.atan2(c[0], c[2]) : 0.6;
  }

  walk() {
    this.mode = 'walk';
    this.nextSpot();
  }

  nextSpot() {
    this.mode = 'walk';
    if (!this.cameras.length) {
      this.eye = [0, 0, this.size];
      this.yaw = 0; this.pitch = 0;
      return;
    }
    // Skip ahead a few photos so each press is a visible move.
    this.spot = (this.spot + Math.max(1, Math.floor(this.cameras.length / 12))) % this.cameras.length;
    const c = this.cameras[this.spot];
    const f = this.flipped ? [c.forward[0], -c.forward[1], -c.forward[2]] : c.forward;
    const p = this.flipped ? [c.position[0], -c.position[1], -c.position[2]] : c.position;
    this.eye = [...p];
    // Yaw and pitch point from the eye back towards the viewer, opposite the view direction.
    this.yaw = Math.atan2(-f[0], -f[2]);
    this.pitch = Math.asin(Math.max(-1, Math.min(1, -f[1])));
  }

  back() {
    return [Math.cos(this.pitch) * Math.sin(this.yaw), Math.sin(this.pitch), Math.cos(this.pitch) * Math.cos(this.yaw)];
  }

  step(dt) {
    if (this.mode !== 'walk' || !this.keys.size) return;
    const ahead = V.mul([Math.sin(this.yaw), 0, Math.cos(this.yaw)], -1);
    const right = V.cross(ahead, [0, 1, 0]);
    const speed = this.size * 0.6 * dt;
    const moves = {
      KeyW: ahead, ArrowUp: ahead, KeyS: V.mul(ahead, -1), ArrowDown: V.mul(ahead, -1),
      KeyD: right, ArrowRight: right, KeyA: V.mul(right, -1), ArrowLeft: V.mul(right, -1),
      KeyE: [0, 1, 0], KeyQ: [0, -1, 0],
    };
    for (const key of this.keys) if (moves[key]) this.eye = V.add(this.eye, V.mul(moves[key], speed));
  }

  listen() {
    const c = this.canvas;
    c.tabIndex = 0;
    const pointers = new Map();
    c.addEventListener('pointerdown', e => {
      c.focus();
      c.setPointerCapture(e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
    });
    const lift = e => pointers.delete(e.pointerId);
    c.addEventListener('pointerup', lift);
    c.addEventListener('pointercancel', lift);
    c.addEventListener('pointermove', e => {
      const old = pointers.get(e.pointerId);
      if (!old) return;
      const dx = e.clientX - old[0], dy = e.clientY - old[1];
      const other = [...pointers].find(([id]) => id !== e.pointerId);
      pointers.set(e.pointerId, [e.clientX, e.clientY]);
      if (other) {
        const o = other[1];
        const before = Math.hypot(old[0] - o[0], old[1] - o[1]);
        const after = Math.hypot(e.clientX - o[0], e.clientY - o[1]);
        if (after > 0) this.zoom(before / after);
      } else if (this.mode === 'orbit' && (e.shiftKey || e.buttons === 2)) {
        const back = this.back();
        const right = V.norm(V.cross([0, 1, 0], back));
        const up = V.cross(back, right);
        const scale = this.distance / c.clientHeight;
        this.target = V.add(this.target, V.add(V.mul(right, -dx * scale), V.mul(up, dy * scale)));
      } else {
        this.yaw -= dx * 0.006;
        const limit = 1.5;
        this.pitch = Math.max(-limit, Math.min(limit, this.pitch + dy * 0.006));
      }
    });
    c.addEventListener('contextmenu', e => e.preventDefault());
    c.addEventListener('wheel', e => { e.preventDefault(); this.zoom(Math.exp(e.deltaY * 0.001)); }, { passive: false });
    c.addEventListener('keydown', e => {
      if (/^(Key[WASDQE]|Arrow)/.test(e.code)) { this.keys.add(e.code); e.preventDefault(); }
    });
    c.addEventListener('keyup', e => this.keys.delete(e.code));
    c.addEventListener('blur', () => this.keys.clear());
  }

  zoom(factor) {
    if (this.mode === 'orbit') {
      this.distance = Math.max(this.size * 0.1, Math.min(this.size * 10, this.distance * factor));
    } else {
      this.eye = V.add(this.eye, V.mul(this.back(), (factor - 1) * this.size));
    }
  }

  // Turn the model upside down (half turn about the X axis).
  flip() { this.flipped = !this.flipped; }

  draw() {
    const gl = this.gl, c = this.canvas;
    if (!gl) return;
    // Houses are costly to shade: draw lighter while the camera moves, sharper once it rests.
    const pose = [this.mode, this.yaw, this.pitch, this.distance, ...this.eye, ...this.target].join();
    if (pose !== this.pose) { this.pose = pose; this.movedAt = performance.now(); }
    const moving = performance.now() - this.movedAt < 200;
    const ratio = !this.house ? devicePixelRatio : Math.min(devicePixelRatio, moving ? 1 : 1.6);
    const w = Math.round(c.clientWidth * ratio), h = Math.round(c.clientHeight * ratio);
    if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    const back = this.back();
    const eye = this.mode === 'orbit' ? V.add(this.target, V.mul(back, this.distance)) : this.eye;
    const x = V.norm(V.cross([0, 1, 0], back)), y = V.cross(back, x), z = back;
    if (this.house) this.houseRenderer.draw(eye, [x, y, z], this.mode === 'walk' ? 68 : 42);
  }

  // Where a point in the house (world units) appears on the canvas, in CSS pixels. Null if behind the camera.
  project(point) {
    const r = this.houseRenderer, c = this.canvas;
    if (!r?.centre) return null;
    const back = this.back();
    const eye = V.add(this.mode === 'orbit' ? V.add(this.target, V.mul(back, this.distance)) : this.eye, r.centre);
    const x = V.norm(V.cross([0, 1, 0], back)), y = V.cross(back, x), d = V.sub(point, eye);
    const depth = -V.dot(d, back);
    if (depth <= 0.1) return null;
    const f = 1 / Math.tan((this.mode === 'walk' ? 68 : 42) * Math.PI / 360);
    return [(V.dot(d, x) * f / depth * c.clientHeight + c.clientWidth) / 2, (1 - V.dot(d, y) * f / depth) * c.clientHeight / 2];
  }
}
