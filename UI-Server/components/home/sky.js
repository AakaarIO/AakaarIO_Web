// The moving part of the page's sky: one small fragment shader in raw WebGL
// (Three.js stays out of the first load). It is drawn at an eighth of the size
// and scaled up by the browser, which gives the soft, diffused look without a
// blur filter. What it shows comes from outside (story/skyStates.js): four
// soft patches of colour over the paper. At the top of the page those are the
// colours and places of the CSS gradients under it (.sky in home.module.css),
// so nothing jumps when it fades in.
//
//   const sky = await createSky(host, look)  // null without WebGL: the CSS sky stays
//   sky.set(look)                            // { col, box, amt, fade }, see below
//   sky.setActive(bool)                      // draws only while active, at 30 fps
//   sky.dispose()
//
// look: col, 4 colours (rgb); box, 4 times a middle and a size (x, y, w, h, in
// parts of the canvas, y from the bottom); amt, how much of each; fade, from
// where to where up the canvas the paper gives way to the sky.

import { compile, cover, NOISE, PRECISION } from './shader';

const SCALE = 1 / 8;
const FRAME = 30; // ms; just under two 60 Hz frames, so every second one draws

const FRAGMENT = `
${PRECISION}
varying vec2 uv;
uniform float time;
uniform float aspect;
uniform vec3 col[4];
uniform vec4 box[4];
uniform float amt[4];
uniform vec2 fade;

${NOISE}

// How much of a soft round patch covers this point.
float patchAt(vec2 p, vec2 centre, vec2 size) {
  vec2 d = (p - centre) / size;
  return smoothstep(1.0, 0.0, length(d));
}

void main() {
  // drift: the whole field is pushed around by slow noise
  vec2 q = vec2(uv.x * min(aspect, 1.6), uv.y);
  vec2 p = uv + 0.16 * vec2(snoise(vec3(q * 0.9, time)), snoise(vec3(q * 0.9 + 7.0, time)));

  vec3 paper = vec3(0.984, 0.980, 0.969);
  vec3 c = paper;
  for (int i = 0; i < 4; i++) {
    c = mix(c, col[i], amt[i] * patchAt(p, box[i].xy, box[i].zw));
  }

  // into the paper at the bottom, no edge
  c = mix(paper, c, smoothstep(fade.x, fade.y, uv.y));

  // a grain smaller than one colour step, so the slow ramps don't band
  float grain = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
  gl_FragColor = vec4(c + grain / 255.0, 1.0);
}`;

export async function createSky(host, look) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  const program = gl && (await compile(gl, FRAGMENT));
  if (!program) return null;

  cover(gl, program);
  const uTime = gl.getUniformLocation(program, 'time');
  const uAspect = gl.getUniformLocation(program, 'aspect');
  const uCol = gl.getUniformLocation(program, 'col');
  const uBox = gl.getUniformLocation(program, 'box');
  const uAmt = gl.getUniformLocation(program, 'amt');
  const uFade = gl.getUniformLocation(program, 'fade');

  let frame = 0;
  let last = 0;
  let seconds = 0;
  let resizeTimer = 0;

  const draw = () => {
    gl.uniform1f(uTime, seconds * 0.04);
    gl.uniform3fv(uCol, look.col);
    gl.uniform4fv(uBox, look.box);
    gl.uniform1fv(uAmt, look.amt);
    gl.uniform2fv(uFade, look.fade);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  const resize = () => {
    canvas.width = Math.max(1, Math.round(host.clientWidth * SCALE));
    canvas.height = Math.max(1, Math.round(host.clientHeight * SCALE));
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.uniform1f(uAspect, canvas.width / canvas.height);
    draw();
  };
  const tick = (now) => {
    frame = requestAnimationFrame(tick);
    if (now - last < FRAME) return;
    seconds += Math.min(now - last, 100) / 1000; // no jump after a pause
    last = now;
    draw();
  };
  const setActive = (on) => {
    if (on === !!frame) return;
    cancelAnimationFrame(frame);
    frame = on ? requestAnimationFrame(tick) : 0;
  };

  const observer = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(resize, 120);
  });
  // a lost context leaves the CSS sky
  const onLost = () => {
    setActive(false);
    canvas.remove();
  };
  canvas.addEventListener('webglcontextlost', onLost);

  resize();
  host.append(canvas);
  observer.observe(host);

  return {
    // shown from the next frame on; nothing is drawn for it while inactive
    set(next) {
      look = next;
    },
    setActive,
    dispose() {
      setActive(false);
      clearTimeout(resizeTimer);
      observer.disconnect();
      canvas.removeEventListener('webglcontextlost', onLost);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      canvas.remove();
    },
  };
}
