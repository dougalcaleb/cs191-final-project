// Draggable ADSR envelope editor for the synth sound panel.
//
// Graph: drag the three handles (attack peak, decay/sustain corner, release
// end). Readouts below are keyboard sliders (arrow keys) with a curve toggle
// per timed stage. While notes play, a dot rides the curve for each voice.
(function (DAW) {
  const { envelope, audio } = DAW;
  const { LIMITS } = envelope;

  const HEIGHT = 120;          // canvas CSS height
  const PAD = 8;               // inner padding so handles aren't clipped
  const HIT_RADIUS = 14;       // how close a pointer must be to grab a handle
  // Share of the graph width for each stage. Sustain is a fixed plateau
  // because its length depends on the note, not on a setting.
  const ZONES = { attack: 0.22, decay: 0.22, sustain: 0.18, release: 0.38 };
  const PREVIEW_GATE = 0.5;    // seconds a preview note is held
  const PREVIEW_DELAY = 250;   // ms to wait after keyboard edits before previewing

  const STAGES = [
    { key: 'attack', label: 'A', name: 'Attack', curve: 'attackCurve' },
    { key: 'decay', label: 'D', name: 'Decay', curve: 'decayCurve' },
    { key: 'sustain', label: 'S', name: 'Sustain', curve: null },
    { key: 'release', label: 'R', name: 'Release', curve: 'releaseCurve' },
  ];

  const fmtTime = (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
  const fmtLevel = (v) => `${Math.round(v * 100)}%`;
  const fmt = (key, v) => (key === 'sustain' ? fmtLevel(v) : fmtTime(v));

  // Time <-> pixels within a stage's zone. sqrt gives short times more room.
  const timeToWidth = (key, t, zoneW) => zoneW * Math.sqrt(t / LIMITS[key].max);
  const widthToTime = (key, w, zoneW) =>
    envelope.clampParam(key, LIMITS[key].max * Math.pow(Math.max(0, w) / zoneW, 2));

  let current = null;   // the one editor currently mounted in the panel
  let voices = [];      // { trackId, start, gate } for the playhead dots
  let rafId = null;

  // Every synth note reports here; the editor keeps the ones for its track.
  audio.onSynthNote((track, start, gate) => {
    if (!current || !current.canvas.isConnected || track.id !== current.track.id) return;
    voices.push({ trackId: track.id, start, gate });
    if (!rafId) rafId = requestAnimationFrame(animate);
  });

  function animate() {
    rafId = null;
    if (!current || !current.canvas.isConnected) { voices = []; return; }
    const now = audio.ctx.currentTime;
    const p = current.track.params;
    // Keep voices on this track that haven't started yet or are still sounding.
    voices = voices.filter((v) => v.trackId === current.track.id &&
      (now < v.start || envelope.stageAt(p, now - v.start, v.gate) !== null));
    current.draw();
    if (voices.length) rafId = requestAnimationFrame(animate);
  }

  // ---------- Building one editor ----------
  // track: the synth track to edit. onChange(): called after any edit
  // (the panel uses it to switch the preset to "Custom"). onPreview(): play
  // a note so the user hears the change.
  function create(track, { onChange, onPreview }) {
    if (current) current.dispose();

    const p = track.params;
    const root = el('div', 'ctl env');
    const head = el('div', 'ctl-head');
    head.append(el('span', 'ctl-label', 'Envelope'));
    root.append(head);

    const canvas = el('canvas', 'env-graph');
    canvas.style.height = `${HEIGHT}px`;
    canvas.setAttribute('aria-hidden', 'true'); // readouts below are the accessible controls
    root.append(canvas);

    const readouts = el('div', 'env-readouts');
    root.append(readouts);

    let geom = null;          // handle positions, recomputed on every draw
    let dragging = null;      // stage key being dragged
    let hover = null;         // stage key under the pointer
    let previewTimer = null;
    const cells = {};

    // ---- Geometry ----
    function layout() {
      const w = canvas.clientWidth;
      const inner = w - PAD * 2;
      const zone = {};
      for (const k in ZONES) zone[k] = inner * ZONES[k];
      const top = PAD;
      const bottom = HEIGHT - PAD;
      const y = (level) => bottom - level * (bottom - top);
      const x0 = PAD;
      const ax = x0 + timeToWidth('attack', p.attack, zone.attack);
      const dx = ax + timeToWidth('decay', p.decay, zone.decay);
      const sx = dx + zone.sustain;
      const rx = sx + timeToWidth('release', p.release, zone.release);
      return {
        w, zone, top, bottom, y, x0, ax, dx, sx, rx,
        handles: {
          attack: { x: ax, y: y(1) },
          decay: { x: dx, y: y(p.sustain) },
          release: { x: rx, y: y(0) },
        },
      };
    }

    // ---- Drawing ----
    function draw() {
      const dpr = window.devicePixelRatio || 1;
      const w = canvas.clientWidth;
      if (canvas.width !== Math.round(w * dpr)) {
        canvas.width = Math.round(w * dpr);
        canvas.height = Math.round(HEIGHT * dpr);
      }
      const g = canvas.getContext('2d');
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.clearRect(0, 0, w, HEIGHT);

      geom = layout();
      const { y, x0, ax, dx, sx, rx, top, bottom } = geom;
      const style = getComputedStyle(canvas);
      const color = style.getPropertyValue('--track-color').trim() || '#4fd1a5';
      const muted = style.getPropertyValue('--border').trim() || '#353946';

      // Stage dividers + baseline
      g.strokeStyle = muted;
      g.lineWidth = 1;
      g.setLineDash([3, 3]);
      for (const x of [ax, dx, sx]) line(g, x, top, x, bottom);
      g.setLineDash([]);
      line(g, x0, bottom, geom.w - PAD, bottom);

      // The curve: sample each stage with the same ease() the audio uses.
      const pts = [];
      const stage = (xa, xb, from, to, curve) => {
        const N = 24;
        for (let i = 0; i <= N; i++) {
          const e = envelope.ease(i / N, curve);
          pts.push([xa + (xb - xa) * (i / N), y(from + (to - from) * e)]);
        }
      };
      stage(x0, ax, 0, 1, p.attackCurve);
      stage(ax, dx, 1, p.sustain, p.decayCurve);
      pts.push([sx, y(p.sustain)]);
      stage(sx, rx, p.sustain, 0, p.releaseCurve);

      g.beginPath();
      g.moveTo(x0, bottom);
      for (const [px, py] of pts) g.lineTo(px, py);
      g.lineTo(rx, bottom);
      g.closePath();
      g.globalAlpha = 0.15;
      g.fillStyle = color;
      g.fill();
      g.globalAlpha = 1;

      g.beginPath();
      pts.forEach(([px, py], i) => (i ? g.lineTo(px, py) : g.moveTo(px, py)));
      g.strokeStyle = color;
      g.lineWidth = 2;
      g.lineJoin = 'round';
      g.stroke();

      // Handles
      for (const key in geom.handles) {
        const h = geom.handles[key];
        const active = key === dragging || key === hover || cells[key].focused;
        g.beginPath();
        g.arc(h.x, h.y, active ? 6 : 4.5, 0, Math.PI * 2);
        g.fillStyle = active ? color : '#16171d';
        g.fill();
        g.strokeStyle = color;
        g.lineWidth = 2;
        g.stroke();
      }

      // Playhead dots, one per sounding voice
      let liveStage = null;
      if (audio.ctx && voices.length) {
        const now = audio.ctx.currentTime;
        for (const v of voices) {
          const t = now - v.start;
          const s = envelope.stageAt(p, t, v.gate);
          if (!s) continue;
          liveStage = s;
          g.beginPath();
          g.arc(dotX(s, t, v.gate), y(envelope.levelAt(p, t, v.gate)), 4, 0, Math.PI * 2);
          g.fillStyle = '#ffffff';
          g.fill();
        }
      }
      for (const { key } of STAGES) cells[key].root.classList.toggle('is-live', key === liveStage);
    }

    // x position of a voice: linear progress through the stage it's in.
    function dotX(s, t, gate) {
      const { x0, ax, dx, sx, rx } = geom;
      const frac = (a, b) => (b > 0 ? Math.min(1, Math.max(0, a / b)) : 1);
      if (s === 'attack') return x0 + (ax - x0) * frac(t, p.attack);
      if (s === 'decay') return ax + (dx - ax) * frac(t - p.attack, p.decay);
      if (s === 'sustain') return dx + (sx - dx) * frac(t - p.attack - p.decay, gate - p.attack - p.decay);
      return sx + (rx - sx) * frac(t - gate, p.release);
    }

    // ---- Editing ----
    function set(key, value) {
      p[key] = envelope.clampParam(key, value);
      changed();
    }

    function changed() {
      updateReadouts();
      draw();
      onChange();
    }

    function schedulePreview(delay) {
      clearTimeout(previewTimer);
      previewTimer = setTimeout(() => onPreview(PREVIEW_GATE), delay);
    }

    // ---- Pointer dragging ----
    function pointerPos(e) {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    }

    function handleAt(pos, fallbackToNearest) {
      let best = null;
      let bestD = Infinity;
      for (const key in geom.handles) {
        const h = geom.handles[key];
        const d = fallbackToNearest ? Math.abs(h.x - pos.x) : Math.hypot(h.x - pos.x, h.y - pos.y);
        if (d < bestD) { best = key; bestD = d; }
      }
      return fallbackToNearest || bestD <= HIT_RADIUS ? best : null;
    }

    function dragTo(key, pos) {
      const { zone, x0, ax, sx, top, bottom } = geom;
      if (key === 'attack') {
        p.attack = widthToTime('attack', pos.x - x0, zone.attack);
      } else if (key === 'decay') {
        p.decay = widthToTime('decay', pos.x - ax, zone.decay);
        p.sustain = envelope.clampParam('sustain', (bottom - pos.y) / (bottom - top));
      } else {
        p.release = widthToTime('release', pos.x - sx, zone.release);
      }
      changed();
    }

    canvas.addEventListener('pointerdown', (e) => {
      if (!geom) return;
      e.preventDefault();
      dragging = handleAt(pointerPos(e), true);
      canvas.setPointerCapture(e.pointerId);
      canvas.style.cursor = 'grabbing';
      dragTo(dragging, pointerPos(e));
    });

    canvas.addEventListener('pointermove', (e) => {
      if (!geom) return;
      const pos = pointerPos(e);
      if (dragging) { dragTo(dragging, pos); return; }
      const h = handleAt(pos, false);
      if (h !== hover) { hover = h; draw(); }
      canvas.style.cursor = h ? 'grab' : 'pointer';
    });

    const endDrag = () => {
      if (!dragging) return;
      dragging = null;
      canvas.style.cursor = 'grab';
      draw();
      schedulePreview(0);
    };
    canvas.addEventListener('pointerup', endDrag);
    canvas.addEventListener('pointercancel', endDrag);
    canvas.addEventListener('pointerleave', () => {
      if (hover && !dragging) { hover = null; draw(); }
    });

    // ---- Readouts (keyboard sliders + curve toggles) ----
    for (const s of STAGES) {
      const cell = el('div', 'env-cell');
      cell.append(el('span', 'env-letter', s.label));

      const value = el('div', 'env-value');
      value.tabIndex = 0;
      value.setAttribute('role', 'slider');
      value.setAttribute('aria-label', s.name);
      value.setAttribute('aria-valuemin', LIMITS[s.key].min);
      value.setAttribute('aria-valuemax', LIMITS[s.key].max);
      value.dataset.focusKey = `env-${s.key}`;
      value.title = `${s.name}: drag on the graph, or focus and use arrow keys`;
      cell.append(value);

      const entry = { root: cell, value, focused: false, curveBtn: null };
      cells[s.key] = entry;

      value.addEventListener('focus', () => { entry.focused = true; draw(); });
      value.addEventListener('blur', () => { entry.focused = false; draw(); });
      value.addEventListener('keydown', (e) => {
        const v = p[s.key];
        let next = null;
        const up = e.key === 'ArrowUp' || e.key === 'ArrowRight';
        const down = e.key === 'ArrowDown' || e.key === 'ArrowLeft';
        if (up || down) {
          if (s.key === 'sustain') {
            next = v + (up ? 1 : -1) * (e.shiftKey ? 0.1 : 0.01);
          } else {
            const factor = e.shiftKey ? 1.5 : 1.1; // proportional steps for times
            next = up ? v * factor : v / factor;
          }
        } else if (e.key === 'Home') next = LIMITS[s.key].min;
        else if (e.key === 'End') next = LIMITS[s.key].max;
        if (next === null) return;
        e.preventDefault();
        set(s.key, next);
        schedulePreview(PREVIEW_DELAY);
      });

      if (s.curve) {
        const btn = el('button', 'env-curve');
        btn.type = 'button';
        btn.dataset.focusKey = `env-${s.curve}`;
        btn.addEventListener('click', () => {
          p[s.curve] = p[s.curve] === 'exp' ? 'linear' : 'exp';
          changed();
          schedulePreview(0);
        });
        entry.curveBtn = btn;
        cell.append(btn);
      }
      readouts.append(cell);
    }

    function updateReadouts() {
      for (const s of STAGES) {
        const c = cells[s.key];
        const text = fmt(s.key, p[s.key]);
        c.value.textContent = text;
        c.value.setAttribute('aria-valuenow', p[s.key].toFixed(3));
        c.value.setAttribute('aria-valuetext', text);
        if (c.curveBtn) {
          const exp = p[s.curve] === 'exp';
          c.curveBtn.textContent = exp ? 'Exp' : 'Lin';
          c.curveBtn.setAttribute('aria-label',
            `${s.name} curve: ${exp ? 'exponential' : 'linear'}. Activate to switch.`);
          c.curveBtn.title = exp ? 'Exponential curve (click for linear)' : 'Linear (click for exponential curve)';
        }
      }
    }

    // Canvas size follows the panel width.
    const resizeObserver = new ResizeObserver(() => draw());
    resizeObserver.observe(canvas);

    const editor = {
      track, canvas, draw,
      dispose() {
        resizeObserver.disconnect();
        clearTimeout(previewTimer);
      },
    };
    current = editor;
    updateReadouts();
    return root;
  }

  // ---------- Small helpers ----------
  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function line(g, x1, y1, x2, y2) {
    g.beginPath();
    g.moveTo(x1, y1);
    g.lineTo(x2, y2);
    g.stroke();
  }

  DAW.envelopeEditor = { create };
})(window.DAW);
