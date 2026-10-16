// components/landing/agents/opsRoomStage.js
//
// The AI operations room on the landing page: one shared, futuristic
// workspace where every AakaarIO mascot (the same 3D characters as the
// sign-in page — components/mascots) works, walks and talks.
//
//   the room     dark glossy floor with a fine grid, panelled back wall,
//                ceiling light cones, drifting dust, an orange-lit command
//                ring in the middle
//   stations     a code desk with holographic monitors · a blueprint
//                holo-table · the deploy wall (a live pipeline that runs,
//                goes green and starts again) · server racks with a
//                terminal desk · a monitoring console with live charts ·
//                a coffee bar and a lounge bench
//   the team     each station has its specialist at work (typing,
//                reviewing the blueprint, watching the deploy, sipping
//                coffee over the dashboards); the robot makes the rounds
//                and checks in with each of them; the others carry tablets
//                between stations, get coffee, sit with a laptop, chat
//
// One WebGL renderer for the whole scene. It only renders while the section
// is on screen (setActive), steps its pixel ratio down if frames run long,
// and with reduced motion draws a single still frame of everyone at work.
//
// createOpsRoom(host, { reducedMotion }) → Promise<{ setActive, dispose }>

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createKit, Mascot, SPECIES } from '@/components/mascots/mascots';

const BG = '#0b0c0f';
const ORANGE = '#ff7a1a';
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (xs) => xs[Math.floor(Math.random() * xs.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// ── canvas textures ──────────────────────────────────────────────────────────
function canvasTex(w, h, draw) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d');
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const redraw = (...a) => {
    g.clearRect(0, 0, w, h);
    draw(g, w, h, ...a);
    tex.needsUpdate = true;
  };
  redraw();
  return { tex, redraw, canvas: c };
}
const MONO = '600 15px ui-monospace, "JetBrains Mono", Menlo, Consolas, monospace';
const SANS = '600 15px Inter, system-ui, -apple-system, "Segoe UI", sans-serif';

function radial(size, inner, outer) {
  return canvasTex(size, size, (g, w) => {
    const r = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    r.addColorStop(0, inner);
    r.addColorStop(1, outer);
    g.fillStyle = r;
    g.fillRect(0, 0, w, w);
  }).tex;
}

// Scrolling source code (the texture scrolls; the canvas is drawn once).
function codeTexture() {
  const LINES = [
    [['k', 'export default function '], ['f', 'Dashboard'], ['p', '() {']],
    [['p', '  const '], ['v', '{ data }'], ['p', ' = '], ['f', 'useQuery'], ['p', "('metrics');"]],
    [['p', '  return (']],
    [['t', '    <Layout '], ['a', 'title'], ['p', '='], ['s', '"Overview"'], ['t', '>']],
    [['t', '      <KpiGrid '], ['a', 'items'], ['p', '={data.kpis} '], ['t', '/>']],
    [['t', '      <RevenueChart '], ['a', 'range'], ['p', '='], ['s', '"30d"'], ['t', ' />']],
    [['t', '    </Layout>']],
    [['p', '  );']],
    [['p', '}']],
    [['c', '// api/orders.ts — Backend Agent']],
    [['k', 'router'], ['p', '.'], ['f', 'post'], ['p', "('/orders', "], ['f', 'auth'], ['p', ', async (req) => {']],
    [['p', '  const order = await '], ['v', 'db'], ['p', '.order.'], ['f', 'create'], ['p', '({ data: req.body });']],
    [['p', '  await '], ['f', 'notify'], ['p', "(order.userId, 'order.created');"]],
    [['k', '  return '], ['p', 'order;']],
    [['p', '});']],
    [['c', '// schema.prisma']],
    [['k', 'model '], ['f', 'Order '], ['p', '{']],
    [['p', '  id      '], ['v', 'String '], ['a', '@id @default(cuid())']],
    [['p', '  total   '], ['v', 'Decimal']],
    [['p', '  status  '], ['v', 'Status '], ['a', '@default(PENDING)']],
    [['p', '}']],
  ];
  const COL = { k: '#ff8a3d', f: '#ffd2a8', p: '#c9ccd4', v: '#9fb4ff', t: '#ff9d5c', a: '#e7b46a', s: '#b8e0a0', c: '#6b7080' };
  const t = canvasTex(512, 1024, (g, w, h) => {
    g.fillStyle = 'rgba(14,15,20,0.92)';
    g.fillRect(0, 0, w, h);
    g.font = MONO;
    let y = 26;
    let n = 1;
    while (y < h) {
      for (const line of LINES) {
        if (y > h) break;
        g.fillStyle = '#3d414d';
        g.fillText(String(n).padStart(3, ' '), 10, y);
        let x = 52;
        for (const [k, s] of line) {
          g.fillStyle = COL[k];
          g.fillText(s, x, y);
          x += g.measureText(s).width;
        }
        y += 24;
        n += 1;
      }
    }
  });
  t.tex.wrapS = THREE.RepeatWrapping;
  t.tex.wrapT = THREE.RepeatWrapping;
  t.tex.repeat.set(1, 0.42);
  return t.tex;
}

// Architecture blueprint: services joined by connectors, on a grid.
function blueprintTexture() {
  return canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = 'rgba(255,122,26,0.05)';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,170,110,0.12)';
    g.lineWidth = 1;
    for (let i = 0; i <= w; i += 32) {
      g.beginPath();
      g.moveTo(i, 0);
      g.lineTo(i, h);
      g.stroke();
      g.beginPath();
      g.moveTo(0, i);
      g.lineTo(w, i);
      g.stroke();
    }
    const boxes = [
      [196, 40, 120, 54, 'Web app'], [40, 180, 120, 54, 'Auth'], [196, 180, 120, 54, 'API'],
      [352, 180, 120, 54, 'Queue'], [118, 330, 120, 54, 'Database'], [274, 330, 120, 54, 'Storage'],
    ];
    g.strokeStyle = 'rgba(255,150,80,0.85)';
    g.lineWidth = 2;
    const link = (a, b) => {
      g.beginPath();
      g.moveTo(a[0] + a[2] / 2, a[1] + a[3]);
      g.bezierCurveTo(a[0] + a[2] / 2, (a[1] + a[3] + b[1]) / 2, b[0] + b[2] / 2, (a[1] + a[3] + b[1]) / 2, b[0] + b[2] / 2, b[1]);
      g.stroke();
    };
    link(boxes[0], boxes[2]);
    link(boxes[2], boxes[1]);
    link(boxes[2], boxes[3]);
    link(boxes[2], boxes[4]);
    link(boxes[2], boxes[5]);
    g.font = SANS;
    g.textAlign = 'center';
    for (const [x, y, bw, bh, label] of boxes) {
      g.fillStyle = 'rgba(255,122,26,0.12)';
      g.fillRect(x, y, bw, bh);
      g.strokeStyle = 'rgba(255,190,140,0.95)';
      g.strokeRect(x + 0.5, y + 0.5, bw, bh);
      g.fillStyle = '#ffe7d4';
      g.fillText(label, x + bw / 2, y + bh / 2 + 5);
    }
    g.textAlign = 'left';
  }).tex;
}

// The deploy wall: a pipeline that runs step by step, goes live, restarts.
const STEPS = ['Build', 'Test', 'Security', 'Deploy', 'Live'];
function deployScreen() {
  return canvasTex(1024, 384, (g, w, h, p = 0) => {
    g.fillStyle = 'rgba(12,13,17,0.94)';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(255,255,255,0.08)';
    g.strokeRect(1, 1, w - 2, h - 2);
    g.font = '600 20px ui-monospace, Menlo, Consolas, monospace';
    g.fillStyle = '#8a8f9c';
    g.fillText('production  ·  release #' + (1024 + Math.floor(p)), 36, 50);
    const live = p % 1 > 0.86;
    g.fillStyle = live ? '#4ade80' : '#ff9a4a';
    g.beginPath();
    g.arc(w - 210, 43, 7, 0, Math.PI * 2);
    g.fill();
    g.fillText(live ? 'all systems live' : 'deploying…', w - 192, 50);
    const f = p % 1;
    const n = STEPS.length;
    const x0 = 70;
    const x1 = w - 70;
    const y = 170;
    for (let i = 0; i < n; i += 1) {
      const x = x0 + ((x1 - x0) * i) / (n - 1);
      const done = f > (i + 1) / (n + 0.6);
      const active = !done && f > i / (n + 0.6);
      if (i < n - 1) {
        const xn = x0 + ((x1 - x0) * (i + 1)) / (n - 1);
        g.strokeStyle = done ? 'rgba(255,140,60,0.85)' : 'rgba(255,255,255,0.12)';
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(x + 26, y);
        g.lineTo(xn - 26, y);
        g.stroke();
      }
      g.fillStyle = done ? (i === n - 1 ? '#22c55e' : '#ff7a1a') : active ? 'rgba(255,122,26,0.25)' : 'rgba(255,255,255,0.06)';
      g.beginPath();
      g.arc(x, y, 24, 0, Math.PI * 2);
      g.fill();
      g.strokeStyle = active ? '#ff9a4a' : 'rgba(255,255,255,0.15)';
      g.lineWidth = 2;
      g.stroke();
      if (done) {
        g.strokeStyle = '#0b0c0f';
        g.lineWidth = 4;
        g.beginPath();
        g.moveTo(x - 10, y);
        g.lineTo(x - 2, y + 8);
        g.lineTo(x + 11, y - 8);
        g.stroke();
      }
      g.font = SANS;
      g.textAlign = 'center';
      g.fillStyle = done || active ? '#f1f2f5' : '#6b7080';
      g.fillText(STEPS[i], x, y + 58);
      g.textAlign = 'left';
    }
    // progress bar + a log line
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(36, 292, w - 72, 8);
    g.fillStyle = live ? '#22c55e' : '#ff7a1a';
    g.fillRect(36, 292, (w - 72) * Math.min(1, f / 0.86), 8);
    g.font = '500 17px ui-monospace, Menlo, Consolas, monospace';
    g.fillStyle = '#6b7080';
    const logs = ['› compiling 128 modules', '› 342 tests passed', '› no secrets found', '› routing traffic to v' + (1024 + Math.floor(p)), '› health checks green'];
    g.fillText(logs[Math.min(logs.length - 1, Math.floor(f * logs.length))], 36, 336);
  });
}

// Monitoring dashboards: a live line chart, bars and a big number.
function dashboardScreen(kind) {
  const series = Array.from({ length: 40 }, (_, i) => 0.5 + Math.sin(i / 4) * 0.18 + Math.random() * 0.1);
  const t = canvasTex(512, 320, (g, w, h) => {
    g.fillStyle = 'rgba(12,13,17,0.94)';
    g.fillRect(0, 0, w, h);
    g.font = '600 16px Inter, system-ui, sans-serif';
    g.fillStyle = '#8a8f9c';
    g.fillText(kind === 'latency' ? 'p95 latency' : kind === 'traffic' ? 'requests / min' : 'uptime', 22, 34);
    if (kind === 'uptime') {
      g.font = '700 64px Inter, system-ui, sans-serif';
      g.fillStyle = '#f1f2f5';
      g.fillText('99.98%', 22, 130);
      for (let i = 0; i < 30; i += 1) {
        g.fillStyle = i === 22 ? '#ff9a4a' : 'rgba(74,222,128,0.8)';
        g.fillRect(22 + i * 15.5, 190, 11, 60);
      }
      return;
    }
    // grid
    g.strokeStyle = 'rgba(255,255,255,0.06)';
    for (let y = 80; y < h; y += 50) {
      g.beginPath();
      g.moveTo(22, y);
      g.lineTo(w - 22, y);
      g.stroke();
    }
    const plot = () => {
      g.beginPath();
      series.forEach((v, i) => {
        const x = 22 + ((w - 44) * i) / (series.length - 1);
        const y = h - 30 - v * (h - 110);
        if (i) g.lineTo(x, y);
        else g.moveTo(x, y);
      });
    };
    plot();
    g.lineTo(w - 22, h - 30);
    g.lineTo(22, h - 30);
    g.closePath();
    const fill = g.createLinearGradient(0, 80, 0, h);
    fill.addColorStop(0, kind === 'traffic' ? 'rgba(255,122,26,0.35)' : 'rgba(255,200,150,0.22)');
    fill.addColorStop(1, 'rgba(255,122,26,0)');
    g.fillStyle = fill;
    g.fill();
    plot();
    g.strokeStyle = kind === 'traffic' ? '#ff8a3d' : '#ffd2a8';
    g.lineWidth = 3;
    g.stroke();
  });
  return {
    tex: t.tex,
    tick() {
      series.shift();
      const last = series[series.length - 1];
      series.push(clamp(last + rand(-0.09, 0.09), 0.18, 0.92));
      t.redraw();
    },
  };
}

// Server rack fronts: rows of status lights that flicker.
function rackScreen() {
  const t = canvasTex(128, 512, (g, w, h) => {
    g.fillStyle = '#0d0e12';
    g.fillRect(0, 0, w, h);
    for (let row = 0; row < 14; row += 1) {
      const y = 14 + row * 35;
      g.fillStyle = '#16171d';
      g.fillRect(8, y, w - 16, 28);
      for (let i = 0; i < 4; i += 1) {
        const on = Math.random() > 0.35;
        g.fillStyle = on ? (Math.random() > 0.85 ? '#ff9a4a' : '#4ade80') : '#22252d';
        g.fillRect(16 + i * 12, y + 11, 6, 6);
      }
      g.fillStyle = '#23262f';
      g.fillRect(70, y + 9, 46, 10);
    }
  });
  return t;
}

// A vertical gradient (for light cones and screen glows).
function vGradient(top, bottom) {
  return canvasTex(4, 256, (g, w, h) => {
    const l = g.createLinearGradient(0, 0, 0, h);
    l.addColorStop(0, top);
    l.addColorStop(1, bottom);
    g.fillStyle = l;
    g.fillRect(0, 0, w, h);
  }).tex;
}

// The floor's fine grid.
function floorTexture() {
  const t = canvasTex(256, 256, (g, w) => {
    g.fillStyle = '#0d0e12';
    g.fillRect(0, 0, w, w);
    g.strokeStyle = 'rgba(255,255,255,0.055)';
    g.lineWidth = 2;
    g.strokeRect(0, 0, w, w);
    g.strokeStyle = 'rgba(255,255,255,0.025)';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(w / 2, 0);
    g.lineTo(w / 2, w);
    g.moveTo(0, w / 2);
    g.lineTo(w, w / 2);
    g.stroke();
  });
  t.tex.wrapS = THREE.RepeatWrapping;
  t.tex.wrapT = THREE.RepeatWrapping;
  t.tex.repeat.set(20, 14);
  return t.tex;
}

function wallTexture() {
  const t = canvasTex(256, 256, (g, w) => {
    g.fillStyle = '#101116';
    g.fillRect(0, 0, w, w);
    g.fillStyle = '#0c0d11';
    g.fillRect(0, 0, 4, w);
    g.fillStyle = 'rgba(255,255,255,0.025)';
    g.fillRect(4, 0, 1, w);
  });
  t.tex.wrapS = THREE.RepeatWrapping;
  t.tex.repeat.set(14, 1);
  return t.tex;
}

// ── the room ─────────────────────────────────────────────────────────────────
export async function createOpsRoom(host, { reducedMotion = false } = {}) {
  const small = host.clientWidth < 700;
  let dpr = Math.min(window.devicePixelRatio || 1, small ? 1.25 : 1.5);
  const renderer = new THREE.WebGLRenderer({ antialias: !small, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(dpr);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.setClearColor(BG, 1);
  const canvas = renderer.domElement;
  canvas.style.cssText = 'display:block;width:100%;height:100%';
  canvas.setAttribute('aria-hidden', 'true');
  host.appendChild(canvas);

  const scene = new THREE.Scene();
  scene.fog = new THREE.Fog(BG, 20, 44);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  scene.environment = envTex;
  scene.environmentIntensity = 0.32;

  // Lighting as for the sign-in mascots: a warm key, orange rims.
  scene.add(new THREE.HemisphereLight('#fff1e2', '#140904', 0.75));
  const key = new THREE.DirectionalLight('#fff0df', 1.7);
  key.position.set(4, 9, 12);
  scene.add(key);
  const rimL = new THREE.DirectionalLight(ORANGE, 2.0);
  rimL.position.set(-9, 6, -8);
  scene.add(rimL);
  const rimR = new THREE.DirectionalLight('#ff8a2a', 1.6);
  rimR.position.set(9, 5, -7);
  scene.add(rimR);

  const camera = new THREE.PerspectiveCamera(30, 2, 0.1, 80);
  const disposables = [];
  const keep = (x) => {
    disposables.push(x);
    return x;
  };

  // materials
  const mDesk = keep(new THREE.MeshStandardMaterial({ color: '#17181e', roughness: 0.42, metalness: 0.55 }));
  const mDeskTop = keep(new THREE.MeshStandardMaterial({ color: '#1d1f26', roughness: 0.3, metalness: 0.6 }));
  // smoked glass for desk tops: the team stays visible behind and under them
  const mGlass = keep(new THREE.MeshStandardMaterial({ color: '#2a2c35', roughness: 0.15, metalness: 0.4, transparent: true, opacity: 0.5, depthWrite: false }));
  const mDark = keep(new THREE.MeshStandardMaterial({ color: '#0f1014', roughness: 0.6, metalness: 0.3 }));
  const mEdge = keep(new THREE.MeshBasicMaterial({ color: '#ff8a3d' }));
  const mEdgeSoft = keep(new THREE.MeshBasicMaterial({ color: '#ff8a3d', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false }));
  const holo = (map, opacity = 0.95) => keep(new THREE.MeshBasicMaterial({ map, transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  const screen = (map) => keep(new THREE.MeshBasicMaterial({ map, toneMapped: false }));

  const box = (w, h, d) => keep(new THREE.BoxGeometry(w, h, d));
  const plane = (w, h) => keep(new THREE.PlaneGeometry(w, h));
  const add = (parent, geo, mat, [x, y, z] = [0, 0, 0], r = [0, 0, 0]) => {
    const m = new THREE.Mesh(geo, mat);
    m.position.set(x, y, z);
    m.rotation.set(...r);
    parent.add(m);
    return m;
  };

  const glowTex = keep(radial(128, 'rgba(255,140,60,0.55)', 'rgba(255,122,26,0)'));
  const whiteGlow = keep(radial(128, 'rgba(255,240,225,0.35)', 'rgba(255,230,210,0)'));
  const shadowTex = keep(radial(128, 'rgba(0,0,0,0.75)', 'rgba(0,0,0,0)'));
  const beamTex = keep(vGradient('rgba(255,236,215,0.55)', 'rgba(255,236,215,0)'));
  const glowSprite = (map, scale, pos, opacity = 1) => {
    const s = new THREE.Sprite(keep(new THREE.SpriteMaterial({ map, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, opacity })));
    s.scale.set(scale[0], scale[1], 1);
    s.position.set(...pos);
    scene.add(s);
    return s;
  };

  // floor, wall
  const floorTex = keep(floorTexture());
  const floor = add(scene, plane(60, 40), keep(new THREE.MeshStandardMaterial({ map: floorTex, color: '#ffffff', roughness: 0.32, metalness: 0.55 })), [0, 0, -4], [-Math.PI / 2, 0, 0]);
  floor.renderOrder = -2;
  const wallTex = keep(wallTexture());
  add(scene, plane(60, 13), keep(new THREE.MeshStandardMaterial({ map: wallTex, roughness: 0.7, metalness: 0.2 })), [0, 6.5, -8.2]);
  add(scene, box(60, 0.05, 0.05), mEdge, [0, 7.4, -8.15]); // accent strip
  add(scene, box(60, 0.22, 0.02), mEdgeSoft, [0, 7.4, -8.1]);
  add(scene, box(60, 0.4, 0.4), mDark, [0, 0.2, -8.1]); // skirting

  // ceiling light beams over the room
  const beams = [];
  const beamGeo = keep(new THREE.CylinderGeometry(0.25, 2.6, 9, 24, 1, true));
  const beamMat = keep(new THREE.MeshBasicMaterial({ map: beamTex, transparent: true, opacity: 0.06, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false }));
  const beam = (x, z) => {
    const b = add(scene, beamGeo, beamMat, [x, 4.5, z]);
    beams.push(b);
    add(scene, box(1.2, 0.06, 0.35), keep(new THREE.MeshBasicMaterial({ color: '#fff3e6', toneMapped: false })), [x, 9.02, z]);
    const pool = add(scene, plane(5.5, 5.5), keep(new THREE.MeshBasicMaterial({ map: whiteGlow, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })), [x, 0.012, z], [-Math.PI / 2, 0, 0]);
    pool.renderOrder = -1;
  };

  // drifting dust
  const DUST = small ? 90 : 180;
  const dustPos = new Float32Array(DUST * 3);
  for (let i = 0; i < DUST; i += 1) {
    dustPos[i * 3] = rand(-13, 13);
    dustPos[i * 3 + 1] = rand(0.3, 8);
    dustPos[i * 3 + 2] = rand(-7.5, 5);
  }
  const dustGeo = keep(new THREE.BufferGeometry());
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  const dust = new THREE.Points(dustGeo, keep(new THREE.PointsMaterial({ map: glowTex, size: 0.09, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, sizeAttenuation: true })));
  scene.add(dust);

  // live screens
  const codeTex = keep(codeTexture());
  const codeTex2 = keep(codeTexture());
  codeTex2.offset.y = 0.37;
  const blueTex = keep(blueprintTexture());
  const deploy = deployScreen();
  keep(deploy.tex);
  const dashes = ['traffic', 'uptime', 'latency'].map((k) => dashboardScreen(k));
  dashes.forEach((d) => keep(d.tex));
  const racks = [rackScreen(), rackScreen()];
  racks.forEach((r) => keep(r.tex));

  // ── stations (positions are set per layout in place()) ──────────────────
  const stations = {};
  // An open standing desk: smoked-glass top on slim legs, an orange front edge.
  const DESK_H = 0.78;
  const desk = (g, w, d, z = 0) => {
    add(g, box(w, 0.05, d), mGlass, [0, DESK_H, z]);
    add(g, box(w, 0.025, 0.025), mEdge, [0, DESK_H - 0.03, z + d / 2]);
    for (const sx of [-1, 1]) {
      add(g, box(0.05, DESK_H, 0.05), mDesk, [sx * (w / 2 - 0.12), DESK_H / 2, z + d / 2 - 0.12]);
      add(g, box(0.05, DESK_H, 0.05), mDesk, [sx * (w / 2 - 0.12), DESK_H / 2, z - d / 2 + 0.12]);
    }
  };

  // code desk: holographic monitors either side of the coder's face
  {
    const g = new THREE.Group();
    desk(g, 3.2, 1.1);
    add(g, plane(1.1, 0.34), holo(codeTex2, 0.5), [0, 0.81, 0.15], [-Math.PI / 2, 0, 0]); // light keyboard
    const l = add(g, plane(1.25, 0.82), holo(codeTex), [-1.1, 1.75, 0.35], [0, 0.42, 0]);
    const r = add(g, plane(1.25, 0.82), holo(codeTex2), [1.1, 1.75, 0.35], [0, -0.42, 0]);
    add(g, box(0.035, 0.55, 0.035), mDesk, [-1.1, 1.08, 0.3]);
    add(g, box(0.035, 0.55, 0.035), mDesk, [1.1, 1.08, 0.3]);
    stations.code = { group: g, panels: [l, r], work: [0, -0.75], face: 0 };
    scene.add(g);
  }
  // server racks + terminal desk
  {
    const g = new THREE.Group();
    for (const [i, x] of [-1.6, 1.6].entries()) {
      add(g, box(1.3, 3.6, 1.0), mDark, [x, 1.8, -1.8]);
      add(g, plane(1.05, 3.3), screen(racks[i].tex), [x, 1.8, -1.29]);
      add(g, box(0.03, 3.6, 0.03), mEdge, [x - 0.66, 1.8, -1.29]);
    }
    desk(g, 2.4, 1.0, 0.2);
    const term = add(g, plane(1.5, 0.62), holo(codeTex, 0.85), [1.0, 1.7, 0.45], [0, -0.5, 0]);
    stations.server = { group: g, panels: [term], work: [0, -0.5], face: 0 };
    scene.add(g);
  }
  // blueprint holo-table
  {
    const g = new THREE.Group();
    add(g, keep(new THREE.CylinderGeometry(1.25, 1.35, 0.12, 40)), mDeskTop, [0, 0.78, 0]);
    add(g, keep(new THREE.CylinderGeometry(0.22, 0.45, 0.74, 24)), mDesk, [0, 0.37, 0]);
    add(g, keep(new THREE.TorusGeometry(1.27, 0.018, 8, 64)), mEdge, [0, 0.84, 0], [Math.PI / 2, 0, 0]);
    add(g, keep(new THREE.CircleGeometry(1.15, 48)), holo(blueTex, 0.8), [0, 0.86, 0], [-Math.PI / 2, 0, 0]);
    const panel = add(g, plane(1.7, 1.7), holo(blueTex, 0.5), [0, 2.25, -0.35]);
    const glow = add(g, plane(2.6, 2.6), keep(new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.6, depthWrite: false, blending: THREE.AdditiveBlending })), [0, 0.87, 0], [-Math.PI / 2, 0, 0]);
    stations.blueprint = { group: g, panels: [panel], glow, work: [0.15, -1.35], face: 0 };
    scene.add(g);
  }
  // monitoring console: three screens in an arc
  {
    const g = new THREE.Group();
    desk(g, 3.4, 1.1);
    const panels = [-1, 0, 1].map((i) => add(g, plane(1.15, 0.72), holo(dashes[i + 1].tex, 0.95), [i * 1.18, i === 0 ? 2.55 : 1.85, 0.3 - Math.abs(i) * 0.12], [0, -i * 0.38, 0]));
    stations.monitor = { group: g, panels, work: [0, -0.8], face: 0 };
    scene.add(g);
  }
  // deploy wall (on the back wall) + a low console in front of it
  {
    const g = new THREE.Group();
    add(g, box(8.6, 3.4, 0.12), mDark, [0, 3.9, 0]);
    const wall = add(g, plane(8.3, 3.11), screen(deploy.tex), [0, 3.9, 0.07]);
    add(g, box(8.6, 0.03, 0.03), mEdge, [0, 2.18, 0.08]);
    const glow = add(g, plane(12, 6), keep(new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending })), [0, 3.9, 0.02]);
    stations.deploy = { group: g, panels: [wall], glow, work: [0.9, 2.6], face: Math.PI };
    scene.add(g);
  }
  // command ring in the middle of the room
  {
    const g = new THREE.Group();
    add(g, keep(new THREE.CylinderGeometry(1.5, 1.6, 0.08, 48)), mDeskTop, [0, 0.04, 0]);
    add(g, keep(new THREE.TorusGeometry(1.42, 0.03, 8, 72)), mEdge, [0, 0.09, 0], [Math.PI / 2, 0, 0]);
    const ring = add(g, keep(new THREE.RingGeometry(1.0, 1.3, 64, 1, 0, Math.PI * 1.4)), keep(new THREE.MeshBasicMaterial({ color: '#ff8a3d', transparent: true, opacity: 0.45, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false })), [0, 0.1, 0], [-Math.PI / 2, 0, 0]);
    add(g, plane(4.6, 4.6), keep(new THREE.MeshBasicMaterial({ map: glowTex, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending })), [0, 0.11, 0], [-Math.PI / 2, 0, 0]);
    stations.ring = { group: g, ring, work: [0, 0], face: 0 };
    scene.add(g);
  }
  // coffee bar
  {
    const g = new THREE.Group();
    add(g, box(2.2, 1.05, 0.8), mDesk, [0, 0.525, 0]);
    add(g, box(2.3, 0.07, 0.9), mDeskTop, [0, 1.08, 0]);
    add(g, box(2.2, 0.03, 0.03), mEdge, [0, 0.98, 0.42]);
    add(g, box(0.45, 0.55, 0.4), mDark, [-0.6, 1.39, -0.1]); // machine
    add(g, box(0.18, 0.05, 0.02), mEdge, [-0.6, 1.5, 0.11]);
    stations.coffee = { group: g, work: [0, 0.95], face: Math.PI };
    scene.add(g);
  }
  // lounge bench
  {
    const g = new THREE.Group();
    add(g, box(2.8, 0.34, 0.8), mDesk, [0, 0.17, 0]);
    add(g, box(2.9, 0.1, 0.85), keep(new THREE.MeshStandardMaterial({ color: '#24252c', roughness: 0.85 })), [0, 0.39, 0]);
    add(g, box(2.8, 0.025, 0.025), mEdge, [0, 0.1, 0.41]);
    stations.bench = { group: g, seats: [[-0.8, 0.05], [0.8, 0.05]], seatH: 0.44, work: [0, 0.9], face: 0 };
    scene.add(g);
  }
  // floating code panels high in the room
  const floaters = [
    { pos: [-10.5, 4.3, -5.5], rot: 0.5, tex: codeTex },
    { pos: [10.8, 4.6, -5.2], rot: -0.5, tex: codeTex2 },
    { pos: [-3.2, 5.6, -6.8], rot: 0.12, tex: blueTex },
  ].map((f) => {
    const m = add(scene, plane(2.2, 1.4), holo(f.tex, 0.42), f.pos, [0, f.rot, 0]);
    m.userData.base = f.pos[1];
    return m;
  });

  // ── layout: wide rooms spread the stations; narrow ones pull them in ──
  // (x, z) per station; `s` squeezes x and nudges depth on narrow screens.
  const LAYOUT = {
    code: [-4.9, -4.4, 0.3],
    server: [5.0, -4.5, -0.3],
    blueprint: [-6.2, 0.1, 0],
    monitor: [6.1, -0.1, -0.28],
    deploy: [0, -8.05, 0],
    ring: [0, -1.4, 0],
    coffee: [-8.2, -6.5, 0.3],
    bench: [2.4, 2.3, 0],
  };
  const BEAMS = [[-4.9, -3.7], [5.0, -3.8], [-6.2, 0.1], [6.1, -0.1], [0, -1.4]];
  let squeeze = 1;
  const posOf = (id) => {
    const [x, z, yaw] = LAYOUT[id];
    const narrow = squeeze < 1;
    return { x: x * squeeze, z: narrow && id !== 'deploy' ? z * (0.86 + 0.14 * squeeze) : z, yaw };
  };
  const toWorld = (id, [lx, lz]) => {
    const st = stations[id];
    const v = new THREE.Vector3(lx, 0, lz).applyEuler(st.group.rotation).add(st.group.position);
    return [v.x, v.z];
  };
  const place = () => {
    for (const id of Object.keys(stations)) {
      const p = posOf(id);
      const st = stations[id];
      st.group.position.set(p.x, 0, p.z);
      st.group.rotation.y = p.yaw;
      const fs = clamp(0.62 + squeeze * 0.38, 0.75, 1);
      st.group.scale.setScalar(id === 'deploy' ? clamp(squeeze * 1.15, 0.62, 1) : fs);
    }
  };
  place();
  BEAMS.forEach(([x, z]) => beam(x, z));

  // ── the team ──────────────────────────────────────────────────────────────
  const logoTex = await new THREE.TextureLoader().loadAsync('/assets/aakaar-mark.png').catch(() => null);
  if (logoTex) logoTex.colorSpace = THREE.SRGBColorSpace;
  const kit = createKit(logoTex);
  const shadowGeo = keep(new THREE.PlaneGeometry(1.1, 0.7));
  const team = SPECIES.map((spec, i) => {
    const m = new Mascot(spec, kit, i);
    m.groundFn = () => ({ y: 0, tx: 0, tz: 0 });
    const sh = new THREE.Mesh(shadowGeo, keep(new THREE.MeshBasicMaterial({ map: shadowTex, transparent: true, depthWrite: false, opacity: 0.55 })));
    sh.rotation.x = -Math.PI / 2;
    sh.renderOrder = -1;
    m.shadow = sh;
    scene.add(sh);
    scene.add(m.root);
    return m;
  });
  const byId = Object.fromEntries(team.map((m) => [m.spec.id, m]));

  // Who works where. The rest roam.
  const POSTS = { fox: 'code', bear: 'server', panda: 'blueprint', cat: 'monitor', penguin: 'deploy' };
  const ROVERS = ['duck', 'bunny', 'dino', 'husky'].filter((id) => byId[id]);
  const workSpot = (id) => toWorld(id, stations[id].work);
  const faceOf = (id) => stations[id].group.rotation.y + stations[id].face;

  // per-mascot state
  const brain = new Map();
  const go = (m, [x, z], then) => {
    const b = brain.get(m);
    b.mode = 'walk';
    b.dest = [x, z];
    b.then = then;
    m.t.x = x;
    m.t.z = z;
    m.t.sit = 0;
    m.prop = b.carry || 'none';
  };
  const setTask = (m, mode, dur, extra = {}) => {
    const b = brain.get(m);
    Object.assign(b, { mode, t: 0, dur, ...extra });
  };
  const neutral = (m) => {
    m.t.armL = [0.3, 0.05];
    m.t.armR = [0.3, 0.05];
    m.t.headPitch = 0;
    m.t.headTilt = 0;
    m.t.headYaw = 0;
    m.t.lean = 0;
    m.wave = 0;
    m.talk = 0;
    m.nod = 0;
    m.happy = 0;
    m.t.mouth = 0;
  };
  team.forEach((m) => brain.set(m, { mode: 'idle', t: 0, dur: 0, carry: null }));

  // start positions: workers at their posts, the robot on the ring, rovers spread out
  const spawn = () => {
    for (const [id, post] of Object.entries(POSTS)) {
      const m = byId[id];
      if (!m) continue;
      const [x, z] = workSpot(post);
      m.place(x, z);
      m.t.yaw = m.c.yaw = faceOf(post);
      setTask(m, 'work', rand(14, 26), { post });
    }
    const boss = byId.robot;
    if (boss) {
      const [x, z] = toWorld('ring', [0, 0]);
      boss.place(x, z);
      setTask(boss, 'oversee', rand(5, 8));
    }
    const starts = [toWorld('bench', [-0.85, 0.9]), toWorld('coffee', [0.4, 1.0]), toWorld('ring', [-2.6, 1.1]), toWorld('ring', [2.8, 0.6])];
    ROVERS.forEach((id, i) => {
      const m = byId[id];
      m.place(...starts[i % starts.length]);
      m.t.yaw = m.c.yaw = rand(-0.4, 0.4);
      setTask(m, 'idle', rand(0.5, 3));
    });
  };
  spawn();

  // Rover choices: carry a tablet to a station, coffee, the bench, a chat.
  const roverNext = (m) => {
    const b = brain.get(m);
    neutral(m);
    m.elev = 0;
    b.carry = null;
    const r = Math.random();
    if (r < 0.32) {
      // the station with the fewest visitors (no crowding round one desk)
      const busy = (p) => team.filter((o) => o !== m && ['show', 'checkin'].includes(brain.get(o).mode) && brain.get(o).post === p).length
        + team.filter((o) => o !== m && brain.get(o).mode === 'walk' && brain.get(o).post === p).length;
      const posts = Object.values(POSTS).filter((p) => p !== 'deploy').sort((a, c) => busy(a) - busy(c) || Math.random() - 0.5);
      const post = posts[0];
      const [wx, wz] = workSpot(post);
      const side = wx > 0 ? -1 : 1; // the open-room side of the station
      b.carry = 'tablet';
      b.post = post;
      go(m, [wx + side * 1.75 * squeeze ** 0.5, wz + 0.15], () => setTask(m, 'show', rand(3.5, 5.5), { post })); // beside, not in front
    } else if (r < 0.52) {
      const [x, z] = toWorld('coffee', [rand(-0.6, 0.6), 0.95]);
      go(m, [x, z], () => setTask(m, 'coffee', rand(5, 8)));
    } else if (r < 0.74) {
      const seats = stations.bench.seats.map((s) => toWorld('bench', s));
      const free = seats.filter(([sx, sz]) => !team.some((o) => o !== m && Math.hypot(o.c.x - sx, o.c.z - sz) < 0.6));
      if (!free.length) return setTask(m, 'idle', rand(1, 2));
      const seat = pick(free);
      go(m, [seat[0], seat[1] + 0.75], () => setTask(m, 'sit', rand(9, 15), { seat }));
    } else if (r < 0.9) {
      const other = pick(ROVERS.map((id) => byId[id]).filter((o) => o !== m && brain.get(o).mode === 'idle'));
      if (!other) return setTask(m, 'idle', rand(1, 2.5));
      const mx = clamp((m.c.x + other.c.x) / 2, -3.2 * squeeze, 3.2 * squeeze);
      const mz = clamp((m.c.z + other.c.z) / 2, -2.8, 1.2);
      go(m, [mx - 0.6, mz], () => setTask(m, 'chat', rand(4, 6), { with: other }));
      go(other, [mx + 0.6, mz], () => setTask(other, 'chat', rand(4, 6), { with: m }));
    } else {
      const x = rand(-3.6, 3.6) * squeeze;
      const z = rand(-2.8, 1.4);
      go(m, [x, z], () => setTask(m, 'look', rand(2.5, 4.5)));
    }
    return undefined;
  };

  // The robot's rounds: visit each station, check in, go back to the ring.
  const ROUNDS = ['code', 'blueprint', 'deploy', 'server', 'monitor'];
  let roundIx = 0;
  const bossNext = (m) => {
    const b = brain.get(m);
    neutral(m);
    if (b.mode === 'oversee' || Math.random() < 0.75) {
      const post = ROUNDS[roundIx++ % ROUNDS.length];
      const [wx, wz] = workSpot(post);
      const side = wx > 0 ? -1 : 1;
      const spot = post === 'deploy' ? [wx - 1.6, wz + 0.4] : [wx + side * 1.75 * squeeze ** 0.5, wz + 0.1];
      go(m, spot, () => setTask(m, 'checkin', rand(4.5, 6.5), { post }));
    } else {
      go(m, toWorld('ring', [0, 0]), () => setTask(m, 'oversee', rand(5, 8)));
    }
  };

  // Workers sometimes stretch their legs: a coffee, then back to the post.
  const workerNext = (m) => {
    const b = brain.get(m);
    neutral(m);
    if (Math.random() < 0.35) {
      const [x, z] = toWorld('coffee', [rand(-0.7, 0.7), 0.95]);
      b.carry = null;
      go(m, [x, z], () => setTask(m, 'coffee', rand(4, 6), { back: b.post }));
    } else {
      setTask(m, 'work', rand(14, 26), { post: b.post });
    }
  };

  const typing = (m, t) => {
    const burst = Math.sin(t * 2.7) > -0.4;
    m.t.armL = [0.95 + (burst ? Math.max(0, Math.sin(t * 19)) * 0.07 : 0), -0.27];
    m.t.armR = [0.95 + (burst ? Math.max(0, Math.sin(t * 23 + 1.3)) * 0.07 : 0), -0.27];
    const glance = t % 7 > 5.6;
    m.t.headPitch = glance ? -0.12 : 0.24;
    m.t.headYaw = glance ? Math.sin(t) * 0.4 : Math.sin(t * 0.6) * 0.12;
    m.t.eyeY = glance ? 0.2 : -0.3;
    m.t.eyeX = ((t * 0.9) % 1) * 0.6 - 0.3;
    m.setExpression(glance ? 'happy' : 'smile');
  };

  let deployPhase = 0; // the pipeline position (0..1 per release)
  let deployLive = false;

  const workPose = (m, b, t, dt) => {
    switch (b.post) {
      case 'code':
      case 'server':
        typing(m, t + m.index);
        break;
      case 'blueprint': {
        const phase = Math.floor(t / 3.2) % 3;
        if (phase === 1) {
          m.t.armR = [1.55, -0.15]; // pointing into the plan
          m.t.armL = [0.4, 0.05];
          m.t.headPitch = 0.38;
        } else if (phase === 2) {
          m.t.armR = [2.05, -0.55]; // paw on chin
          m.t.armL = [0.9, -0.25];
          m.t.headPitch = 0.22;
          m.t.headTilt = 0.14;
        } else {
          m.t.armL = [0.85, -0.2];
          m.t.armR = [0.85, -0.2];
          m.t.headPitch = 0.42;
          m.t.headTilt = 0;
        }
        m.t.headYaw = Math.sin(t * 0.5) * 0.25;
        m.setExpression(phase === 2 ? 'smile' : 'happy');
        break;
      }
      case 'monitor': {
        m.prop = 'coffee';
        const sip = t % 6 > 4.6;
        m.t.armR = sip ? [2.25, -0.55] : [1.25, -0.25];
        m.t.armL = [0.85, -0.25];
        m.t.headPitch = sip ? -0.1 : 0.05;
        m.t.headYaw = sip ? 0 : Math.sin(t * 0.45) * 0.45; // scanning the screens
        m.setExpression(sip ? 'laugh' : 'smile');
        break;
      }
      case 'deploy': {
        // watching the wall; cheering when the release goes live
        if (deployLive) {
          m.t.armL = [2.85, 0.35];
          m.t.armR = [2.85, 0.35];
          m.t.yaw = faceOf('deploy') + Math.PI; // turn round to celebrate
          m.t.hop = Math.max(0, Math.sin(t * 8)) * 0.18;
          m.setExpression('laugh');
          m.happy = 1;
        } else {
          m.t.yaw = faceOf('deploy');
          m.t.hop = 0;
          m.happy = 0;
          const point = t % 5 > 3.4;
          m.t.armR = point ? [2.2, 0.15] : [0.35, 0.05];
          m.t.armL = [0.35, 0.05];
          m.t.headPitch = -0.38;
          m.t.headYaw = Math.sin(t * 0.4) * 0.3;
          m.setExpression('smile');
        }
        break;
      }
      default:
        break;
    }
    // anyone dropping by gets a look and a nod
    const visitor = team.find((o) => o !== m && ['checkin', 'show'].includes(brain.get(o).mode) && brain.get(o).post === b.post);
    if (visitor && b.post !== 'deploy') {
      m.lookAt(new THREE.Vector3(visitor.c.x, 1.6, visitor.c.z));
      m.nod = 0.5;
      m.talk = Math.sin(t * 2) > 0 ? 0.6 : 0;
    } else {
      m.nod = 0;
      m.talk = 0;
    }
    void dt;
  };

  const think = (m, b, dt) => {
    b.t += dt;
    const t = b.t;
    switch (b.mode) {
      case 'walk': {
        const [x, z] = b.dest;
        if (b.carry === 'tablet') {
          m.prop = 'tablet';
          m.t.armL = [1.0, -0.3];
          m.t.armR = [1.0, -0.3];
        } else if (b.carry === 'coffee') {
          m.prop = 'coffee';
          m.t.armR = [1.25, -0.25];
        }
        if (Math.hypot(m.c.x - x, m.c.z - z) < 0.12 && m.speed < 0.15) {
          const then = b.then;
          b.then = null;
          b.mode = 'idle';
          b.t = 0;
          if (then) then();
        }
        break;
      }
      case 'work': {
        const [x, z] = workSpot(b.post);
        m.t.x = x;
        m.t.z = z;
        if (b.post !== 'deploy') m.t.yaw = faceOf(b.post);
        workPose(m, b, t, dt);
        if (t > b.dur && !(b.post === 'deploy' && deployLive)) workerNext(m);
        break;
      }
      case 'oversee': {
        // on the ring with a tablet, looking round the room
        m.prop = 'tablet';
        m.t.armL = [1.25, -0.3];
        m.t.armR = [1.25, -0.3];
        m.t.headPitch = t % 6 < 3.5 ? 0.28 : -0.05;
        m.t.yaw = Math.sin(t * 0.35) * 0.7;
        m.setExpression(t % 6 < 3.5 ? 'smile' : 'happy');
        if (t > b.dur) bossNext(m);
        break;
      }
      case 'checkin': {
        const [wx, wz] = workSpot(b.post);
        const target = b.post === 'deploy' ? new THREE.Vector3(wx, 3.6, wz - 2.6) : new THREE.Vector3(wx, 1.6, wz);
        m.t.yaw = Math.atan2(target.x - m.c.x, target.z - m.c.z);
        m.lookAt(target);
        m.prop = 'none';
        m.talk = Math.sin(t * 2.3) > -0.2 ? 0.7 : 0;
        m.nod = 0.4;
        m.t.armR = t % 3 < 1.4 ? [1.3 + Math.sin(t * 4) * 0.2, 0.25] : [0.3, 0.05];
        m.setExpression('happy');
        if (t > b.dur) bossNext(m);
        break;
      }
      case 'show': {
        // showing the tablet to the specialist
        const [wx, wz] = workSpot(b.post);
        m.t.yaw = Math.atan2(wx - m.c.x, wz - m.c.z);
        m.prop = 'tablet';
        m.t.armL = [1.35, -0.3];
        m.t.armR = [1.35, -0.3];
        m.t.headPitch = 0.25;
        m.talk = Math.sin(t * 2.6) > 0 ? 0.6 : 0;
        m.setExpression('happy');
        if (t > b.dur) roverNext(m);
        break;
      }
      case 'coffee': {
        m.t.yaw = faceOf('coffee');
        if (t > 1.2) m.prop = 'coffee';
        const sip = t > 1.5 && t % 3 > 2;
        m.t.armR = t > 1.2 ? (sip ? [2.25, -0.55] : [1.3, -0.25]) : [1.4, -0.1];
        m.t.headPitch = sip ? -0.12 : 0;
        m.setExpression(sip ? 'laugh' : 'happy');
        if (t > b.dur) {
          if (b.back) {
            b.carry = 'coffee';
            go(m, workSpot(b.back), () => {
              b.carry = null;
              setTask(m, 'work', rand(14, 24), { post: b.back });
            });
          } else {
            b.carry = 'coffee';
            const x = rand(-4, 4) * squeeze;
            go(m, [x, rand(-2.2, 1.4)], () => {
              b.carry = null;
              setTask(m, 'look', rand(2, 3.5));
            });
          }
        }
        break;
      }
      case 'sit': {
        // step onto the seat, laptop on the lap
        const [sx, sz] = b.seat;
        m.t.x = sx;
        m.t.z = sz;
        if (Math.hypot(m.c.x - sx, m.c.z - sz) < 0.2) {
          m.t.yaw = 0;
          m.t.sit = t < b.dur - 0.6 ? 1 : 0;
          m.legSit = 1.3;
          m.elev += ((m.t.sit ? stations.bench.seatH * stations.bench.group.scale.y : 0) - m.elev) * Math.min(1, dt * 8);
          if (m.c.sit > 0.5) {
            m.prop = 'laptop';
            m.t.armL = [0.95 + Math.max(0, Math.sin(t * 17)) * 0.06, -0.27];
            m.t.armR = [0.95 + Math.max(0, Math.sin(t * 21 + 1)) * 0.06, -0.27];
            m.t.headPitch = t % 8 > 6.5 ? -0.05 : 0.3;
            m.screenScroll += dt * 0.05;
          }
        }
        if (t > b.dur + 0.4 && m.elev < 0.05) {
          m.elev = 0;
          m.prop = 'none';
          go(m, [sx, sz + 0.85], () => roverNext(m));
        }
        break;
      }
      case 'chat': {
        const o = b.with;
        if (o) {
          m.t.yaw = Math.atan2(o.c.x - m.c.x, o.c.z - m.c.z);
          m.lookAt(new THREE.Vector3(o.c.x, 1.5, o.c.z));
        }
        const speaking = Math.floor(t / 1.6) % 2 === (m.index % 2);
        m.talk = speaking ? 0.8 : 0;
        m.nod = speaking ? 0.2 : 0.6;
        m.t.armL = speaking ? [0.6 + Math.sin(t * 4) * 0.25, 0.25] : [0.25, 0.05];
        if (t < 1.2) {
          m.t.armR = [2.7, 0.35];
          m.wave = 1;
        } else {
          m.wave = 0;
          m.t.armR = [0.3, 0.05];
        }
        m.setExpression(speaking ? 'happy' : 'smile');
        if (t > b.dur) roverNext(m);
        break;
      }
      case 'look': {
        m.t.headYaw = Math.sin(t * 0.9) * 0.6;
        m.t.headPitch = -0.05;
        if (t > b.dur) roverNext(m);
        break;
      }
      default: {
        // idle
        if (t > b.dur) {
          if (m.spec.id === 'robot') bossNext(m);
          else if (POSTS[m.spec.id]) workerNext(m);
          else roverNext(m);
        }
      }
    }
  };

  // keep everyone from walking through each other
  const avoid = () => {
    for (const m of team) {
      let ax = 0;
      let az = 0;
      for (const o of team) {
        if (o === m) continue;
        const dx = m.c.x - o.c.x;
        const dz = m.c.z - o.c.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.001 && d < 1.25) {
          ax += (dx / d) * (1.25 - d);
          az += (dz / d) * (1.25 - d);
        }
      }
      m.avoid.x = clamp(ax, -0.8, 0.8);
      m.avoid.z = clamp(az, -0.8, 0.8);
    }
  };

  // ── camera & sizing ───────────────────────────────────────────────────────
  const base = { pos: new THREE.Vector3(), look: new THREE.Vector3() };
  let pointer = [0, 0];
  const resize = () => {
    const w = Math.max(1, host.clientWidth);
    const h = Math.max(1, host.clientHeight);
    const aspect = w / h;
    renderer.setSize(w, h, false);
    camera.aspect = aspect;
    // Narrow screens pull the stations in; then the camera backs off just
    // far enough for the room's width (fitW) to fill the frame.
    const next = clamp(aspect / 1.9, 0.42, 1);
    if (Math.abs(next - squeeze) > 0.01) {
      squeeze = next;
      place();
      spawn();
    }
    camera.fov = aspect < 1 ? 38 : 30;
    const fitW = 6.6 * squeeze + 1.4;
    const dist = clamp(fitW / (Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * aspect), 12, 24);
    base.pos.set(0, dist * (aspect < 1 ? 0.44 : 0.38), dist);
    base.look.set(0, aspect < 1 ? 1.1 : 1.45, -2.3);
    camera.updateProjectionMatrix();
  };
  squeeze = 0; // force the first layout
  resize();
  const ro = new ResizeObserver(() => {
    resize();
    if (!running) renderOnce();
  });
  ro.observe(host);
  const onPointer = (e) => {
    const r = host.getBoundingClientRect();
    pointer = [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1];
  };
  if (!reducedMotion) host.addEventListener('pointermove', onPointer);

  // ── the loop ───────────────────────────────────────────────────────────────
  let running = false;
  let raf = 0;
  let last = 0;
  let clock = 0;
  let screenTick = 0;
  let slow = 0;
  const camPos = base.pos.clone();

  const animateRoom = (dt) => {
    clock += dt;
    // screens: code scrolls, charts tick, racks flicker, pipeline advances
    codeTex.offset.y = (codeTex.offset.y - dt * 0.035) % 1;
    codeTex2.offset.y = (codeTex2.offset.y - dt * 0.05) % 1;
    deployPhase += dt / 14;
    const live = deployPhase % 1 > 0.86;
    if (live !== deployLive) deployLive = live;
    screenTick += dt;
    if (screenTick > 0.25) {
      screenTick = 0;
      deploy.redraw(deployPhase);
      dashes[0].tick();
      dashes[2].tick();
      racks.forEach((r) => r.redraw());
    }
    stations.ring.ring.rotation.z += dt * 0.35;
    stations.blueprint.panels[0].rotation.y = Math.sin(clock * 0.3) * 0.35;
    stations.blueprint.panels[0].position.y = 2.25 + Math.sin(clock * 0.8) * 0.05;
    stations.blueprint.glow.material.opacity = 0.5 + Math.sin(clock * 1.6) * 0.12;
    floaters.forEach((f, i) => {
      f.position.y = f.userData.base + Math.sin(clock * 0.5 + i * 2) * 0.12;
    });
    const p = dust.geometry.attributes.position;
    for (let i = 0; i < DUST; i += 1) {
      let y = p.getY(i) + dt * 0.06;
      if (y > 8.2) y = 0.3;
      p.setY(i, y);
      p.setX(i, p.getX(i) + Math.sin(clock * 0.3 + i) * dt * 0.02);
    }
    p.needsUpdate = true;
    beams.forEach((b, i) => {
      b.material.opacity = 0.055 + Math.sin(clock * 0.6 + i) * 0.01;
    });
  };

  const step = (dt) => {
    avoid();
    for (const m of team) {
      think(m, brain.get(m), dt);
      m.update(dt, clock, 1);
    }
    animateRoom(dt);
    // a slow drift of the camera, and a touch of pointer parallax
    camPos.lerp(new THREE.Vector3(base.pos.x + Math.sin(clock * 0.06) * 0.7 + pointer[0] * 0.6, base.pos.y - pointer[1] * 0.35, base.pos.z), Math.min(1, dt * 2));
    camera.position.copy(camPos);
    camera.lookAt(base.look);
  };

  const renderOnce = () => {
    camera.position.copy(base.pos);
    camera.lookAt(base.look);
    renderer.render(scene, camera);
  };

  const frame = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000 || 0.016);
    last = now;
    step(dt);
    renderer.render(scene, camera);
    // adaptive quality: if frames run long for a while, render fewer pixels
    slow = dt > 0.024 ? slow + dt : Math.max(0, slow - dt * 0.5);
    if (slow > 1.5 && dpr > 0.75) {
      dpr = Math.max(0.75, dpr - 0.25);
      renderer.setPixelRatio(dpr);
      resize();
      slow = 0;
    }
    raf = requestAnimationFrame(frame);
  };

  // Settle everyone into their working poses before the first frame.
  for (let i = 0; i < 90; i += 1) step(1 / 30);
  camPos.copy(base.pos);
  if (reducedMotion) renderOnce();

  return {
    setActive(on) {
      if (reducedMotion) {
        renderOnce();
        return;
      }
      if (on && !running) {
        running = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      } else if (!on && running) {
        running = false;
        cancelAnimationFrame(raf);
      }
    },
    dispose() {
      running = false;
      cancelAnimationFrame(raf);
      ro.disconnect();
      host.removeEventListener('pointermove', onPointer);
      disposables.forEach((d) => d.dispose?.());
      kit.dispose();
      logoTex?.dispose();
      envTex.dispose();
      pmrem.dispose();
      renderer.dispose();
      canvas.remove();
    },
  };
}
