import { V } from './vec'
// Draws generated houses: procedural materials, sun shadows, contact shading and sky.

const VERTEX = `#version 300 es
  layout(location=0) in vec3 position;
  layout(location=1) in vec3 normal;
  layout(location=2) in vec3 colour;
  layout(location=3) in float material;
  uniform mat4 matrix, sunMatrix;
  out vec3 vWorld, vNormal, vColour; out vec4 vSun; flat out int vMaterial;
  void main() {
    vWorld = position; vNormal = normal; vColour = colour; vMaterial = int(material + 0.5);
    vSun = sunMatrix * vec4(position + normal * 0.03, 1.0);
    gl_Position = matrix * vec4(position, 1.0);
  }`;

const COMMON = `
  const vec3 SUN = normalize(vec3(0.45, 0.72, 0.53));
  vec3 sky(vec3 d) {
    float h = clamp(d.y, 0.0, 1.0);
    vec3 c = mix(vec3(0.80, 0.87, 0.93), vec3(0.33, 0.55, 0.85), pow(h, 0.55));
    c += vec3(1.0, 0.9, 0.7) * pow(max(dot(d, SUN), 0.0), 220.0) * 0.6;
    return d.y < 0.0 ? mix(c, vec3(0.45, 0.50, 0.40), clamp(-d.y * 6.0, 0.0, 1.0)) : c;
  }
  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

const FRAGMENT = `#version 300 es
  precision highp float;
  precision highp sampler2DShadow;
  in vec3 vWorld, vNormal, vColour; in vec4 vSun; flat in int vMaterial;
  uniform vec3 eye;
  uniform bool indoors;
  uniform sampler2DShadow shadowMap;
  uniform sampler2D photo;
  uniform int lampCount;
  uniform vec4 lampRect[12];
  out vec4 result;
  ${COMMON}

  // 1 away from a joint, 0 on it; fades out when the pattern gets smaller than a pixel.
  float joint(float x, float width) {
    float f = min(fract(x), 1.0 - fract(x)), soft = fwidth(x);
    float line = smoothstep(width, width + soft, f);
    return mix(line, 1.0 - 2.0 * width, clamp(soft * 2.5, 0.0, 1.0));
  }
  float shadow() {
    vec3 p = vSun.xyz / vSun.w * 0.5 + 0.5;
    if (p.x < 0.0 || p.x > 1.0 || p.y < 0.0 || p.y > 1.0 || p.z > 1.0) return 1.0;
    float texel = 1.0 / float(textureSize(shadowMap, 0).x), lit = 0.0;
    for (int i = -1; i <= 1; i++)
      for (int j = -1; j <= 1; j++)
        lit += texture(shadowMap, vec3(p.xy + vec2(i, j) * texel * 1.3, p.z - 0.0006));
    return lit / 9.0;
  }

  void main() {
    vec3 n = normalize(vNormal), view = normalize(eye - vWorld);
    if (dot(n, view) < 0.0) n = -n;
    int m = vMaterial;
    vec3 w = vWorld, c = vColour;
    vec2 flatUv = abs(n.y) > 0.7 ? w.xz : vec2(abs(n.x) > abs(n.z) ? w.z : w.x, w.y);
    float shine = 0.0, glow = 0.0;

    if (m == 1) {          // floor boards
      float row = floor(w.z / 0.13);
      float u = (w.x + hash(vec2(row, 3.0)) * 3.0) / 1.3;
      c *= 0.78 + 0.42 * hash(vec2(row, floor(u)));
      c *= 0.86 + 0.28 * noise(vec2(w.x * 2.5, w.z * 70.0));
      c *= mix(0.6, 1.0, joint(w.z / 0.13, 0.025) * joint(u, 0.003));
      shine = 0.35;
    } else if (m == 2) {   // carpet
      c *= 0.9 + 0.14 * noise(w.xz * 110.0) + 0.07 * noise(w.xz * 9.0);
    } else if (m == 3) {   // brick
      vec2 b = vec2(flatUv.x / 0.21, flatUv.y / 0.072);
      b.x += 0.5 * mod(floor(b.y), 2.0);
      float solid = joint(b.x, 0.028) * joint(b.y, 0.08);
      vec3 brick = c * (0.68 + 0.62 * hash(floor(b))) * (0.9 + 0.2 * noise(flatUv * 40.0));
      c = mix(vec3(0.68, 0.64, 0.59), brick, solid);
    } else if (m == 4) {   // lap siding
      float f = fract(w.y / 0.16);
      float k = mix(0.9 + 0.16 * (1.0 - f) - 0.3 * smoothstep(0.86, 0.98, f), 0.95, clamp(fwidth(w.y / 0.16) * 2.0, 0.0, 1.0));
      c *= k * (0.97 + 0.06 * noise(flatUv * vec2(3.0, 40.0)));
    } else if (m == 5) {   // shingles
      float u = abs(vNormal.x) > abs(vNormal.z) ? w.z : w.x;
      vec2 s = vec2(u / 0.28, w.y / 0.085);
      s.x += hash(vec2(floor(s.y), 1.0));
      c *= (0.72 + 0.5 * hash(floor(s))) * (0.85 + 0.3 * noise(vec2(u, w.y) * 45.0));
      c *= mix(0.55, 1.0, joint(s.y, 0.07) * joint(s.x, 0.02));
    } else if (m == 6) {   // concrete
      c *= 0.9 + 0.12 * noise(w.xz * 35.0) + 0.1 * noise(w.xz * 1.3);
      c *= mix(0.75, 1.0, joint(w.z / 2.4, 0.003));
    } else if (m == 7) {   // grass
      float patches = noise(w.xz * 0.45), tufts = noise(w.xz * 7.0), blades = noise(w.xz * vec2(60.0, 24.0));
      c *= 0.66 + 0.34 * patches + 0.3 * tufts + 0.34 * blades;
      c = mix(c, c * vec3(1.18, 1.08, 0.7), smoothstep(0.55, 0.85, noise(w.xz * 0.9 + 7.0)));
    } else if (m == 8) {   // water
      n = normalize(vec3(noise(w.xz * 2.0) - 0.5, 9.0, noise(w.xz * 2.0 + 31.0) - 0.5));
      c = mix(c * 0.8, sky(reflect(-view, n)), 0.45);
    } else if (m == 9) {   // wood grain
      float along = abs(n.y) > 0.7 ? w.x + w.z : w.y;
      float across = abs(n.y) > 0.7 ? w.x - w.z : w.x + w.z;
      c *= 0.82 + 0.36 * noise(vec2(across * 38.0, along * 2.2));
      shine = 0.2;
    } else if (m == 10) {  // cloth
      c *= 0.92 + 0.16 * noise(flatUv * 140.0) + 0.04 * noise(flatUv * 11.0) - 0.04;
    } else if (m == 11) {  // metal
      c *= 0.92 + 0.16 * noise(flatUv * vec2(4.0, 220.0));
      shine = 0.6;
    } else if (m == 13) {  // leaves
      c *= 0.85 + 0.3 * noise(w.xy * 30.0 + w.z * 17.0);
    } else if (m == 14) {  // stone tile
      vec2 t = flatUv / 0.3;
      c *= 0.9 + 0.12 * hash(floor(t)) + 0.14 * noise(flatUv * 18.0) - 0.06;
      c *= mix(0.72, 1.0, joint(t.x, 0.012) * joint(t.y, 0.012));
      shine = 0.25;
    } else if (m == 18) {  // striped rug
      float band = floor(w.x / 0.085 + floor(w.z / 0.55) * 3.0);
      float pick = hash(vec2(band, 5.0));
      c = pick < 0.3 ? c : pick < 0.5 ? vec3(0.83, 0.72, 0.55) : pick < 0.68 ? vec3(0.42, 0.6, 0.66)
        : pick < 0.84 ? vec3(0.45, 0.24, 0.15) : vec3(0.78, 0.45, 0.28);
      c *= 0.9 + 0.2 * noise(w.xz * 90.0);
    } else if (m == 19) {  // patterned rug
      vec2 t = w.xz / 0.24;
      float diamond = abs(fract(t.x) - 0.5) + abs(fract(t.y) - 0.5);
      float motif = step(0.5, noise(w.xz * 19.0));
      c = mix(c, vec3(0.86, 0.80, 0.70), step(diamond, 0.34) * 0.75 * motif + step(0.78, diamond) * 0.5);
      c = mix(c, vec3(0.25, 0.30, 0.42), step(abs(diamond - 0.55), 0.05) * 0.7);
      c *= 0.88 + 0.24 * noise(w.xz * 100.0);
    } else if (m == 17) {
      c = texture(photo, vColour.xy).rgb;
    }

    vec3 base = pow(c, vec3(2.2)), light;
    if (indoors) {
      light = mix(vec3(0.46, 0.42, 0.37), vec3(0.62, 0.63, 0.65), n.y * 0.5 + 0.5);
      light += vec3(0.16, 0.17, 0.19) * max(dot(n, normalize(vec3(0.3, 0.25, -0.9))), 0.0);
      for (int i = 0; i < lampCount; i++) {
        vec4 r = lampRect[i];
        if (w.x < r.x - 0.02 || w.z < r.y - 0.02 || w.x > r.z + 0.02 || w.z > r.w + 0.02) continue;
        vec3 to = vec3((r.x + r.z) * 0.5, 2.35, (r.y + r.w) * 0.5) - w;
        light += vec3(1.0, 0.9, 0.74) * 0.62 * max(dot(n, normalize(to)), 0.0) / (1.0 + 0.11 * dot(to, to));
        break;
      }
    } else {
      float sun = max(dot(n, SUN), 0.0) * shadow();
      if (m == 13) sun = max(dot(n, SUN) * 0.6 + 0.4, 0.0) * mix(0.45, 1.0, shadow());
      light = mix(vec3(0.27, 0.24, 0.2), vec3(0.45, 0.53, 0.68), n.y * 0.5 + 0.5) + vec3(1.3, 1.16, 0.94) * sun;
    }

    vec3 colour = base * light;
    if (shine > 0.0) {
      vec3 half_ = normalize(view + (indoors ? normalize(vec3(0.2, 0.9, -0.4)) : SUN));
      colour += pow(max(dot(n, half_), 0.0), 60.0) * shine * 0.18;
    }
    if (m == 12) {         // glass: daylight seen from inside, reflections from outside
      vec3 r = reflect(-view, n);
      if (indoors) {
        float slats = mix(0.82, 1.0, joint(w.y / 0.065, 0.08));
        colour = pow(mix(vec3(0.72, 0.80, 0.70), vec3(0.93, 0.96, 1.0), smoothstep(1.0, 1.9, w.y)), vec3(2.2)) * slats * 1.15;
      } else {
        float fresnel = 0.3 + 0.7 * pow(1.0 - max(dot(n, view), 0.0), 3.0);
        vec3 inside = vec3(0.012, 0.018, 0.024) + base * 0.08;
        colour = mix(inside, pow(sky(normalize(r + vec3(0.0, 0.35, 0.0))), vec3(2.2)) * 0.8, fresnel);
      }
    } else if (m == 15) {
      colour = base * 1.5;
    } else if (m == 16) {
      colour = base * light + pow(sky(reflect(-view, n)), vec3(2.2)) * 0.05;
    }
    if (!indoors) {        // distance haze
      float far = 1.0 - exp(-max(length(eye - w) - 45.0, 0.0) / 260.0);
      colour = mix(colour, pow(sky(normalize(vec3(-view.x, 0.02, -view.z))), vec3(2.2)), far);
    }
    colour = mix(colour, 0.8 + 0.2 * (1.0 - exp(-(colour - 0.8) * 5.0)), step(0.8, colour));
    result = vec4(pow(colour, vec3(1.0 / 2.2)), 1.0);
  }`;

const SCREEN = `#version 300 es
  out vec2 uv;
  void main() {
    uv = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
    gl_Position = vec4(uv * 2.0 - 1.0, 0.0, 1.0);
  }`;

// Adds the sky, and darkens creases and contact points (screen-space ambient occlusion).
const FINISH = `#version 300 es
  precision highp float;
  in vec2 uv;
  uniform sampler2D colourMap, depthMap;
  uniform vec3 axisX, axisY, axisZ;
  uniform vec2 lens, depthRange;   // lens: half-size of the view at distance 1
  out vec4 result;
  ${COMMON}
  float distanceAt(vec2 p) {
    float z = texture(depthMap, p).r * 2.0 - 1.0;
    return 2.0 * depthRange.x * depthRange.y / (depthRange.y + depthRange.x - z * (depthRange.y - depthRange.x));
  }
  vec3 viewPosition(vec2 p) {
    float d = distanceAt(p);
    return vec3((p * 2.0 - 1.0) * lens * d, -d);
  }
  void main() {
    if (texture(depthMap, uv).r >= 0.99999) {
      vec2 q = (uv * 2.0 - 1.0) * lens;
      vec3 d = normalize(axisX * q.x + axisY * q.y - axisZ);
      vec3 c = sky(d);
      if (d.y > 0.02) {
        vec2 cloud = d.xz / (d.y + 0.12) * 1.6;
        float cover = noise(cloud) * 0.55 + noise(cloud * 2.7) * 0.3 + noise(cloud * 7.0) * 0.15;
        c = mix(c, vec3(0.97, 0.98, 1.0), smoothstep(0.5, 0.78, cover) * smoothstep(0.02, 0.18, d.y));
      }
      result = vec4(c, 1.0);
      return;
    }
    vec3 p = viewPosition(uv);
    vec2 texel = 1.0 / vec2(textureSize(depthMap, 0));
    vec3 right = viewPosition(uv + vec2(texel.x, 0.0)) - p, left = p - viewPosition(uv - vec2(texel.x, 0.0));
    vec3 up = viewPosition(uv + vec2(0.0, texel.y)) - p, down = p - viewPosition(uv - vec2(0.0, texel.y));
    vec3 n = normalize(cross(abs(right.z) < abs(left.z) ? right : left, abs(up.z) < abs(down.z) ? up : down));
    float radius = 0.45, hidden = 0.0;
    float spin = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831;
    float reach = radius / -p.z;
    for (int i = 0; i < 16; i++) {
      float t = (float(i) + 0.5) / 16.0, a = spin + float(i) * 2.39996;
      vec2 q = uv + vec2(cos(a), sin(a)) * t * reach * 0.5 / lens;
      vec3 v = viewPosition(q) - p;
      float d = length(v);
      hidden += max(dot(n, v / max(d, 1e-4)) - 0.08, 0.0) * (1.0 - smoothstep(radius * 0.6, radius * 1.4, d));
    }
    float ao = clamp(1.0 - hidden / 16.0 * 2.1, 0.35, 1.0);
    result = vec4(texture(colourMap, uv).rgb * ao, 1.0);
  }`;

const DEPTH_VERTEX = `#version 300 es
  layout(location=0) in vec3 position;
  uniform mat4 sunMatrix;
  void main() { gl_Position = sunMatrix * vec4(position, 1.0); }`;
const DEPTH_FRAGMENT = `#version 300 es
  precision mediump float;
  void main() {}`;

const multiply = (a, b) => {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return out;
};
const lookFrom = (x, y, z, eye) => [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0,
  -V.dot(x, eye), -V.dot(y, eye), -V.dot(z, eye), 1];

// Cuts a four-cornered patch out of a photo and straightens it into a square texture.
function straighten(image, corners, size = 384) {
  const source = document.createElement('canvas');
  source.width = image.naturalWidth; source.height = image.naturalHeight;
  const from = source.getContext('2d', { willReadFrequently: true });
  from.drawImage(image, 0, 0);
  const pixels = from.getImageData(0, 0, source.width, source.height).data;
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = corners;   // TL, TR, BR, BL
  const dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3;
  const det = dx1 * dy2 - dx2 * dy1;
  const g = (dx3 * dy2 - dx2 * dy3) / det, h = (dx1 * dy3 - dx3 * dy1) / det;
  const out = new ImageData(size, size);
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      const u = (i + 0.5) / size, v = (j + 0.5) / size, w = g * u + h * v + 1;
      const x = Math.round(((x1 - x0 + g * x1) * u + (x3 - x0 + h * x3) * v + x0) / w);
      const y = Math.round(((y1 - y0 + g * y1) * u + (y3 - y0 + h * y3) * v + y0) / w);
      const k = (Math.max(0, Math.min(source.height - 1, y)) * source.width + Math.max(0, Math.min(source.width - 1, x))) * 4;
      out.data.set(pixels.subarray(k, k + 4), (j * size + i) * 4);
    }
  }
  return out;
}

export class HouseRenderer {
  constructor(gl) {
    this.gl = gl;
    const program = (vertex, fragment) => {
      const p = gl.createProgram();
      for (const [type, source] of [[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]]) {
        const s = gl.createShader(type);
        gl.shaderSource(s, source);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        gl.attachShader(p, s);
      }
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      const cache = {};
      return { p, u: name => cache[name] ??= gl.getUniformLocation(p, name) };
    };
    this.main = program(VERTEX, FRAGMENT);
    this.depth = program(DEPTH_VERTEX, DEPTH_FRAGMENT);
    this.finish = program(SCREEN, FINISH);
    this.empty = gl.createVertexArray();
    this.meshes = [];
    this.textures = new Map();
    this.photoBase = '';

    this.shadowSize = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE));
    this.shadowMap = this.texture(gl.DEPTH_COMPONENT24, this.shadowSize, this.shadowSize, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
    this.shadowFrame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFrame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadowMap, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.blank = this.texture(gl.RGBA8, 1, 1, gl.NEAREST);
  }

  texture(format, w, h, filter) {
    const gl = this.gl, t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texStorage2D(gl.TEXTURE_2D, 1, format, w, h);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return t;
  }

  upload(data, photo) {
    const gl = this.gl, vao = gl.createVertexArray(), buffer = gl.createBuffer();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    [[0, 3, 0], [1, 3, 3], [2, 3, 6], [3, 1, 9]].forEach(([location, size, offset]) => {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, 40, offset * 4);
    });
    gl.bindVertexArray(null);
    return { vao, buffer, count: data.length / 10, photo };
  }

  clear() {
    for (const m of this.meshes) {
      this.gl.deleteVertexArray(m.vao);
      this.gl.deleteBuffer(m.buffer);
    }
    this.meshes = [];
  }

  // `centre` is the world point the camera treats as the origin; `radius` bounds the shadows.
  set(mesh, { centre, radius, indoors, lamps, photoBase }) {
    this.clear();
    if (photoBase !== this.photoBase) {
      this.textures.forEach(t => this.gl.deleteTexture(t));
      this.textures.clear();
      this.photoBase = photoBase;
    }
    Object.assign(this, { centre, radius, indoors, lamps, dirty: true });
    this.meshes.push(this.upload(mesh.data));
    for (const d of mesh.decals) {
      const key = d.photo + JSON.stringify(d.corners);
      this.meshes.push(this.upload(d.data, key));
      if (!this.textures.has(key)) this.loadDecal(key, d, photoBase);
    }
  }

  loadDecal(key, decal, base) {
    this.textures.set(key, null);
    const image = new Image();
    image.onload = () => {
      if (base !== this.photoBase) return;
      const gl = this.gl, pixels = straighten(image, decal.corners);
      const t = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.generateMipmap(gl.TEXTURE_2D);
      this.textures.set(key, t);
      this.drawn = null;
    };
    image.src = base + encodeURIComponent(decal.photo);
  }

  targets(w, h) {
    if (this.w === w && this.h === h) return;
    const gl = this.gl;
    if (this.w) {
      [this.colourMap, this.depthMap].forEach(t => gl.deleteTexture(t));
      [this.colourBuffer, this.depthBuffer].forEach(b => gl.deleteRenderbuffer(b));
      [this.drawFrame, this.readFrame].forEach(f => gl.deleteFramebuffer(f));
    }
    this.w = w; this.h = h;
    const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    this.drawFrame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.drawFrame);
    [this.colourBuffer, this.depthBuffer] = [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].map(([format, slot]) => {
      const b = gl.createRenderbuffer();
      gl.bindRenderbuffer(gl.RENDERBUFFER, b);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, slot, gl.RENDERBUFFER, b);
      return b;
    });
    this.colourMap = this.texture(gl.RGBA8, w, h, gl.LINEAR);
    this.depthMap = this.texture(gl.DEPTH_COMPONENT24, w, h, gl.NEAREST);
    this.readFrame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.readFrame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.colourMap, 0);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.depthMap, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  sunMatrix() {
    const z = V.norm([0.45, 0.72, 0.53]), x = V.norm(V.cross([0, 1, 0], z)), y = V.cross(z, x);
    const r = this.radius, far = r * 6;
    const view = lookFrom(x, y, z, V.add(this.centre, V.mul(z, r * 3)));
    return multiply([1 / r, 0, 0, 0, 0, 1 / r, 0, 0, 0, 0, -2 / far, 0, 0, 0, -1, 1], view);
  }

  // eye is relative to `centre`; axes are the camera's right, up and backward directions.
  draw(eye, [ax, ay, az], fov) {
    const gl = this.gl, w = gl.canvas.width, h = gl.canvas.height;
    const key = [...eye, ...az, fov, w, h].join();
    if (!w || !h || (!this.dirty && key === this.drawn)) return;
    this.drawn = key;
    this.targets(w, h);
    const at = V.add(eye, this.centre);
    const near = 0.08, far = 700, f = 1 / Math.tan(fov * Math.PI / 360);
    const projection = [f * h / w, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) / (near - far), -1, 0, 0, 2 * far * near / (near - far), 0];
    const matrix = multiply(projection, lookFrom(ax, ay, az, at));
    const sun = this.sunMatrix();
    gl.enable(gl.DEPTH_TEST);

    if (this.dirty) {   // the sun does not move, so shadows are drawn once per model
      this.dirty = false;
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadowFrame);
      gl.viewport(0, 0, this.shadowSize, this.shadowSize);
      gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.useProgram(this.depth.p);
      gl.uniformMatrix4fv(this.depth.u('sunMatrix'), false, sun);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      gl.polygonOffset(1.5, 3);
      for (const m of this.meshes) {
        gl.bindVertexArray(m.vao);
        gl.drawArrays(gl.TRIANGLES, 0, m.count);
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, this.drawFrame);
    gl.viewport(0, 0, w, h);
    gl.clearColor(0, 0, 0, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(this.main.p);
    const u = this.main.u;
    gl.uniformMatrix4fv(u('matrix'), false, matrix);
    gl.uniformMatrix4fv(u('sunMatrix'), false, sun);
    gl.uniform3fv(u('eye'), at);
    gl.uniform1i(u('indoors'), this.indoors ? 1 : 0);
    gl.uniform1i(u('lampCount'), this.lamps.length);
    if (this.lamps.length) gl.uniform4fv(u('lampRect'), this.lamps.flat());
    gl.uniform1i(u('shadowMap'), 0);
    gl.uniform1i(u('photo'), 1);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.shadowMap);
    for (const m of this.meshes) {
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, (m.photo && this.textures.get(m.photo)) || this.blank);
      gl.bindVertexArray(m.vao);
      gl.drawArrays(gl.TRIANGLES, 0, m.count);
    }
    gl.activeTexture(gl.TEXTURE0);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.drawFrame);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.readFrame);
    gl.blitFramebuffer(0, 0, w, h, 0, 0, w, h, gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT, gl.NEAREST);

    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.disable(gl.DEPTH_TEST);
    gl.useProgram(this.finish.p);
    const s = this.finish.u;
    gl.uniform1i(s('colourMap'), 0);
    gl.uniform1i(s('depthMap'), 1);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.depthMap);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.colourMap);
    gl.uniform3fv(s('axisX'), ax);
    gl.uniform3fv(s('axisY'), ay);
    gl.uniform3fv(s('axisZ'), az);
    gl.uniform2f(s('lens'), w / h / f, 1 / f);
    gl.uniform2f(s('depthRange'), near, far);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    gl.enable(gl.DEPTH_TEST);
  }
}
