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

const SCALE = 1 / 8;
const FRAME = 30; // ms; just under two 60 Hz frames, so every second one draws

const VERTEX = `
attribute vec2 a;
varying vec2 uv;
void main() { uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;

// snoise: 3D simplex noise by Ian McEwan and Stefan Gustavson (Ashima Arts),
// MIT licence, https://github.com/ashima/webgl-noise
const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec2 uv;
uniform float time;
uniform float aspect;
uniform vec3 col[4];
uniform vec4 box[4];
uniform float amt[4];
uniform vec2 fade;

vec3 mod289(vec3 x) { return x - floor(x / 289.0) * 289.0; }
vec4 mod289(vec4 x) { return x - floor(x / 289.0) * 289.0; }
vec4 permute(vec4 x) { return mod289((x * 34.0 + 10.0) * x); }
vec4 taylorInvSqrt(vec4 r) { return 1.79284291400159 - 0.85373472095314 * r; }
float snoise(vec3 v) {
  const vec2 C = vec2(1.0 / 6.0, 1.0 / 3.0);
  const vec4 D = vec4(0.0, 0.5, 1.0, 2.0);
  vec3 i = floor(v + dot(v, C.yyy));
  vec3 x0 = v - i + dot(i, C.xxx);
  vec3 g = step(x0.yzx, x0.xyz);
  vec3 l = 1.0 - g;
  vec3 i1 = min(g.xyz, l.zxy);
  vec3 i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + C.xxx;
  vec3 x2 = x0 - i2 + C.yyy;
  vec3 x3 = x0 - D.yyy;
  i = mod289(i);
  vec4 p = permute(permute(permute(i.z + vec4(0.0, i1.z, i2.z, 1.0)) + i.y + vec4(0.0, i1.y, i2.y, 1.0)) + i.x + vec4(0.0, i1.x, i2.x, 1.0));
  vec3 ns = 0.142857142857 * D.wyz - D.xzx;
  vec4 j = p - 49.0 * floor(p * ns.z * ns.z);
  vec4 x_ = floor(j * ns.z);
  vec4 y_ = floor(j - 7.0 * x_);
  vec4 x = x_ * ns.x + ns.yyyy;
  vec4 y = y_ * ns.x + ns.yyyy;
  vec4 h = 1.0 - abs(x) - abs(y);
  vec4 b0 = vec4(x.xy, y.xy);
  vec4 b1 = vec4(x.zw, y.zw);
  vec4 s0 = floor(b0) * 2.0 + 1.0;
  vec4 s1 = floor(b1) * 2.0 + 1.0;
  vec4 sh = -step(h, vec4(0.0));
  vec4 a0 = b0.xzyw + s0.xzyw * sh.xxyy;
  vec4 a1 = b1.xzyw + s1.xzyw * sh.zzww;
  vec3 p0 = vec3(a0.xy, h.x);
  vec3 p1 = vec3(a0.zw, h.y);
  vec3 p2 = vec3(a1.xy, h.z);
  vec3 p3 = vec3(a1.zw, h.w);
  vec4 norm = taylorInvSqrt(vec4(dot(p0, p0), dot(p1, p1), dot(p2, p2), dot(p3, p3)));
  p0 *= norm.x; p1 *= norm.y; p2 *= norm.z; p3 *= norm.w;
  vec4 m = max(0.5 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.0);
  m = m * m;
  return 105.0 * dot(m * m, vec4(dot(p0, x0), dot(p1, x1), dot(p2, x2), dot(p3, x3)));
}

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

// Browsers compile in the background, but asking for the result makes the page
// wait for it; so ask only once it is there.
async function compile(gl) {
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]]) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  const background = gl.getExtension('KHR_parallel_shader_compile');
  while (background && !gl.isContextLost() && !gl.getProgramParameter(program, background.COMPLETION_STATUS_KHR)) {
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

export async function createSky(host, look) {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
  const program = gl && (await compile(gl));
  if (!program) return null;

  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(gl.getAttribLocation(program, 'a'));
  gl.vertexAttribPointer(gl.getAttribLocation(program, 'a'), 2, gl.FLOAT, false, 0, 0);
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
