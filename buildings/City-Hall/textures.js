import * as THREE from 'three';

// Deterministic RNG so the building looks identical on every load
export function rng(seed = 1) {
  return () => {
    seed = (seed + 0x6D2B79F5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

export function canvasTexture(c, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// Grain + soft tileable blotches
function weather(g, S, r, grain = 9000, blotch = 40, alpha = 0.05) {
  for (let i = 0; i < blotch; i++) {
    const x = r() * S, y = r() * S, rad = S * (0.04 + r() * 0.12);
    const tone = r() < 0.5 ? '70,60,45' : '255,250,235';
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const gr = g.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, rad);
      gr.addColorStop(0, `rgba(${tone},${alpha})`);
      gr.addColorStop(1, `rgba(${tone},0)`);
      g.fillStyle = gr;
      g.fillRect(x + ox - rad, y + oy - rad, rad * 2, rad * 2);
    }
  }
  for (let i = 0; i < grain; i++) {
    g.fillStyle = r() < 0.5 ? 'rgba(40,35,25,0.12)' : 'rgba(255,255,255,0.12)';
    g.fillRect(r() * S, r() * S, 1 + r() * 2, 1 + r() * 2);
  }
}

// Sobel filter: height canvas -> tangent-space normal map
function normalFromHeight(hc, strength) {
  const S = hc.width;
  const src = hc.getContext('2d').getImageData(0, 0, S, S).data;
  const out = canvas(S), g = out.getContext('2d'), img = g.createImageData(S, S);
  const h = (x, y) => src[(((y + S) % S) * S + ((x + S) % S)) * 4] / 255;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    const dx = (h(x - 1, y) - h(x + 1, y)) * strength;
    const dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4;
    img.data[i] = (dx / l * 0.5 + 0.5) * 255;
    img.data[i + 1] = (dy / l * 0.5 + 0.5) * 255;
    img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return out;
}

function valueMap(S, value, variance, r) {
  const c = canvas(S), g = c.getContext('2d');
  const v = x => { const n = Math.max(0, Math.min(255, x * 255)) | 0; return `rgb(${n},${n},${n})`; };
  g.fillStyle = v(value); g.fillRect(0, 0, S, S);
  for (let i = 0; i < 2500; i++) {
    g.fillStyle = v(value + (r() - 0.5) * variance);
    g.fillRect(r() * S, r() * S, 2 + r() * 8, 2 + r() * 8);
  }
  return c;
}

// Full PBR set: map, normalMap, roughnessMap, metalnessMap
function pbr({ size = 512, tile = 2, rough = 0.85, metal = 0, bump = 2, seed = 1, draw }) {
  const r = rng(seed), c = canvas(size), h = canvas(size);
  const g = c.getContext('2d'), hg = h.getContext('2d');
  hg.fillStyle = '#808080'; hg.fillRect(0, 0, size, size);
  draw(g, hg, size, r);
  const m = new THREE.MeshStandardMaterial({
    map: canvasTexture(c),
    normalMap: canvasTexture(normalFromHeight(h, bump), false),
    roughnessMap: canvasTexture(valueMap(256, rough, 0.15, r), false),
    metalnessMap: canvasTexture(valueMap(256, metal, metal ? 0.1 : 0, r), false),
    roughness: 1, metalness: 1
  });
  m.userData.tile = tile; // metres per texture repeat
  return m;
}

const flat = (color, opts = {}) => (g, hg, S, r) => {
  g.fillStyle = color; g.fillRect(0, 0, S, S);
  weather(g, S, r, opts.grain ?? 4000, opts.blotch ?? 25, opts.alpha ?? 0.05);
  weather(hg, S, r, opts.grain ?? 4000, 10, 0.08);
};

// Running-bond masonry / paver generator
const blocks = ({ rows, cols, base, joint, jw, vary = 14, streaks = 0 }) => (g, hg, S, r) => {
  g.fillStyle = joint; g.fillRect(0, 0, S, S);
  hg.fillStyle = '#303030'; hg.fillRect(0, 0, S, S);
  const bh = S / rows, bw = S / cols, col = new THREE.Color(base);
  for (let j = 0; j < rows; j++) {
    const off = (j % 2) * bw * 0.5;
    for (let i = -1; i < cols; i++) {
      const k = ((i + cols) % cols) * 31 + j * 7;
      const d = (rng(k + 3)() - 0.5) * vary / 255;
      const c = col.clone().offsetHSL(0, 0, d);
      const x = i * bw + off + jw / 2, y = j * bh + jw / 2, w = bw - jw, h = bh - jw;
      g.fillStyle = `#${c.getHexString()}`; g.fillRect(x, y, w, h);
      for (let b = 0; b < 5; b++) { // chamfered edge in height map
        const v = 70 + b * 28;
        hg.fillStyle = `rgb(${v},${v},${v})`;
        hg.fillRect(x + b * 1.5, y + b * 1.5, w - b * 3, h - b * 3);
      }
    }
  }
  weather(g, S, r, S * 18, 50, 0.055);
  weather(hg, S, r, S * 8, 20, 0.06);
  for (let i = 0; i < streaks; i++) {
    const x = r() * S, y = r() * S, len = 30 + r() * 120;
    const gr = g.createLinearGradient(0, y, 0, y + len);
    gr.addColorStop(0, 'rgba(80,70,55,0.12)'); gr.addColorStop(1, 'rgba(80,70,55,0)');
    g.fillStyle = gr; g.fillRect(x, y, 2 + r() * 8, len);
  }
};

export function createMaterials() {
  const M = {
    stone: pbr({ size: 1024, tile: 3.2, seed: 2, bump: 2, draw: blocks({ rows: 8, cols: 4, base: '#cfc3a9', joint: '#a89d86', jw: 4, streaks: 45 }) }),
    rustic: pbr({ size: 1024, tile: 2.6, seed: 3, bump: 4, draw: blocks({ rows: 5, cols: 2, base: '#c4b79d', joint: '#776e5c', jw: 14, streaks: 35 }) }),
    trim: pbr({ tile: 2, seed: 4, rough: 0.75, draw: flat('#d8cdb5', { blotch: 40 }) }),
    granite: pbr({ tile: 2, seed: 5, rough: 0.65, draw: flat('#a49c8e', { grain: 20000 }) }),
    plaster: pbr({ tile: 3, seed: 6, rough: 0.92, bump: 0.6, draw: flat('#e7e0d0') }),
    marble: pbr({ tile: 2.4, seed: 7, rough: 0.2, bump: 0.5, draw: (g, hg, S, r) => {
      for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
        g.fillStyle = (i + j) % 2 ? '#5c544b' : '#ded7c8';
        g.fillRect(i * S / 4, j * S / 4, S / 4, S / 4);
        hg.strokeStyle = '#444'; hg.lineWidth = 3; hg.strokeRect(i * S / 4, j * S / 4, S / 4, S / 4);
      }
      g.strokeStyle = 'rgba(160,150,135,0.35)';
      for (let v = 0; v < 40; v++) {
        let x = r() * S, y = r() * S; g.beginPath(); g.moveTo(x, y);
        for (let s = 0; s < 8; s++) { x += (r() - 0.3) * 30; y += (r() - 0.5) * 30; g.lineTo(x, y); }
        g.stroke();
      }
    } }),
    wood: pbr({ tile: 1.5, seed: 8, rough: 0.45, draw: (g, hg, S, r) => {
      g.fillStyle = '#5a3620'; g.fillRect(0, 0, S, S);
      for (let i = 0; i < 900; i++) {
        g.fillStyle = r() < 0.5 ? 'rgba(30,14,5,0.25)' : 'rgba(160,105,60,0.18)';
        const x = r() * S, y = r() * S, w = 1 + r() * 3, l = 40 + r() * 200;
        g.fillRect(x, y, w, l); hg.fillStyle = 'rgba(40,40,40,0.2)'; hg.fillRect(x, y, w, l);
      }
    } }),
    carpet: pbr({ tile: 1.5, seed: 9, rough: 0.98, draw: flat('#39506a', { grain: 30000 }) }),
    roof: pbr({ tile: 4, seed: 10, rough: 0.95, draw: flat('#77756f', { grain: 25000, alpha: 0.1 }) }),
    dome: pbr({ tile: 1.6, seed: 11, rough: 0.45, metal: 0.6, draw: blocks({ rows: 8, cols: 4, base: '#66716f', joint: '#3f4847', jw: 5, vary: 24, streaks: 30 }) }),
    pavers: pbr({ tile: 2.4, seed: 12, draw: blocks({ rows: 10, cols: 5, base: '#ad7b64', joint: '#85705f', jw: 4, vary: 45 }) }),
    pale: pbr({ tile: 3, seed: 13, draw: blocks({ rows: 4, cols: 4, base: '#c8bda8', joint: '#8d8575', jw: 4 }) }),
    asphalt: pbr({ tile: 4, seed: 14, rough: 0.93, draw: flat('#3b3c3e', { grain: 30000 }) }),
    grass: pbr({ tile: 3, seed: 15, rough: 0.95, draw: flat('#4d6d2c', { grain: 35000, alpha: 0.12 }) }),
    hedge: pbr({ tile: 1, seed: 16, bump: 5, draw: flat('#335220', { grain: 30000, alpha: 0.2 }) }),
    bark: pbr({ tile: 1, seed: 17, bump: 4, draw: flat('#584535', { grain: 12000, alpha: 0.2 }) }),
    bronze: pbr({ tile: 1, seed: 18, rough: 0.35, metal: 0.85, draw: flat('#4b3d2b') }),
    brass: pbr({ tile: 1, seed: 19, rough: 0.28, metal: 0.95, draw: flat('#c3a052') }),
    steel: pbr({ tile: 1, seed: 20, rough: 0.4, metal: 0.8, draw: flat('#9ca0a4') }),
    black: pbr({ tile: 1, seed: 21, rough: 0.5, metal: 0.4, draw: flat('#1d1e20') }),
    frame: pbr({ tile: 1, seed: 22, rough: 0.6, draw: flat('#e4ddcb') }),
    white: pbr({ tile: 2, seed: 23, rough: 0.25, metal: 0.3, draw: flat('#eceef0', { grain: 300, alpha: 0.01 }) }),
    navy: pbr({ tile: 2, seed: 24, rough: 0.22, metal: 0.55, draw: flat('#1c2636', { grain: 300 }) }),
    red: pbr({ tile: 1, seed: 25, rough: 0.4, draw: flat('#a5241c') }),
    orange: pbr({ tile: 1, seed: 26, rough: 0.55, draw: flat('#e4671c') }),
    cardboard: pbr({ tile: 1, seed: 27, draw: flat('#a47d50') }),
    leather: pbr({ tile: 1, seed: 28, rough: 0.55, draw: flat('#4a1f1a', { grain: 14000 }) }),
    glass: new THREE.MeshPhysicalMaterial({ color: 0x6f8791, roughness: 0.04, metalness: 0.1,
      transparent: true, opacity: 0.34, side: THREE.DoubleSide, depthWrite: false, clearcoat: 1 }),
    water: new THREE.MeshPhysicalMaterial({ color: 0x4b9bb0, roughness: 0.06, transparent: true, opacity: 0.75, clearcoat: 1 }),
    lamp: new THREE.MeshStandardMaterial({ color: 0xfff1d0, emissive: 0xffd28a, emissiveIntensity: 0.1 }),
    panel: new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff3dc, emissiveIntensity: 0.9 }),
    screen: new THREE.MeshStandardMaterial({ color: 0x0b1a2a, emissive: 0x3f8fd8, emissiveIntensity: 0.8, roughness: 0.2 }),
    beacon: new THREE.MeshStandardMaterial({ color: 0x550000, emissive: 0xff1500, emissiveIntensity: 0 })
  };
  return M;
}

export function flagTexture() {
  const c = canvas(570, 300), g = c.getContext('2d');
  for (let i = 0; i < 13; i++) { g.fillStyle = i % 2 ? '#f4f2ee' : '#b22234'; g.fillRect(0, i * 300 / 13, 570, 300 / 13 + 1); }
  g.fillStyle = '#2b2f66'; g.fillRect(0, 0, 228, 162);
  g.fillStyle = '#fff';
  for (let row = 0; row < 9; row++) for (let i = 0; i < (row % 2 ? 5 : 6); i++) {
    g.beginPath(); g.arc(19 + i * 38 + (row % 2) * 19, 16 + row * 16.3, 4.5, 0, 7); g.fill();
  }
  return canvasTexture(c);
}

export function clockTexture() {
  const c = canvas(512), g = c.getContext('2d');
  g.fillStyle = '#eee8d6'; g.beginPath(); g.arc(256, 256, 252, 0, 7); g.fill();
  g.strokeStyle = '#2a251d'; g.lineWidth = 14; g.stroke();
  g.lineWidth = 3; g.beginPath(); g.arc(256, 256, 222, 0, 7); g.stroke();
  g.fillStyle = '#1d1a14'; g.font = 'bold 42px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle';
  ['XII','I','II','III','IV','V','VI','VII','VIII','IX','X','XI'].forEach((n, i) => {
    const a = i / 12 * Math.PI * 2;
    g.fillText(n, 256 + Math.sin(a) * 183, 256 - Math.cos(a) * 183);
  });
  for (let i = 0; i < 60; i++) {
    const a = i / 60 * Math.PI * 2, r0 = i % 5 ? 232 : 224;
    g.beginPath(); g.moveTo(256 + Math.sin(a) * r0, 256 - Math.cos(a) * r0);
    g.lineTo(256 + Math.sin(a) * 244, 256 - Math.cos(a) * 244); g.stroke();
  }
  return canvasTexture(c);
}

export function textTexture(text) {
  const c = canvas(1024, 128), g = c.getContext('2d');
  g.font = 'bold 88px "Times New Roman", serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillStyle = 'rgba(255,250,235,0.8)'; g.fillText(text, 514, 68, 990);
  g.fillStyle = '#51483a'; g.fillText(text, 512, 65, 990);
  return canvasTexture(c);
}

export function leafTexture() {
  const c = canvas(128), g = c.getContext('2d'), r = rng(44);
  for (let i = 0; i < 55; i++) {
    g.fillStyle = `hsl(${80 + r() * 35},${40 + r() * 20}%,${22 + r() * 20}%)`;
    g.beginPath(); g.ellipse(20 + r() * 88, 20 + r() * 88, 12, 6, r() * 3.14, 0, 7); g.fill();
  }
  return canvasTexture(c);
}