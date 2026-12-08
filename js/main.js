// Wires the UI to the state, audio engine and scheduler.
(function (DAW) {
  const { project, scheduler, audio, sequencer, pianoRoll } = DAW;

  const playBtn = document.getElementById('play-btn');
  const bpmInput = document.getElementById('bpm-input');
  const bpmSlider = document.getElementById('bpm-slider');
  const masterVol = document.getElementById('master-vol');
  const metronomeToggle = document.getElementById('metronome-toggle');

  // ---------- Transport ----------
  function updatePlayButton() {
    const playing = scheduler.isPlaying;
    playBtn.classList.toggle('is-playing', playing);
    playBtn.setAttribute('aria-label', playing ? 'Stop' : 'Play');
  }

  playBtn.addEventListener('click', () => {
    scheduler.toggle();
    updatePlayButton();
  });

  // Space toggles play, unless the user is typing in a field or has a
  // button focused (where Space should activate that button instead).
  document.addEventListener('keydown', (e) => {
    if (e.code !== 'Space') return;
    const tag = e.target.tagName;
    if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || tag === 'BUTTON') return;
    e.preventDefault();
    scheduler.toggle();
    updatePlayButton();
  });

  // ---------- BPM ----------
  function setBpm(value) {
    project.bpm = DAW.clampBpm(value);
    bpmInput.value = project.bpm;
    bpmSlider.value = project.bpm;
  }

  // While typing, apply valid in-range values live; clamp on commit.
  bpmInput.addEventListener('input', () => {
    const n = Number(bpmInput.value);
    if (n >= DAW.limits.BPM_MIN && n <= DAW.limits.BPM_MAX) {
      project.bpm = Math.round(n);
      bpmSlider.value = project.bpm;
    }
  });
  bpmInput.addEventListener('change', () => setBpm(bpmInput.value));
  bpmSlider.addEventListener('input', () => setBpm(bpmSlider.value));

  // ---------- Master volume / metronome ----------
  masterVol.addEventListener('input', () => audio.setMasterVolume(Number(masterVol.value)));
  metronomeToggle.addEventListener('change', () => {
    project.metronome = metronomeToggle.checked;
  });

  // ---------- Clear (with a short-lived undo) ----------
  const clearBtn = document.getElementById('clear-btn');
  const UNDO_MS = 6000;
  let undoSnapshot = null;
  let undoTimer = null;

  function endUndo() {
    clearTimeout(undoTimer);
    undoSnapshot = null;
    clearBtn.textContent = 'Clear';
    clearBtn.classList.remove('is-undo');
  }

  clearBtn.addEventListener('click', () => {
    if (undoSnapshot) {
      DAW.restorePatterns(undoSnapshot);
      endUndo();
      DAW.tracks.refresh();
      return;
    }
    if (!DAW.hasPatterns()) return;
    undoSnapshot = DAW.snapshotPatterns();
    DAW.clearPatterns();
    DAW.tracks.refresh();
    clearBtn.textContent = 'Undo clear';
    clearBtn.classList.add('is-undo');
    undoTimer = setTimeout(endUndo, UNDO_MS);
  });

  // ---------- Scheduler hooks ----------
  scheduler.onStep((step, time, stepDur) => {
    if (project.metronome && step % project.stepsPerBeat === 0) {
      audio.playClick(time, step === 0);
    }
    sequencer.scheduleStep(step, time);
    pianoRoll.scheduleStep(step, time, stepDur);
  });

  scheduler.onDraw((step) => {
    sequencer.setPlayhead(step);
    pianoRoll.setPlayhead(step);
  });

  // ---------- Init ----------
  setBpm(project.bpm);
  masterVol.value = project.masterVolume;
  metronomeToggle.checked = project.metronome;
  DAW.tracks.refresh(); // drum grid, piano roll and sound panel
  updatePlayButton();
})(window.DAW);
