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
  // which the knobs (stage 4) can then tweak.
  DAW.PRESETS = {
    bass: { wave: 'sawtooth', cutoff: 900, attack: 0.005, release: 0.12 },
    lead: { wave: 'square', cutoff: 3200, attack: 0.01, release: 0.2 },
    pad: { wave: 'triangle', cutoff: 2000, attack: 0.25, release: 0.6 },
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
    bpm: 110,
    loopSteps: LOOP_STEPS,
    stepsPerBeat: 4,
    masterVolume: 0.8,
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

  // ---------- Demo loop (A minor) so Play works immediately ----------
  const [kick, snare, hat] = DAW.project.tracks;
  const setSteps = (track, list) => list.forEach((i) => { track.steps[i] = true; });
  setSteps(kick, [0, 8, 10]);
  setSteps(snare, [4, 12]);
  setSteps(hat, [0, 2, 4, 6, 8, 10, 12, 14, 15]);

  // pitch = MIDI number (A2 = 45, C3 = 48, A4 = 69, C5 = 72 ...)
  bass.notes = [
    { pitch: 45, start: 0, length: 2 },  // A2
    { pitch: 45, start: 3, length: 1 },  // A2
    { pitch: 48, start: 6, length: 2 },  // C3
    { pitch: 43, start: 8, length: 3 },  // G2
    { pitch: 40, start: 12, length: 2 }, // E2
    { pitch: 43, start: 14, length: 2 }, // G2
  ];
  lead.notes = [
    { pitch: 76, start: 0, length: 2 },  // E5
    { pitch: 74, start: 2, length: 2 },  // D5
    { pitch: 72, start: 4, length: 4 },  // C5
    { pitch: 69, start: 8, length: 2 },  // A4
    { pitch: 72, start: 10, length: 2 }, // C5
    { pitch: 71, start: 12, length: 4 }, // B4
  ];
  lead.volume = 0.5; // square waves are loud; sit the lead behind the beat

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
