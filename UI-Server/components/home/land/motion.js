// What answers the pointer in the footer's landscape. It only moves elements
// with transforms, and only runs while something is still moving.
//
//   const motion = startLand(land, { onGrow, onRain })
//   motion.setFriends(friends)   Bolt and Kit (friends.js), once they are there
//   motion.setNight(bool)
//   motion.refresh()             something was added to the page
//   motion.dispose()
//
// Places are px from the land's top left, except the dot's height and the
// ground's, which count up from the land's bottom.

import { dotLine, heightAt, LINE_BASE, LINE_FRONT } from './terrain';

const EDGE = 24; // px the layers reach past the land on both sides (.layer)
const GRAVITY = 2600; // px/s²
const FASTEST = 2300; // px/s, for a throw
const HOME_AFTER = 3.2; // s the dot lies still before it comes back
const HOP_EVERY = 6000; // ms between two jumps of the A's own dot
const HOP = [
  { transform: 'none', easing: 'cubic-bezier(0.2, 0.7, 0.4, 1)' },
  { transform: 'translateY(-165%) scale(1.08)', easing: 'cubic-bezier(0.6, 0, 0.8, 0.4)', offset: 0.36 },
  { transform: 'translateY(16%) scale(1.08, 0.9)', easing: 'ease-out', offset: 0.64 },
  { transform: 'translateY(-26%)', easing: 'ease-in', offset: 0.82 },
  { transform: 'none' },
];

const clamp = (v, low, high) => Math.max(low, Math.min(high, v));

class Spring {
  x = 0;
  v = 0;
  step(target, dt, rate, damping) {
    const w = rate * 2 * Math.PI;
    for (let i = 0; i < 2; i += 1) {
      this.v += (w * w * (target - this.x) - 2 * damping * w * this.v) * (dt / 2);
      this.x += this.v * (dt / 2);
    }
    return this.x;
  }
  get still() {
    return Math.abs(this.v) < 1 && Math.abs(this.x) < 0.05;
  }
}

// Writes a style only when it is another one: most things stand still.
const written = new WeakMap();
const put = (el, name, value) => {
  if (!written.has(el)) written.set(el, {});
  const last = written.get(el);
  if (last[name] === value) return;
  last[name] = value;
  el.style[name] = value;
};

export function startLand(land, { onGrow, onRain }) {
  const all = (name) => [...land.querySelectorAll(`[data-${name}]`)];
  const layers = all('depth').map((el) => ({ el, depth: +el.dataset.depth, rise: +el.dataset.rise }));
  const letters = all('letter').map((el) => ({ el, up: new Spring() }));
  const floats = all('float').map((el) => ({ el, x: new Spring(), y: new Spring() }));
  const wings = all('mill').map((el) => ({ el, speed: 1 }));
  const dotEl = land.querySelector('[data-dot]');
  const dotShadow = land.querySelector('[data-dot-shadow]');
  const friendsEl = land.querySelector('[data-friends]');
  const markDot = land.querySelector('[data-mark-dot]');
  let hopping = 0;
  let wasOverA = false;
  const known = new Map(); // things that lean or hop, by element
  let things = [];
  let friends = null;

  // ── places ─────────────────────────────────────────────────────────────

  let width = 1;
  let height = 1;
  let word = 1; // px
  let base = 0; // px
  let home = { x: 0 };
  let radius = 16;
  let nameTop = 0;
  const across = (x) => (x + EDGE) / (width + EDGE * 2);
  const ground = (x) => base * LINE_BASE + word * dotLine(across(x)) + radius * 0.6;
  const edgeOf = (name, x) => base + word * heightAt(name, across(x));

  const measure = () => {
    width = land.clientWidth;
    height = land.clientHeight;
    word = parseFloat(getComputedStyle(letters[0].el).fontSize);
    base = parseFloat(getComputedStyle(land.querySelector('[data-hill="near"]')).bottom);
    radius = dotEl.offsetWidth / 2;
    home = { x: dotEl.offsetLeft + radius - EDGE };
    home.y = ground(home.x);
    if (dot.mode === 'home') Object.assign(dot, home);
    let left = 0;
    for (const letter of letters) {
      letter.x = letter.el.offsetLeft + letter.el.offsetWidth / 2;
      left ||= letter.el.offsetLeft;
    }
    const name = letters[0].el.parentElement;
    const start = name.offsetLeft - name.offsetWidth / 2 - EDGE; // it is centred with a transform
    for (const letter of letters) letter.x += start;
    nameTop = name.offsetTop;
  };
  const refresh = () => {
    things = [...all('plant'), ...all('peg')].map((el) => {
      if (!known.has(el)) known.set(el, { el, peg: 'peg' in el.dataset, lean: new Spring(), hop: new Spring() });
      const thing = known.get(el);
      thing.x = el.offsetLeft - EDGE; // its foot
      thing.foot = height - (el.offsetTop + el.offsetHeight);
      thing.tall = el.offsetHeight;
      return thing;
    });
    for (const el of known.keys()) if (!el.isConnected) known.delete(el);
  };

  // ── the pointer ────────────────────────────────────────────────────────

  const pointer = { on: false, x: 0, y: 0, clientX: 0, clientY: 0, speed: 0, at: 0 };
  const eased = { x: 0, y: 0 };
  let box = null; // the land on the screen, read once a frame
  const toLand = (e) => {
    const { left, top } = land.getBoundingClientRect();
    return { x: e.clientX - left, y: e.clientY - top };
  };

  // The wind something moving makes: plants lean away with it, the little
  // people jump.
  const stir = (x, up, speed, reach) => {
    for (const thing of things) {
      const near = 1 - Math.abs(thing.x - x) / reach;
      if (near <= 0 || up < thing.foot - reach * 0.4 || up > thing.foot + thing.tall + reach * 0.4) continue;
      if (!thing.peg) thing.lean.v = clamp(thing.lean.v + speed * near * 0.09, -220, 220);
      else if (thing.hop.still && Math.abs(speed) > 60) thing.hop.v = 150 + 70 * near;
    }
  };

  const onMove = (e) => {
    if (e.pointerType === 'touch' && dot.mode !== 'held') return;
    const { x, y } = toLand(e);
    const now = performance.now();
    const passed = Math.max(8, now - pointer.at);
    const speed = pointer.on && passed < 120 ? ((x - pointer.x) / passed) * 1000 : 0;
    Object.assign(pointer, { on: true, x, y, clientX: e.clientX, clientY: e.clientY, speed, at: now });
    if (dot.mode === 'held') drag(x, y, now);
    else stir(x, height - y, clamp(speed, -1500, 1500), 46);
    wake();
  };
  const onLeave = () => {
    pointer.on = false;
    wake();
  };

  // ── the dot ────────────────────────────────────────────────────────────

  const dot = { mode: 'home', x: 0, y: 0, vx: 0, vy: 0, lies: 0, squash: new Spring(), hop: null, trail: [] };

  const kick = (toRight) => {
    dot.mode = 'free';
    dot.lies = 0;
    dot.vx = (toRight ? 1 : -1) * (380 + Math.random() * 320);
    dot.vy = 900 + Math.random() * 260;
    wake();
  };
  const drag = (x, y, now) => {
    dot.x = clamp(x, radius, width - radius);
    dot.y = Math.max(height - y, ground(dot.x));
    dot.trail.push([x, y, now]);
    while (now - dot.trail[0][2] > 90) dot.trail.shift();
  };
  const onGrab = (e) => {
    if (e.button) return;
    dotEl.setPointerCapture(e.pointerId);
    const { x, y } = toLand(e);
    Object.assign(dot, { mode: 'held', moved: false, grab: { x, y, right: x < dot.x } });
    dot.trail = [[x, y, performance.now()]];
    wake();
  };
  const onDrop = (e) => {
    if (dot.mode !== 'held') return;
    const { x, y } = toLand(e);
    if (e.type === 'pointercancel') Object.assign(dot, { mode: 'free', vx: 0, vy: 0, lies: 0 });
    else if (Math.hypot(x - dot.grab.x, y - dot.grab.y) < 6) kick(dot.grab.right);
    else {
      const [fromX, fromY, from] = dot.trail[0];
      const passed = Math.max(performance.now() - from, 16) / 1000;
      const throwX = (x - fromX) / passed;
      const throwY = (fromY - y) / passed;
      const slower = Math.min(1, FASTEST / Math.max(1, Math.hypot(throwX, throwY)));
      Object.assign(dot, { mode: 'free', vx: throwX * slower, vy: throwY * slower, lies: 0 });
    }
    wake();
  };

  // Back to Kit in a few hops.
  const goHome = () => {
    const far = home.x - dot.x;
    const count = clamp(Math.round(Math.abs(far) / 150), 1, 7);
    const stops = Array.from({ length: count + 1 }, (_, i) => dot.x + (far * i) / count);
    dot.mode = 'back';
    dot.hop = { stops, i: 0, t: 0 };
  };

  const bump = (hard) => {
    dot.squash.v += clamp(hard / 90, 0, 9);
  };
  const stepDot = (dt) => {
    if (dot.mode === 'free') {
      dot.vy -= GRAVITY * dt;
      dot.x += dot.vx * dt;
      dot.y += dot.vy * dt;
      if (dot.x < radius || dot.x > width - radius) {
        dot.x = clamp(dot.x, radius, width - radius);
        dot.vx *= -0.6;
      }
      const floor = ground(dot.x);
      const slope = (ground(dot.x + 4) - ground(dot.x - 4)) / 8;
      if (dot.y <= floor) {
        // split the speed into along and into the ground
        const long = Math.hypot(1, slope);
        const [tx, ty] = [1 / long, slope / long];
        let slide = dot.vx * tx + dot.vy * ty;
        let into = -dot.vx * ty + dot.vy * tx;
        dot.y = floor;
        if (into < -140) {
          bump(-into);
          stir(dot.x, floor, dot.vx || 80, 60);
          into *= -0.52;
          slide *= 0.9;
        } else {
          into = 0;
          slide *= Math.exp(-0.85 * dt);
        }
        dot.vx = slide * tx - into * ty;
        dot.vy = slide * ty + into * tx;
        if (!into && Math.abs(slide) > 60) stir(dot.x, floor, slide * 0.5, 34);
      } else if (Math.hypot(dot.vx, dot.vy) > 250) {
        // through the name: the letters it passes jump
        const top = height - nameTop;
        if (dot.y < top && dot.y > top - word) {
          for (const { x, up } of letters) if (Math.abs(x - dot.x) < word * 0.28 && Math.abs(up.v) < 60) up.v += 420;
        }
      }
      dot.lies = Math.hypot(dot.vx, dot.vy) < 26 && dot.y <= floor + 1 ? dot.lies + dt : 0;
      if (dot.lies > HOME_AFTER) goHome();
    } else if (dot.mode === 'back') {
      const { stops, i } = dot.hop;
      const from = stops[i];
      const to = stops[i + 1];
      dot.hop.t += dt / 0.46;
      const t = Math.min(dot.hop.t, 1);
      dot.x = from + (to - from) * t;
      dot.y = ground(from) + (ground(to) - ground(from)) * t + 4 * t * (1 - t) * 62;
      if (t === 1) {
        bump(420);
        stir(dot.x, dot.y, Math.sign(to - from) * 200, 50);
        dot.hop.t = 0;
        dot.hop.i += 1;
        if (dot.hop.i === stops.length - 1) {
          Object.assign(dot, { mode: 'home', vx: 0, vy: 0, lies: 0, ...home });
          friends?.cheer();
        }
      }
    }
    const flat = clamp(dot.squash.step(0, dt, 3.4, 0.3), -0.3, 0.3);
    const floor = ground(dot.x);
    const lift = Math.max(0, dot.y - floor);
    put(dotEl, 'transform', `translate3d(${(dot.x - home.x).toFixed(1)}px, ${(home.y - dot.y).toFixed(1)}px, 0) scale(${(1 + flat * 0.6).toFixed(3)}, ${(1 - flat).toFixed(3)})`);
    put(dotShadow, 'transform', `translate3d(${(dot.x - home.x).toFixed(1)}px, ${(home.y - floor).toFixed(1)}px, 0) scale(${(1 / (1 + lift / 130)).toFixed(3)})`);
    put(dotShadow, 'opacity', (1 / (1 + lift / 90)).toFixed(3));
  };

  // ── pressing the landscape ─────────────────────────────────────────────

  const spotAt = (x, up) => {
    const near = edgeOf('near', x);
    const far = edgeOf('far', x);
    const on = up <= near ? 'near' : up <= far ? 'far' : null;
    if (!on) return null;
    const down = (on === 'near' ? near : far) - up;
    // what is lower on the hill is nearer: LINE_FRONT is where the dot rolls
    const front = Math.round((down / (near - ground(x) + radius * 0.6)) * LINE_FRONT);
    return { on, at: across(x), up: (up - base) / word, down: down / word, front };
  };
  const onClick = (e) => {
    const button = e.target.closest('button');
    if (button === dotEl) {
      if (!e.detail && dot.mode !== 'held') kick(dot.x < width / 2); // from the keyboard
      return;
    }
    if (button === friendsEl) {
      const { left, width: wide } = friendsEl.getBoundingClientRect();
      friends?.greet(!e.detail ? 'both' : e.clientX < left + wide / 2 ? 'fox' : 'robot');
      return;
    }
    if (button) return;
    const { x, y } = toLand(e);
    const spot = spotAt(x, height - y);
    if (spot) {
      onGrow(spot);
      stir(x, height - y, 500, 70);
    } else if (!rain(e.clientX, e.clientY)) {
      for (const letter of letters) {
        const near = Math.abs(letter.x - x) / (word * 0.32);
        if (near < 1 && y > nameTop) letter.up.v += 560 * (1 - near * 0.5);
      }
    }
    wake();
  };
  const rain = (clientX, clientY) => {
    const hit = floats.find(({ el }) => {
      if (!('cloud' in el.dataset)) return false;
      const { left, right, top, bottom } = el.getBoundingClientRect();
      return clientX > left && clientX < right && clientY > top && clientY < bottom + 6;
    });
    if (!hit) return false;
    const { left, top } = land.getBoundingClientRect();
    const cloud = hit.el.getBoundingClientRect();
    const middle = cloud.left - left + cloud.width / 2;
    hit.y.v += 90;
    const spots = [-0.3, 0.04, 0.33].map((k, i) => {
      const x = clamp(middle + cloud.width * k, 12, width - 12);
      const near = edgeOf('near', x);
      return spotAt(x, i === 1 ? near - word * 0.16 : near - word * 0.05);
    });
    onRain({ at: middle + EDGE, down: cloud.bottom - top, wide: cloud.width * 0.8, spots: spots.filter(Boolean) });
    return true;
  };

  // ── a frame ────────────────────────────────────────────────────────────

  let raf = 0;
  let last = 0;
  let quiet = 0;
  let seen = false;
  const frame = (now) => {
    raf = requestAnimationFrame(frame);
    const dt = clamp((now - last) / 1000, 1 / 240, 1 / 30);
    last = now;
    let busy = false;
    const move = (spring, ...how) => {
      const x = spring.step(...how);
      if (!spring.still) busy = true;
      return x;
    };

    // everything sits where it belongs once the land is all in view
    box = land.getBoundingClientRect();
    // all reading comes before the first change, or the page is laid out twice
    const inSky = pointer.on && pointer.y < height * 0.6;
    const places = inSky ? floats.map(({ el }) => el.getBoundingClientRect()) : [];
    const arrived = clamp((window.innerHeight - box.top) / Math.min(box.height, window.innerHeight), 0, 1);
    const k = 1 - Math.exp(-5 * dt);
    const aimX = pointer.on ? clamp((pointer.x / width) * 2 - 1, -1, 1) : 0;
    const aimY = pointer.on ? clamp((pointer.y / height) * 2 - 1, -1, 1) : 0;
    eased.x += (aimX - eased.x) * k;
    eased.y += (aimY - eased.y) * k;
    if (Math.abs(aimX - eased.x) + Math.abs(aimY - eased.y) > 0.004) busy = true;
    for (const { el, depth, rise } of layers) {
      put(el, 'transform', `translate3d(${(-eased.x * depth).toFixed(1)}px, ${((1 - arrived) * rise - eased.y * depth * 0.25).toFixed(1)}px, 0)`);
    }

    // the letters rise towards the pointer, and the A's dot jumps
    const overName = pointer.on && dot.mode !== 'held' && pointer.y > nameTop - word * 0.25 && pointer.y < height - base;
    const overA = overName && Math.abs(pointer.x - letters[0].x) < word * 0.4;
    if (overA && !wasOverA) hop();
    wasOverA = overA;
    for (const { el, x, up } of letters) {
      const near = overName ? Math.exp(-(((pointer.x - x) / (word * 0.42)) ** 2)) : 0;
      const target = near * word * 0.13;
      const y = up.step(target, dt, 2.1, 0.38);
      if (Math.abs(up.v) > 1 || Math.abs(y - target) > 0.1) busy = true;
      put(el, 'transform', `translate3d(0, ${(-y).toFixed(1)}px, 0)`);
    }

    // clouds and the balloon make way
    for (const [i, { el, x, y }] of floats.entries()) {
      let pushX = 0;
      let pushY = 0;
      if (inSky) {
        const { left, top, width: wide, height: tall } = places[i];
        const dx = left - box.left + wide / 2 - x.x - pointer.x;
        const dy = top - box.top + tall / 2 - y.x - pointer.y;
        const reach = 90 + wide * 0.4;
        const far = Math.hypot(dx, dy) || 1;
        const push = Math.max(0, 1 - far / reach) * 34;
        pushX = (dx / far) * push;
        pushY = (dy / far) * push * 0.6;
      }
      const moveX = x.step(pushX, dt, 0.7, 0.55);
      const moveY = y.step(pushY, dt, 0.7, 0.45);
      if (Math.abs(x.v) + Math.abs(y.v) > 1 || Math.abs(moveX - pushX) > 0.2) busy = true;
      put(el, 'translate', `${moveX.toFixed(1)}px ${moveY.toFixed(1)}px`);
    }

    for (const { el, lean, hop, peg } of things) {
      if (peg) {
        if (!hop.still) put(el, 'translate', `-50% ${(-Math.max(0, move(hop, 0, dt, 2, 0.35))).toFixed(1)}px`);
      } else if (!lean.still) put(el, 'rotate', `${clamp(move(lean, 0, dt, 1.5, 0.16), -24, 24).toFixed(1)}deg`);
    }

    // a pointer passing by drives the mill
    const wind = pointer.on ? Math.min(Math.abs(pointer.speed) / 260, 5) : 0;
    pointer.speed *= Math.exp(-3 * dt);
    for (const wing of wings) {
      wing.speed += (1 + wind - wing.speed) * (1 - Math.exp(-(wind > wing.speed ? 5 : 0.8) * dt));
      const [spin] = wing.el.getAnimations();
      if (spin) spin.playbackRate = wing.speed;
      if (wing.speed > 1.05) busy = true;
    }

    stepDot(dt);
    if (dot.mode !== 'home' || !dot.squash.still) busy = true;
    if (friends) {
      const watching = dot.mode === 'home' ? null : dot;
      if (watching) friends.look(box.left + dot.x, box.bottom - dot.y, true, dot.y - ground(dot.x) > 60);
      else if (pointer.on) friends.look(pointer.clientX, pointer.clientY);
      else friends.look(null);
    }

    quiet = busy ? 0 : quiet + 1;
    if (quiet > 4) {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const wake = () => {
    quiet = 0;
    if (raf || !seen || document.hidden) return;
    last = performance.now();
    raf = requestAnimationFrame(frame);
  };

  // Started for each jump: an endless animation has the browser draw the hills
  // again and again, also between the jumps.
  const hop = () => {
    if (!markDot.getAnimations().length) markDot.animate(HOP, 900);
  };

  // ── coming into view ───────────────────────────────────────────────────

  const sync = () => {
    const on = seen && !document.hidden;
    land.toggleAttribute('data-live', on);
    friends?.setActive(on);
    clearInterval(hopping);
    if (on) hopping = setInterval(hop, HOP_EVERY);
    if (on) wake();
    else {
      cancelAnimationFrame(raf);
      raf = 0;
    }
  };
  const inView = new IntersectionObserver(([entry]) => {
    seen = entry.isIntersecting;
    sync();
  });
  // Things grow out of the hills the first time the hills are seen.
  land.dataset.seed = '';
  const hillsInView = new IntersectionObserver(([entry]) => {
    if (!entry.isIntersecting) return;
    delete land.dataset.seed;
    hillsInView.disconnect();
  }, { rootMargin: '0px 0px -60px' });
  const resized = new ResizeObserver(() => {
    measure();
    refresh();
    wake();
  });

  measure();
  refresh();
  inView.observe(land);
  hillsInView.observe(land.querySelector('[data-hill="near"]'));
  resized.observe(land);
  document.fonts?.ready.then(() => {
    measure();
    refresh();
  });
  land.addEventListener('pointermove', onMove);
  land.addEventListener('pointerleave', onLeave);
  land.addEventListener('click', onClick);
  dotEl.addEventListener('pointerdown', onGrab);
  dotEl.addEventListener('pointerup', onDrop);
  dotEl.addEventListener('pointercancel', onDrop);
  window.addEventListener('scroll', wake, { passive: true });
  document.addEventListener('visibilitychange', sync);

  return {
    refresh,
    setNight: (night) => friends?.setNight(night),
    setFriends(made) {
      friends = made;
      sync();
    },
    dispose() {
      seen = false;
      sync();
      friends = null;
      delete land.dataset.seed;
      inView.disconnect();
      hillsInView.disconnect();
      resized.disconnect();
      land.removeEventListener('pointermove', onMove);
      land.removeEventListener('pointerleave', onLeave);
      land.removeEventListener('click', onClick);
      dotEl.removeEventListener('pointerdown', onGrab);
      dotEl.removeEventListener('pointerup', onDrop);
      dotEl.removeEventListener('pointercancel', onDrop);
      window.removeEventListener('scroll', wake);
      document.removeEventListener('visibilitychange', sync);
      for (const { el } of [...layers, ...letters, ...floats, ...known.values(), { el: dotEl }, { el: dotShadow }]) {
        for (const name of ['transform', 'translate', 'rotate', 'opacity']) el.style.removeProperty(name);
        written.delete(el);
      }
    },
  };
}
