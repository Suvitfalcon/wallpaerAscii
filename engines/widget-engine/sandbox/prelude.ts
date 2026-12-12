/**
 * Source of the SDK that runs inside the widget Web Worker. It is plain JavaScript in a string so it can be
 * concatenated with the author's code. It only uses self.postMessage / self.onmessage, so it also runs in
 * a Node worker for tests.
 *
 * The worker lives inside a sandboxed iframe (opaque origin, CSP default-src 'none'), so the widget code
 * has no network or file access of its own. ctx.fetch and ctx.fs go through the host, which checks the
 * widget's granted permissions in the main process.
 */
export const WORKER_PRELUDE = String.raw`
'use strict';
(function () {
  var def = null;
  var ctx = null;
  var inited = false;
  var reqId = 1;
  var pending = {};
  var seqNow = 0;
  var SPARK = ' .:-=+*#%@';
  var BORDERS = {
    plain: ['+','+','+','+','-','|'], double: ['#','#','#','#','=','#'],
    dots: ['.','.',"'","'",'.',':'], rounded: ['.','.',"'","'",'-','|']
  };

  function post(m, transfer) { self.postMessage(m, transfer || []); }
  function str(v) { try { return typeof v === 'string' ? v : JSON.stringify(v); } catch (e) { return String(v); } }
  function toColor(c, fallback) {
    if (typeof c === 'number') return c & 0xffffff;
    if (typeof c === 'string' && /^#[0-9a-fA-F]{6}$/.test(c)) return parseInt(c.slice(1), 16);
    return fallback;
  }

  function Ctx() {
    this.cols = 1; this.rows = 1; this.config = {}; this.data = {}; this.now = 0; this.style = {};
    this.chars = new Uint8Array(1); this.fg = new Uint32Array(1); this.bg = new Int32Array(1);
    this.color = 0x00ff66; this.accent = 0xffffff; this.dim = 0x336644;
  }
  var P = Ctx.prototype;
  P.resizeBuffer = function (cols, rows) {
    this.cols = cols; this.rows = rows;
    this.chars = new Uint8Array(cols * rows);
    this.fg = new Uint32Array(cols * rows).fill(this.color);
    this.bg = new Int32Array(cols * rows).fill(-1);
  };
  P.clear = function () { this.chars.fill(0); this.fg.fill(this.color); this.bg.fill(-1); };
  P.put = function (x, y, ch, color, bg) {
    x = x | 0; y = y | 0;
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return;
    var code = String(ch).charCodeAt(0);
    var i = y * this.cols + x;
    this.chars[i] = code >= 32 && code <= 126 ? code - 32 : 31;
    this.fg[i] = toColor(color, this.color);
    if (bg !== undefined) this.bg[i] = toColor(bg, -1);
  };
  P.text = function (x, y, s, color) { s = String(s); for (var i = 0; i < s.length; i++) this.put(x + i, y, s[i], color); return x + s.length; };
  P.textRight = function (xRight, y, s, color) { s = String(s); this.text(xRight - s.length, y, s, color); };
  P.center = function (y, s, color) { s = String(s); this.text(Math.floor((this.cols - s.length) / 2), y, s, color); };
  P.hline = function (x, y, w, ch, color) { for (var i = 0; i < w; i++) this.put(x + i, y, ch || '-', color); };
  P.vline = function (x, y, h, ch, color) { for (var i = 0; i < h; i++) this.put(x, y + i, ch || '|', color); };
  P.fill = function (x, y, w, h, ch, color) { for (var j = 0; j < h; j++) for (var i = 0; i < w; i++) this.put(x + i, y + j, ch || ' ', color); };
  P.box = function (x, y, w, h, style, color) {
    var b = BORDERS[style || 'plain'] || BORDERS.plain;
    if (w < 2 || h < 2) return;
    this.hline(x + 1, y, w - 2, b[4], color); this.hline(x + 1, y + h - 1, w - 2, b[4], color);
    this.vline(x, y + 1, h - 2, b[5], color); this.vline(x + w - 1, y + 1, h - 2, b[5], color);
    this.put(x, y, b[0], color); this.put(x + w - 1, y, b[1], color);
    this.put(x, y + h - 1, b[2], color); this.put(x + w - 1, y + h - 1, b[3], color);
  };
  P.bar = function (x, y, w, frac, fillChars, color) {
    if (w < 3) return;
    var f = Math.min(1, Math.max(0, +frac || 0)), inner = w - 2, filled = Math.round(inner * f);
    var fc = (fillChars || '#-');
    this.put(x, y, '[', color);
    for (var i = 0; i < inner; i++) this.put(x + 1 + i, y, i < filled ? fc[0] : fc[1], color);
    this.put(x + w - 1, y, ']', color);
  };
  P.spark = function (x, y, w, values, max, color) {
    var n = Math.min(w, values.length), start = values.length - n;
    var m = max || Math.max.apply(null, values.concat([1]));
    for (var i = 0; i < n; i++) {
      var v = Math.min(1, Math.max(0, values[start + i] / m));
      this.put(x + w - n + i, y, SPARK[Math.min(SPARK.length - 1, Math.floor(v * SPARK.length))], color);
    }
  };
  P.frame = function (title) {
    this.box(0, 0, this.cols, this.rows, this.style.border === 'none' ? 'plain' : (this.style.border || 'plain'), this.dim);
    if (title) this.center(1, String(title).toUpperCase(), this.accent);
    return { x: 2, y: 3, w: Math.max(0, this.cols - 4), h: Math.max(0, this.rows - 4) };
  };
  P.rgb = function (r, g, b) { return ((r & 255) << 16) | ((g & 255) << 8) | (b & 255); };
  P.log = function () { post({ type: 'log', level: 'log', text: Array.prototype.map.call(arguments, str).join(' ') }); };
  P.warn = function () { post({ type: 'log', level: 'warn', text: Array.prototype.map.call(arguments, str).join(' ') }); };
  P.error = function () { post({ type: 'log', level: 'error', text: Array.prototype.map.call(arguments, str).join(' ') }); };

  function request(op, args) {
    return new Promise(function (resolve, reject) {
      var id = reqId++;
      pending[id] = { resolve: resolve, reject: reject };
      post({ type: 'req', id: id, op: op, args: args });
    });
  }
  P.fetch = function (url) { return request('fetch', [String(url)]); };
  P.fs = {
    read: function (name) { return request('fsRead', [String(name)]); },
    write: function (name, data) { return request('fsWrite', [String(name), String(data)]); },
    list: function () { return request('fsList', []); }
  };

  ctx = new Ctx();
  var logger = { log: ctx.log.bind(ctx), warn: ctx.warn.bind(ctx), error: ctx.error.bind(ctx), info: ctx.log.bind(ctx), debug: ctx.log.bind(ctx) };
  self.console = logger;

  self.widget = function (d) {
    if (!d || typeof d !== 'object') throw new Error('widget() needs an object');
    def = d;
    post({ type: 'ready', name: String(d.name || 'Custom widget'), schema: d.schema || {}, refreshMs: d.refreshMs || 1000 });
  };

  function applyTick(m) {
    ctx.config = m.config || {};
    ctx.data = m.data || {};
    ctx.now = m.now || Date.now();
    ctx.style = m.style || {};
    ctx.color = toColor(ctx.style.color, 0x00ff66);
    ctx.accent = toColor(ctx.style.accent, 0xffffff);
    ctx.dim = ((ctx.color >> 1) & 0x7f7f7f);
    if (m.cols !== ctx.cols || m.rows !== ctx.rows) {
      ctx.resizeBuffer(m.cols, m.rows);
      if (inited && def && def.onEvent) { try { def.onEvent(ctx, { type: 'resize', cols: m.cols, rows: m.rows }); } catch (e) { reportError(e); } }
    }
  }

  function reportError(e) {
    post({ type: 'error', message: String((e && e.message) || e), stack: String((e && e.stack) || '') });
  }

  function sendFrame(seq) {
    var chars = ctx.chars.slice(), fg = ctx.fg.slice(), bg = ctx.bg.slice();
    post({ type: 'frame', seq: seq, cols: ctx.cols, rows: ctx.rows, chars: chars, fg: fg, bg: bg }, [chars.buffer, fg.buffer, bg.buffer]);
  }

  self.onmessage = function (e) {
    var m = e.data;
    if (!m) return;
    if (m.type === 'resp') {
      var p = pending[m.id];
      if (!p) return;
      delete pending[m.id];
      if (m.error) p.reject(new Error(m.error)); else p.resolve(m.result);
      return;
    }
    if (m.type === 'event') {
      if (def && def.onEvent) { try { def.onEvent(ctx, m.event); } catch (err) { reportError(err); } }
      return;
    }
    if (m.type === 'tick') {
      if (!def) { post({ type: 'frame', seq: m.seq, cols: 0, rows: 0, chars: new Uint8Array(0), fg: new Uint32Array(0), bg: new Int32Array(0) }); return; }
      applyTick(m);
      seqNow = m.seq;
      var run = function () {
        var t0 = Date.now();
        ctx.clear();
        var r;
        if (!inited) { inited = true; if (def.init) r = def.init(ctx); }
        return Promise.resolve(r).then(function () { return def.update ? def.update(ctx) : undefined; }).then(function () {
          sendFrame(seqNow);
          post({ type: 'timing', ms: Date.now() - t0 });
        });
      };
      run().catch(function (err) { reportError(err); sendFrame(seqNow); });
      return;
    }
    if (m.type === 'destroy') {
      try { if (def && def.destroy) def.destroy(ctx); } catch (err) { reportError(err); }
    }
  };
})();
`;

export const PRELUDE_LINE_COUNT = WORKER_PRELUDE.split('\n').length;

/** Joins the SDK and the author's code. Author code starts on a known line so error line numbers can be corrected. */
export function buildWorkerSource(userJs: string): string {
  return `${WORKER_PRELUDE}\n;(function () {\ntry {\n${userJs}\n} catch (e) { self.postMessage({ type: 'error', message: String((e && e.message) || e), stack: String((e && e.stack) || '') }); }\n})();\n`;
}

/** Line in the combined source where the author's code begins (1-based). */
export const USER_CODE_FIRST_LINE = PRELUDE_LINE_COUNT + 3;

/**
 * The sandbox page's only script. It is constant (the widget source arrives by postMessage), so the app's strict CSP
 * can allow exactly this script by hash instead of permitting 'unsafe-inline'.
 */
export const SANDBOX_BOOT_SCRIPT = `
(function () {
  var w = null;
  addEventListener('message', function (e) {
    if (e.source !== parent) return;
    var m = e.data;
    if (!w) {
      if (!m || m.type !== 'boot' || typeof m.src !== 'string') return;
      try { w = new Worker(URL.createObjectURL(new Blob([m.src], { type: 'text/javascript' }))); }
      catch (err) { parent.postMessage({ type: 'error', message: 'Could not start the widget worker: ' + err.message }, '*'); return; }
      w.onmessage = function (ev) { parent.postMessage(ev.data, '*'); };
      w.onerror = function (ev) { parent.postMessage({ type: 'error', message: String(ev.message || ev), line: ev.lineno }, '*'); if (ev.preventDefault) ev.preventDefault(); };
      return;
    }
    w.postMessage(m);
  });
  parent.postMessage({ type: 'booted' }, '*');
})();
`;

export function buildSandboxHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' blob:; worker-src blob:">
</head><body><script>${SANDBOX_BOOT_SCRIPT}</script></body></html>`;
}
