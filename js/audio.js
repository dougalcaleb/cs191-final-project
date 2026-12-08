// Audio engine: AudioContext, master chain, per-track channels and voices.
// Every voice takes an exact start `time` from the scheduler (never
// ctx.currentTime) so playback stays sample-accurate.
(function (DAW) {
  const audio = {
    ctx: null,
    master: null,
  };

  let noiseBuffer = null;
  const channels = new Map(); // track.id -> GainNode

  // Browsers only allow audio after a user gesture, so the context is
  // created lazily on the first Play click (or first step preview).
  audio.ensureContext = function () {
    if (!audio.ctx) {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      const ctx = new Ctx();

      const master = ctx.createGain();
      master.gain.value = DAW.project.masterVolume;

      // Gentle compressor to stop stacked voices from clipping.
      const comp = ctx.createDynamicsCompressor();
      comp.threshold.value = -12;
      comp.ratio.value = 4;

      master.connect(comp);
      comp.connect(ctx.destination);

      // One second of white noise, shared by snare, hat and clap.
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;

      audio.ctx = ctx;
      audio.master = master;
    }
    if (audio.ctx.state === 'suspended') audio.ctx.resume();
    return audio.ctx;
  };

  audio.setMasterVolume = function (value) {
    DAW.project.masterVolume = value;
    if (audio.master) {
      // Smooth ramp avoids clicks while dragging the slider.
      audio.master.gain.setTargetAtTime(value, audio.ctx.currentTime, 0.015);
    }
  };

  // ---------- Track channels (volume / mute / solo) ----------
  function effectiveGain(track) {
    return DAW.isSilent(track) ? 0 : track.volume;
  }

  function channelFor(track) {
    let ch = channels.get(track.id);
    if (!ch) {
      ch = audio.ctx.createGain();
      ch.gain.value = effectiveGain(track);
      ch.connect(audio.master);
      channels.set(track.id, ch);
    }
    return ch;
  }

  // Call after changing any track's volume, mute or solo.
  audio.updateChannels = function () {
    if (!audio.ctx) return;
    for (const track of DAW.project.tracks) {
      channelFor(track).gain.setTargetAtTime(effectiveGain(track), audio.ctx.currentTime, 0.015);
    }
  };

  // ---------- Helpers ----------
  function noiseSource(time, duration) {
    const src = audio.ctx.createBufferSource();
    src.buffer = noiseBuffer;
    // Random offset so repeated hits don't sound identical.
    src.start(time, Math.random() * 0.5);
    src.stop(time + duration);
    return src;
  }

  // Exponential decay envelope: instant attack to `peak`, fades by `time + decay`.
  function decayEnvelope(time, peak, decay) {
    const g = audio.ctx.createGain();
    g.gain.setValueAtTime(peak, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + decay);
    return g;
  }

  // ---------- Drum voices ----------
  // Each voice: (time, destination, params{tone, decay in 0..1})
  const drumVoices = {
    kick(time, dest, p) {
      const ctx = audio.ctx;
      const decay = 0.2 + p.decay * 0.6;
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(110 + p.tone * 90, time);
      osc.frequency.exponentialRampToValueAtTime(45, time + 0.12);
      const env = decayEnvelope(time, 1, decay);
      osc.connect(env).connect(dest);
      osc.start(time);
      osc.stop(time + decay + 0.02);
    },

    snare(time, dest, p) {
      const ctx = audio.ctx;
      const decay = 0.1 + p.decay * 0.25;

      // Noisy "snares"
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 1000;
      const noiseEnv = decayEnvelope(time, 0.7, decay);
      noiseSource(time, decay + 0.02).connect(hp).connect(noiseEnv).connect(dest);

      // Drum-head body
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(160 + p.tone * 100, time);
      osc.frequency.exponentialRampToValueAtTime(110, time + 0.08);
      const bodyEnv = decayEnvelope(time, 0.6, 0.1);
      osc.connect(bodyEnv).connect(dest);
      osc.start(time);
      osc.stop(time + 0.12);
    },

    hat(time, dest, p) {
      const ctx = audio.ctx;
      const decay = 0.03 + p.decay * 0.25;
      const hp = ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 6000 + p.tone * 4000;
      const env = decayEnvelope(time, 0.35, decay);
      noiseSource(time, decay + 0.02).connect(hp).connect(env).connect(dest);
    },

    clap(time, dest, p) {
      const ctx = audio.ctx;
      const tail = 0.15 + p.decay * 0.3;
      const bp = ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 1000 + p.tone * 1000;
      bp.Q.value = 1.2;

      // Three quick bursts, then a decaying tail.
      const env = ctx.createGain();
      const g = env.gain;
      g.setValueAtTime(0.0001, time);
      for (let i = 0; i < 3; i++) {
        const t = time + i * 0.012;
        g.setValueAtTime(0.9, t);
        g.exponentialRampToValueAtTime(0.1, t + 0.01);
      }
      g.setValueAtTime(0.7, time + 0.036);
      g.exponentialRampToValueAtTime(0.0001, time + 0.036 + tail);

      noiseSource(time, 0.04 + tail).connect(bp).connect(env).connect(dest);
    },
  };

  audio.playDrum = function (track, time) {
    const voice = drumVoices[track.voice];
    if (voice) voice(time, channelFor(track), track.params);
  };

  // Play a drum right now (used when clicking steps or row labels).
  audio.previewDrum = function (track) {
    const ctx = audio.ensureContext();
    audio.playDrum(track, ctx.currentTime + 0.01);
  };

  // ---------- Synth voice ----------
  // Oscillator -> lowpass filter -> ADSR envelope -> track channel.
  const SYNTH_PEAK = 0.25;
  const CURVE_RATE = 500;     // envelope points per second (2 ms apart)
  const CURVE_MAX_POINTS = 8000;

  const synthNoteListeners = []; // (track, time, gate) -> e.g. editor playhead
  audio.onSynthNote = function (fn) { synthNoteListeners.push(fn); };

  // Sample the shared envelope shape into an array Web Audio can play back.
  // Covers the whole voice: note-on, through the held gate, to end of release.
  function envelopeCurve(p, gate) {
    const total = gate + p.release;
    const n = Math.min(CURVE_MAX_POINTS, Math.max(16, Math.ceil(total * CURVE_RATE)));
    const curve = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      curve[i] = SYNTH_PEAK * DAW.envelope.levelAt(p, (i / (n - 1)) * total, gate);
    }
    return curve;
  }

  audio.playSynth = function (track, midi, time, duration) {
    const ctx = audio.ctx;
    const p = track.params;
    const gate = Math.max(0.01, duration);
    const end = time + gate + p.release;

    const osc = ctx.createOscillator();
    osc.type = p.wave;
    osc.frequency.value = DAW.midiToFreq(midi);

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = p.cutoff;
    filter.Q.value = 1;

    const env = ctx.createGain();
    env.gain.value = 0;
    env.gain.setValueCurveAtTime(envelopeCurve(p, gate), time, gate + p.release);

    osc.connect(filter).connect(env).connect(channelFor(track));
    osc.start(time);
    osc.stop(end + 0.05);

    for (const fn of synthNoteListeners) fn(track, time, gate);
  };

  // Play a note right now (clicking piano keys, placing notes, editing).
  audio.previewSynth = function (track, midi, duration = 0.25) {
    const ctx = audio.ensureContext();
    audio.playSynth(track, midi, ctx.currentTime + 0.01, duration);
  };

  // ---------- Metronome ----------
  // Short sine blip. Accented (higher) on beat 1.
  audio.playClick = function (time, accent) {
    const ctx = audio.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.value = accent ? 1600 : 1000;

    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.exponentialRampToValueAtTime(accent ? 0.6 : 0.35, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.05);

    osc.connect(gain);
    gain.connect(audio.master);
    osc.start(time);
    osc.stop(time + 0.06);
  };

  DAW.audio = audio;
})(window.DAW);
