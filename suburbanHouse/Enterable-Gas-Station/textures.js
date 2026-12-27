import * as THREE from 'three';

// ---------- seeded RNG so every load looks identical ----------
export function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cv = (w, h = w) => Object.assign(document.createElement('canvas'), { width: w, height: h });
const gray = v => `rgb(${v},${v},${v})`;

function grain(ctx, S, amt, rng) {
  const img = ctx.getImageData(0, 0, S, S), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const n = (rng() - 0.5) * amt;
    d[i] += n; d[i + 1] += n; d[i + 2] += n;
  }
  ctx.putImageData(img, 0, 0);
}

// Soft stains drawn with wrap-around so tiles stay seamless
function blotches(ctx, S, n, rgb, alpha, rMin, rMax, rng) {
  for (let i = 0; i < n; i++) {
    const x = rng() * S, y = rng() * S, r = rMin + rng() * (rMax - rMin);
    for (const ox of [-S, 0, S]) for (const oy of [-S, 0, S]) {
      const g = ctx.createRadialGradient(x + ox, y + oy, 0, x + ox, y + oy, r);
      g.addColorStop(0, `rgba(${rgb},${alpha})`); g.addColorStop(1, `rgba(${rgb},0)`);
      ctx.fillStyle = g; ctx.fillRect(x + ox - r, y + oy - r, r * 2, r * 2);
    }
  }
}

function normalFromHeight(canvas, strength) {
  const S = canvas.width;
  const src = canvas.getContext('2d').getImageData(0, 0, S, S).data;
  const out = cv(S), octx = out.getContext('2d'), img = octx.createImageData(S, S);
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
  octx.putImageData(img, 0, 0);
  return out;
}

function toTex(canvas, tile, srgb) {
  const t = new THREE.CanvasTexture(canvas);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile[0], 1 / tile[1]); // UVs are authored in metres
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Build a full PBR material: map, normalMap, roughnessMap, metalnessMap */
function pbr({ size = 512, tile = [2, 2], color, rough = 0.8, metal = 0, strength = 2, seed = 1 }, paint) {
  const rng = mulberry32(seed);
  const [c, h, r, m] = [cv(size), cv(size), cv(size), cv(size)];
  const [cx, hx, rx, mx] = [c, h, r, m].map(k => k.getContext('2d', { willReadFrequently: true }));
  const fill = (x, s) => { x.fillStyle = s; x.fillRect(0, 0, size, size); };
  fill(cx, color); fill(hx, gray(128)); fill(rx, gray(rough * 255 | 0)); fill(mx, gray(metal * 255 | 0));
  paint?.({ c: cx, h: hx, r: rx, m: mx, S: size, rng });
  return new THREE.MeshStandardMaterial({
    map: toTex(c, tile, true),
    normalMap: toTex(normalFromHeight(h, strength), tile),
    roughnessMap: toTex(r, tile),
    metalnessMap: toTex(m, tile),
    roughness: 1, metalness: 1
  });
}

// Grid of joints (tiles, panels, slabs)
function joints({ c, h, r, S }, nx, ny, w, color, depth = 60) {
  const line = (x, y, lw, lh) => {
    c.fillStyle = color; c.fillRect(x, y, lw, lh);
    h.fillStyle = gray(128 - depth); h.fillRect(x, y, lw, lh);
    r.fillStyle = gray(235); r.fillRect(x, y, lw, lh);
  };
  for (let i = 0; i < nx; i++) line(i * S / nx, 0, w, S);
  for (let j = 0; j < ny; j++) line(0, j * S / ny, S, w);
}

export function createTextureLibrary() {
  const stucco = (color, seed) => pbr({ size: 1024, color, rough: 0.92, seed, strength: 1.6 },
    ({ c, h, S, rng }) => {
      blotches(c, S, 60, '110,90,60', 0.05, 40, 180, rng);
      blotches(h, S, 9000, '255,255,255', 0.25, 2, 6, rng);
      blotches(h, S, 9000, '0,0,0', 0.2, 2, 5, rng);
      grain(c, S, 14, rng);
    });

  return {
    stucco: stucco('#d9cdb4', 2),
    stuccoTrim: stucco('#efe9dc', 3),
    interiorWall: stucco('#e8e6df', 4),
    asphalt: pbr({ size: 1024, tile: [6, 6], color: '#66686a', rough: 0.95, seed: 5, strength: 2.5 },
      ({ c, h, r, S, rng }) => {
        grain(c, S, 55, rng); grain(h, S, 90, rng);
        blotches(c, S, 45, '20,20,22', 0.16, 30, 150, rng);
        blotches(c, S, 30, '170,165,155', 0.07, 60, 200, rng);
        blotches(r, S, 12, '40,40,40', 0.35, 20, 60, rng); // oil sheen
        c.strokeStyle = 'rgba(30,30,30,.45)'; c.lineWidth = 1.5;
        for (let i = 0; i < 9; i++) {
          let x = rng() * S, y = rng() * S; c.beginPath(); c.moveTo(x, y);
          for (let k = 0; k < 12; k++) c.lineTo(x += rng() * 40 - 15, y += rng() * 40 - 20);
          c.stroke();
        }
      }),
    concrete: pbr({ size: 1024, tile: [3, 3], color: '#bdbab2', rough: 0.88, seed: 6 },
      p => {
        grain(p.c, p.S, 28, p.rng); grain(p.h, p.S, 30, p.rng);
        blotches(p.c, p.S, 50, '90,80,70', 0.08, 20, 140, p.rng);
        joints(p, 2, 2, 5, '#8d8a84');
      }),
    floorTile: pbr({ size: 1024, tile: [2.4, 2.4], color: '#d8d3c8', rough: 0.28, seed: 7 },
      p => {
        blotches(p.c, p.S, 300, '120,105,85', 0.09, 8, 50, p.rng);
        grain(p.c, p.S, 12, p.rng);
        blotches(p.r, p.S, 40, '200,200,200', 0.3, 30, 120, p.rng);
        joints(p, 4, 4, 4, '#9b968c', 40);
      }),
    ceiling: pbr({ tile: [1.2, 1.2], color: '#ecebe6', rough: 0.95, seed: 8 },
      p => { grain(p.c, p.S, 18, p.rng); grain(p.h, p.S, 70, p.rng); joints(p, 2, 2, 5, '#bcbcb6'); }),
    stone: pbr({ tile: [1.6, 0.8], color: '#8c7b66', rough: 0.85, seed: 9, strength: 3 },
      ({ c, h, S, rng }) => {
        const rows = 4, bw = S / 4;
        for (let j = 0; j < rows; j++) for (let i = -1; i < 5; i++) {
          const x = i * bw + (j % 2) * bw / 2, y = j * S / rows, s = 100 + rng() * 60;
          c.fillStyle = `rgb(${s + 20},${s},${s - 22})`; c.fillRect(x + 4, y + 4, bw - 8, S / rows - 8);
          h.fillStyle = gray(150 + rng() * 40 | 0); h.fillRect(x + 4, y + 4, bw - 8, S / rows - 8);
        }
        grain(c, S, 30, rng); grain(h, S, 50, rng);
      }),
    whitePanel: pbr({ tile: [2.5, 2.5], color: '#f1f0ec', rough: 0.35, metal: 0.25, seed: 10 },
      p => { blotches(p.c, p.S, 20, '120,110,95', 0.05, 30, 100, p.rng); joints(p, 1, 1, 4, '#b9b8b3'); }),
    canopyDeck: pbr({ tile: [2, 2], color: '#b9a88c', rough: 0.7, metal: 0.3, seed: 11 },
      p => {
        for (let x = 0; x < p.S; x += 32) {
          p.h.fillStyle = gray(180); p.h.fillRect(x, 0, 12, p.S);
          p.c.fillStyle = 'rgba(255,255,255,.14)'; p.c.fillRect(x, 0, 12, p.S);
        }
        blotches(p.c, p.S, 40, '80,60,40', 0.1, 20, 90, p.rng); grain(p.c, p.S, 14, p.rng);
      }),
    roofMembrane: pbr({ size: 1024, tile: [5, 5], color: '#a9a8a3', rough: 0.9, seed: 12 },
      p => {
        grain(p.c, p.S, 24, p.rng); grain(p.h, p.S, 30, p.rng);
        blotches(p.c, p.S, 40, '60,55,45', 0.12, 30, 160, p.rng);
        joints(p, 3, 1, 6, '#8e8d88', -30);
      }),
    steel: pbr({ tile: [1, 1], color: '#b8bcc0', rough: 0.38, metal: 0.9, seed: 13, strength: 0.6 },
      ({ c, h, r, S, rng }) => {
        for (let i = 0; i < 1400; i++) {
          const y = rng() * S, v = rng() * 255 | 0;
          c.fillStyle = `rgba(${v},${v},${v},.08)`; c.fillRect(0, y, S, 1);
          h.fillStyle = `rgba(${v},${v},${v},.15)`; h.fillRect(0, y, S, 1);
          r.fillStyle = `rgba(${v},${v},${v},.1)`; r.fillRect(0, y, S, 2);
        }
      }),
    rollDoor: pbr({ tile: [1, 0.4], color: '#c9ccce', rough: 0.45, metal: 0.7, seed: 14, strength: 4 },
      ({ h, c, S }) => {
        const g = h.createLinearGradient(0, 0, 0, S);
        g.addColorStop(0, gray(60)); g.addColorStop(0.5, gray(210)); g.addColorStop(1, gray(60));
        h.fillStyle = g; h.fillRect(0, 0, S, S);
        c.fillStyle = 'rgba(0,0,0,.3)'; c.fillRect(0, 0, S, 14);
      }),
    wood: pbr({ tile: [1.5, 1.5], color: '#8a5f3a', rough: 0.55, seed: 15 },
      ({ c, h, S, rng }) => {
        for (let i = 0; i < 500; i++) {
          const y = rng() * S, a = rng() * 0.2;
          c.fillStyle = `rgba(45,22,8,${a})`; c.fillRect(0, y, S, 1 + rng() * 4);
          h.fillStyle = `rgba(0,0,0,${a})`; h.fillRect(0, y, S, 2);
        }
        grain(c, S, 10, rng);
      })
  };
}

// ---------- signage ----------
export function signTexture(w, h, draw) {
  const c = cv(w, h); draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
  return t;
}

/** Stylised scallop-shell emblem centred at (x,y) with radius R */
export function drawShell(ctx, x, y, R) {
  ctx.save(); ctx.translate(x, y + R * 0.1);
  const pts = [];
  for (let i = 0; i <= 7; i++) {
    const a = Math.PI * (1.02 + 0.96 * i / 7);
    pts.push([Math.cos(a) * R, Math.sin(a) * R]);
  }
  ctx.beginPath();
  ctx.moveTo(-R * 0.45, R * 0.75); ctx.lineTo(-R * 0.48, R * 0.52); ctx.lineTo(...pts[0]);
  for (let i = 1; i <= 7; i++) {
    const a = Math.PI * (1.02 + 0.96 * (i - 0.5) / 7);
    ctx.quadraticCurveTo(Math.cos(a) * R * 1.13, Math.sin(a) * R * 1.13, ...pts[i]);
  }
  ctx.lineTo(R * 0.48, R * 0.52); ctx.lineTo(R * 0.45, R * 0.75); ctx.closePath();
  ctx.fillStyle = '#ffd200'; ctx.fill();
  ctx.lineJoin = 'round'; ctx.strokeStyle = '#d9141e'; ctx.lineWidth = R * 0.12; ctx.stroke();
  ctx.lineWidth = R * 0.07;
  for (let i = 1; i < 7; i++) {
    ctx.beginPath(); ctx.moveTo((i - 3.5) * R * 0.09, R * 0.55);
    ctx.lineTo(pts[i][0] * 0.82, pts[i][1] * 0.82); ctx.stroke();
  }
  ctx.restore();
}

export function textSign(text, bg, fg, w = 512, h = 128, font = 0.62) {
  return signTexture(w, h, ctx => {
    ctx.fillStyle = bg; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = fg; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `bold ${h * font}px Arial`;
    ctx.fillText(text, w / 2, h / 2 + 2, w * 0.94);
  });
}