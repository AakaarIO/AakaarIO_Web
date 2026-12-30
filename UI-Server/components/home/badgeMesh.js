// The liquid mesh in the "Powered by" badge: one small fragment shader on a
// canvas the size of the pill.
//
//   const mesh = await createBadgeMesh(host)  // null without WebGL: the CSS mesh stays
//   mesh.dispose()
//
// The pointer bends it in two ways. Where it moves it drags the colours along;
// each drag is remembered at its place, and swings back like jelly. Where it
// rests, the colours turn slowly round it.
//
// Draws at 30 fps when left alone, every frame while the pointer is on it or it
// still swings, and never off screen or in a hidden tab.

import { compile, cover, NOISE, PRECISION } from './shader';

const DRAGS = 8; // how many are remembered
const APART = 9; // px between two of them
const SWING = 8.5; // how fast one swings, radians a second
const SETTLE = 2.6; // how fast it calms down
const REACH = 30; // px round the pointer that move with it
const IDLE = 1000 / 30;

const FRAGMENT = `
${PRECISION}
varying vec2 uv;
uniform vec2 size;
uniform float time;
uniform vec3 pointer; // where, in px, and how much it is there
uniform vec4 drags[${DRAGS}]; // where, and how far the colours are pulled, in px

${NOISE}

const vec3 SKY = vec3(0.690, 0.839, 0.984);
const vec3 LILAC = vec3(0.839, 0.784, 0.988);
const vec3 PINK = vec3(1.000, 0.741, 0.800);
const vec3 PEACH = vec3(1.000, 0.784, 0.627);
const vec3 ORANGE = vec3(1.000, 0.627, 0.353);
const vec3 LIGHT = vec3(1.000, 0.973, 0.941);

void main() {
  vec2 p = uv * size;

  // turned round the pointer, most in the middle
  vec2 d = p - pointer.xy;
  float turn = pointer.z * 1.9 * exp(-dot(d, d) / ${(REACH * REACH * 1.6).toFixed(1)});
  float s = sin(turn);
  float c = cos(turn);
  p = pointer.xy + mat2(c, -s, s, c) * d * (1.0 - 0.22 * turn);

  // dragged along
  vec2 pull = vec2(0.0);
  for (int i = 0; i < ${DRAGS}; i++) {
    vec2 e = p - drags[i].xy;
    pull += drags[i].zw * exp(-dot(e, e) / ${(REACH * REACH).toFixed(1)});
  }
  p -= pull;

  // the mesh: colours over one another, their edges pushed about by slow noise
  vec2 q = p / 60.0;
  q += 0.45 * vec2(snoise(vec3(q * 0.55, time)), snoise(vec3(q * 0.55 + 5.0, time)));
  float a = snoise(vec3(q.x * 0.42, q.y * 0.6, time * 0.9 + 3.0));
  float b = snoise(vec3(q.x * 0.5 + 8.0, q.y * 0.7, time * 0.8));
  float e = snoise(vec3(q.x * 0.36 - 4.0, q.y * 0.55, time * 0.7 + 9.0));
  vec3 colour = mix(SKY, LILAC, smoothstep(-0.5, 0.5, a));
  colour = mix(colour, PINK, 0.9 * smoothstep(-0.25, 0.75, b));
  colour = mix(colour, PEACH, 0.95 * smoothstep(-0.2, 0.7, e));
  colour = mix(colour, ORANGE, 0.75 * smoothstep(0.2, 1.0, e + 0.35 * b));
  colour = mix(colour, LIGHT, 0.7 * smoothstep(0.15, 0.9, -a - 0.3 * e));

  // the grain of the page's other meshes
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(colour + grain * 0.045, 1.0);
}`;

export async function createBadgeMesh(host) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  const program = gl && (await compile(gl, FRAGMENT));
  if (!program || !host.isConnected) return null;
  cover(gl, program);
  const at = (name) => gl.getUniformLocation(program, name);
  const uniforms = { size: at('size'), time: at('time'), pointer: at('pointer'), drags: at('drags') };

  const pointer = { x: 0, y: 0, on: false, there: 0 };
  const drags = Array.from({ length: DRAGS }, () => ({ x: 0, y: 0, pullX: 0, pullY: 0, age: 99 }));
  const packed = new Float32Array(DRAGS * 4);
  let oldest = 0;
  let width = 1;
  let height = 1;
  let seconds = 40 * Math.random();
  let raf = 0;
  let timer = 0;
  let last = 0;
  let seen = false;

  const resize = () => {
    width = host.clientWidth;
    height = host.clientHeight;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * ratio));
    canvas.height = Math.max(1, Math.round(height * ratio));
    gl.viewport(0, 0, canvas.width, canvas.height);
  };
  const draw = (dt) => {
    pointer.there += ((pointer.on ? 1 : 0) - pointer.there) * (1 - Math.exp(-(pointer.on ? 5 : 2.6) * dt));
    seconds += dt * (1 + 2.2 * pointer.there); // livelier while it is played with
    let swinging = false;
    drags.forEach((drag, i) => {
      drag.age += dt;
      const now = Math.exp(-SETTLE * drag.age) * Math.cos(SWING * drag.age);
      if (drag.age < 2) swinging = true;
      packed.set([drag.x, drag.y, drag.pullX * now, drag.pullY * now], i * 4);
    });
    gl.uniform2f(uniforms.size, width, height);
    gl.uniform1f(uniforms.time, seconds * 0.14);
    gl.uniform3f(uniforms.pointer, pointer.x, pointer.y, pointer.there);
    gl.uniform4fv(uniforms.drags, packed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    return swinging || pointer.there > 0.02;
  };

  // Left alone it asks for a frame only when one is due.
  const frame = () => {
    raf = requestAnimationFrame(tick);
  };
  const tick = (now) => {
    raf = 0;
    const lively = draw(Math.min((now - last) / 1000, 0.05));
    last = now;
    if (lively) frame();
    else timer = setTimeout(frame, IDLE - 10);
  };
  const stop = () => {
    clearTimeout(timer);
    cancelAnimationFrame(raf);
    raf = timer = 0;
  };
  const sync = () => {
    stop();
    if (!seen || document.hidden) return;
    last = performance.now();
    frame();
  };

  const locate = (e) => {
    const { left, bottom } = host.getBoundingClientRect();
    return [e.clientX - left, bottom - e.clientY];
  };
  const onEnter = (e) => {
    [pointer.x, pointer.y] = locate(e);
    pointer.on = true;
    if (!raf) sync(); // now, not when the timer runs out
  };
  const onMove = (e) => {
    const [x, y] = locate(e);
    const drag = drags[oldest];
    const newest = drags[(oldest + DRAGS - 1) % DRAGS];
    const far = newest.age < 0.12 ? Math.hypot(x - newest.x, y - newest.y) : Infinity;
    if (far > APART) {
      // no further than the pill is high, or the colours tear
      const reach = (v) => Math.max(-22, Math.min(22, v * 1.5));
      Object.assign(drag, { x, y, pullX: reach(x - pointer.x), pullY: reach(y - pointer.y), age: 0 });
      oldest = (oldest + 1) % DRAGS;
      pointer.x = x;
      pointer.y = y;
    }
  };
  const onLeave = () => {
    pointer.on = false;
  };
  // A lost context leaves the CSS mesh.
  const onLost = () => {
    stop();
    canvas.remove();
  };

  const resized = new ResizeObserver(resize);
  const inView = new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    sync();
  });
  resize();
  draw(0);
  host.prepend(canvas);
  resized.observe(host);
  inView.observe(host);
  host.addEventListener('pointerenter', onEnter);
  host.addEventListener('pointermove', onMove);
  host.addEventListener('pointerleave', onLeave);
  canvas.addEventListener('webglcontextlost', onLost);
  document.addEventListener('visibilitychange', sync);

  return {
    dispose() {
      stop();
      resized.disconnect();
      inView.disconnect();
      host.removeEventListener('pointerenter', onEnter);
      host.removeEventListener('pointermove', onMove);
      host.removeEventListener('pointerleave', onLeave);
      canvas.removeEventListener('webglcontextlost', onLost);
      document.removeEventListener('visibilitychange', sync);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
}
