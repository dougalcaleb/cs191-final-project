// ADSR envelope math, shared by the audio engine and the envelope editor.
// One function (levelAt) defines the shape; audio samples it into a gain
// curve and the editor draws it, so what you see is exactly what you hear.
(function (DAW) {
  // Ranges for the editor. Times are seconds.
  const LIMITS = {
    attack: { min: 0.003, max: 2 },
    decay: { min: 0.01, max: 2 },
    sustain: { min: 0, max: 1 },
    release: { min: 0.02, max: 4 },
  };

  // How bent the 'exp' curve is. Higher = faster start, longer tail.
  const EXP_K = 5;
  const EXP_NORM = 1 - Math.exp(-EXP_K);

  // Progress x (0..1 through a stage) -> eased progress (0..1).
  // 'exp' behaves like an analog RC circuit: quick at first, then settling.
  function ease(x, curve) {
    if (x <= 0) return 0;
    if (x >= 1) return 1;
    return curve === 'exp' ? (1 - Math.exp(-EXP_K * x)) / EXP_NORM : x;
  }

  // Level (0..1) during attack + decay + sustain, t seconds after note-on.
  function heldLevel(p, t) {
    if (t < p.attack) return ease(t / p.attack, p.attackCurve);
    t -= p.attack;
    if (t < p.decay) return 1 - (1 - p.sustain) * ease(t / p.decay, p.decayCurve);
    return p.sustain;
  }

  // Envelope level (0..1) at t seconds after note-on, for a note held for
  // `gate` seconds. If the key is let go early (mid-attack, say), release
  // starts from wherever the envelope had reached, so there's no jump.
  function levelAt(p, t, gate) {
    if (t < 0) return 0;
    if (t < gate) return heldLevel(p, t);
    const r = t - gate;
    if (r >= p.release) return 0;
    return heldLevel(p, gate) * (1 - ease(r / p.release, p.releaseCurve));
  }

  // The stage a voice is in at time t: 'attack' | 'decay' | 'sustain' |
  // 'release' | null (finished). The editor uses this for the playhead dot.
  function stageAt(p, t, gate) {
    if (t < 0) return null;
    if (t >= gate) return t - gate < p.release ? 'release' : null;
    if (t < p.attack) return 'attack';
    if (t < p.attack + p.decay) return 'decay';
    return 'sustain';
  }

  // Keep values inside the editor's ranges (and the audio engine safe).
  function clampParam(name, value) {
    const { min, max } = LIMITS[name];
    return Math.min(max, Math.max(min, value));
  }

  DAW.envelope = { LIMITS, ease, levelAt, stageAt, clampParam };
})(window.DAW);
