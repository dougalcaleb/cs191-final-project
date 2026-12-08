// Project data model and shared helpers.
// Every script attaches to the single global DAW namespace (no ES modules,
// so index.html works when opened straight from disk).
window.DAW = window.DAW || {};

(function (DAW) {
  const BPM_MIN = 40;
  const BPM_MAX = 240;
  const LOOP_STEPS = 16; // 1 bar of 16th notes

  DAW.limits = { BPM_MIN, BPM_MAX };

  let nextTrackId = 1;

  // Drum track. params are 0..1 and each voice maps them to its own ranges.
  DAW.createDrumTrack = function (name, voice, color) {
    return {
      id: nextTrackId++,
      kind: 'drum',
      name,
      voice,                 // 'kick' | 'snare' | 'hat' | 'clap'
      color,
      steps: new Array(LOOP_STEPS).fill(false),
      volume: 0.8,
      mute: false,
      solo: false,
      params: { tone: 0.5, decay: 0.5 },
    };
  };

  // Synth sound presets. Picking one copies these into track.params,
  // which the knobs and envelope editor can then tweak.
  //
  // Envelope (ADSR): attack, decay and release are seconds; sustain is a
  // level 0..1 of the peak. Each timed stage has a curve: 'linear' or 'exp'.
  // Fields are kept flat (not nested) so the shallow copy `{ ...preset }`
  // gives every track its own envelope instead of a shared object.
  DAW.PRESETS = {
    bass: {
      wave: 'sawtooth', cutoff: 900,
      attack: 0.005, decay: 0.15, sustain: 0.7, release: 0.12,
      attackCurve: 'linear', decayCurve: 'exp', releaseCurve: 'exp',
    },
    lead: {
      wave: 'square', cutoff: 3200,
      attack: 0.01, decay: 0.3, sustain: 0.6, release: 0.2,
      attackCurve: 'linear', decayCurve: 'exp', releaseCurve: 'exp',
    },
    pad: {
      wave: 'triangle', cutoff: 2000,
      attack: 0.25, decay: 0.5, sustain: 0.8, release: 0.6,
      attackCurve: 'linear', decayCurve: 'linear', releaseCurve: 'exp',
    },
  };

  // Synth track. Notes: { pitch (MIDI number), start (step), length (steps) }.
  // `octave` is the lowest octave shown in the 2-octave piano roll.
  DAW.createSynthTrack = function (name, preset, color, octave) {
    return {
      id: nextTrackId++,
      kind: 'synth',
      name,
      preset,
      color,
      octave,
      notes: [],
      volume: 0.8,
      mute: false,
      solo: false,
      params: { ...DAW.PRESETS[preset] },
    };
  };

  const bass = DAW.createSynthTrack('Bass', 'bass', '#c58cf2', 2);
  const lead = DAW.createSynthTrack('Lead', 'lead', '#f28fb0', 4);

  DAW.project = {
    bpm: 76,
    loopSteps: LOOP_STEPS,
    stepsPerBeat: 4,
    masterVolume: 0.76,
    metronome: false,
    selectedTrackId: bass.id, // track shown in the sound panel
    rollTrackId: bass.id,     // synth track shown in the piano roll
    tracks: [
      DAW.createDrumTrack('Kick', 'kick', '#4fd1a5'),
      DAW.createDrumTrack('Snare', 'snare', '#f2b84b'),
      DAW.createDrumTrack('Hi-hat', 'hat', '#6ea8fe'),
      bass,
      lead,
    ],
  };

  // ---------- Demo loop so Play works immediately ----------
  const [kick, snare, hat] = DAW.project.tracks;
  const setSteps = (track, list) => list.forEach((i) => { track.steps[i] = true; });
  setSteps(kick, [0, 3, 4, 7, 8, 11, 12]);
  setSteps(snare, [1, 9]);
  setSteps(hat, [1, 5, 9, 13]);

  // Drum sounds: a deep, boomy kick sitting a little louder than the rest.
  kick.volume = 1;
  kick.params = { tone: 0.2, decay: 0.9 };
  snare.params = { tone: 0.42, decay: 0.64 };
  hat.params = { tone: 0.5, decay: 0.67 };

  // Several notes starting together. pitch = MIDI number (C4 = 60, A4 = 69).
  const chord = (start, length, pitches) =>
    pitches.map((pitch) => ({ pitch, start, length }));

  bass.notes = [
    ...chord(0, 4, [37, 42, 49]),  // C#2 F#2 C#3
    ...chord(4, 4, [34, 39, 46]),  // A#1 D#2 A#2
    ...chord(8, 4, [36, 44, 48]),  // C2  G#2 C3
    ...chord(12, 4, [37, 44, 49]), // C#2 G#2 C#3
  ];
  lead.notes = [
    ...chord(0, 3, [68, 70]),      // G#4 A#4
    ...chord(3, 1, [65, 72, 77]),  // F4 C5 F5
    ...chord(4, 4, [61, 73]),      // C#4 C#5
    ...chord(4, 1, [66, 78]),      // F#4 F#5 grace notes
    ...chord(8, 4, [60, 72]),      // C4 C5
    ...chord(11, 1, [68, 80]),     // G#4 G#5 pickup
    ...chord(12, 4, [56, 68]),     // G#3 G#4 (G#3 sits below the roll's visible range)
    ...chord(12, 1, [65, 77]),     // F4 F5
  ];

  // Hand-tuned sounds: both synths start from a preset, then get tweaked.
  bass.preset = 'custom';
  Object.assign(bass.params, {
    cutoff: 1024,
    attack: 0.053, decay: 2, sustain: 0.4, release: 0.15,
    attackCurve: 'linear', decayCurve: 'exp', releaseCurve: 'linear',
  });

  lead.preset = 'custom';
  lead.params = { ...DAW.PRESETS.pad, attack: 0.029 }; // a pad with a snappier attack
  lead.volume = 0.78;

  // ---------- Clear / undo helpers ----------
  DAW.hasPatterns = function () {
    return DAW.project.tracks.some((t) =>
      t.kind === 'drum' ? t.steps.some(Boolean) : t.notes.length > 0);
  };

  DAW.snapshotPatterns = function () {
    return DAW.project.tracks.map((t) => ({
      id: t.id,
      steps: t.steps ? [...t.steps] : null,
      notes: t.notes ? t.notes.map((n) => ({ ...n })) : null,
    }));
  };

  DAW.restorePatterns = function (snapshot) {
    for (const saved of snapshot) {
      const track = DAW.findTrack(saved.id);
      if (!track) continue;
      if (saved.steps) track.steps = saved.steps;
      if (saved.notes) track.notes = saved.notes;
    }
  };

  // Empties every pattern but keeps sounds, volumes and mute/solo.
  DAW.clearPatterns = function () {
    for (const t of DAW.project.tracks) {
      if (t.kind === 'drum') t.steps.fill(false);
      else t.notes = [];
    }
  };

  // A track is silent if muted, or if any other track is soloed and it isn't.
  DAW.isSilent = function (track) {
    const anySolo = DAW.project.tracks.some((t) => t.solo);
    return track.mute || (anySolo && !track.solo);
  };

  DAW.drumTracks = function () {
    return DAW.project.tracks.filter((t) => t.kind === 'drum');
  };

  DAW.synthTracks = function () {
    return DAW.project.tracks.filter((t) => t.kind === 'synth');
  };

  // ---------- Pitch helpers ----------
  const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];

  DAW.midiToFreq = function (midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  };

  // 60 -> "C4"
  DAW.noteName = function (midi) {
    return NOTE_NAMES[midi % 12] + (Math.floor(midi / 12) - 1);
  };

  DAW.isBlackKey = function (midi) {
    return NOTE_NAMES[midi % 12].length > 1;
  };

  DAW.findTrack = function (id) {
    return DAW.project.tracks.find((t) => t.id === id);
  };

  DAW.clampBpm = function (value) {
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return DAW.project.bpm;
    return Math.min(BPM_MAX, Math.max(BPM_MIN, n));
  };

  // Seconds per step (a 16th note at the current tempo).
  DAW.stepDuration = function () {
    return 60 / DAW.project.bpm / DAW.project.stepsPerBeat;
  };
})(window.DAW);
