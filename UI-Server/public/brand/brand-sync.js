/*
 * AakaarIO brand sync — applies a person's chosen accent colour to the page.
 *
 * Loaded by AakaarIO and by the CRM (/crm). Both live on the same domain, so
 * they share localStorage: a colour picked in AakaarIO's Settings recolours
 * the CRM too, including tabs already open (the `storage` event).
 *
 *   localStorage["aakaario:brand"] = {"main":"#3b82f6"}   (others derived)
 *
 * Without a saved choice nothing is written and /brand/theme.css rules.
 * Plain ES5, no dependencies: it runs before the apps' own code.
 */
(function () {
  var KEY = 'aakaario:brand';
  var EVENT = 'aakaario:brand';
  var NAMES = ['main', 'light', 'soft', 'dark', 'deep'];

  function hexToRgb(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
    if (!m) return null;
    var n = parseInt(m[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  }
  function toHex(rgb) {
    return '#' + rgb.map(function (v) {
      var s = Math.max(0, Math.min(255, Math.round(v))).toString(16);
      return s.length === 1 ? '0' + s : s;
    }).join('');
  }
  function mix(rgb, target, t) {
    return [0, 1, 2].map(function (i) { return rgb[i] + (target[i] - rgb[i]) * t; });
  }
  // One colour in, the full palette out (same relationships as the default
  // orange: light/soft towards white, dark/deep towards black).
  function palette(main) {
    var rgb = hexToRgb(main);
    if (!rgb) return null;
    var white = [255, 255, 255], black = [0, 0, 0];
    return {
      main: toHex(rgb),
      light: toHex(mix(rgb, white, 0.42)),
      soft: toHex(mix(rgb, white, 0.2)),
      dark: toHex(mix(rgb, black, 0.12)),
      deep: toHex(mix(rgb, black, 0.2)),
    };
  }

  function read() {
    try {
      var saved = JSON.parse(localStorage.getItem(KEY) || 'null');
      return saved && saved.main ? palette(saved.main) : null;
    } catch (e) {
      return null;
    }
  }

  function apply() {
    var root = document.documentElement.style;
    var p = read();
    NAMES.forEach(function (name) {
      if (p) {
        root.setProperty('--c-' + name, p[name]);
        root.setProperty('--c-' + name + '-rgb', hexToRgb(p[name]).join(', '));
      } else {
        root.removeProperty('--c-' + name);
        root.removeProperty('--c-' + name + '-rgb');
      }
    });
  }

  apply();
  window.addEventListener('storage', function (e) {
    if (e.key === null || e.key === KEY) apply();
  });
  window.addEventListener(EVENT, apply);

  // For pages that offer a picker (AakaarIO Settings).
  window.aakaarioBrand = {
    palette: palette,
    set: function (main) {
      try {
        if (main) localStorage.setItem(KEY, JSON.stringify({ main: main }));
        else localStorage.removeItem(KEY);
      } catch (e) { /* storage blocked: applies to this page only */ }
      window.dispatchEvent(new Event(EVENT));
      if (!main) return;
      apply();
    },
    get: function () {
      var p = read();
      return p ? p.main : null;
    },
  };
})();
