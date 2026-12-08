// Piano roll for the selected synth track: 2 octaves (24 rows) x loopSteps.
// Click an empty spot to add a note (drag right to lengthen it), drag a
// note's right edge to resize it, click a note to delete it.
(function (DAW) {
  const { project, audio } = DAW;
  const ROWS = 24;
  const OCTAVE_MIN = 1;
  const OCTAVE_MAX = 6;

  const root = document.getElementById('piano-roll');

  let area = null;        // the note grid (pointer target)
  let notesLayer = null;
  let playheadEl = null;
  let hiddenHint = null;
  let rulerCells = [];
  let currentStep = -1;
  let drag = null;        // { track, note } while creating/resizing a note

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function selectedTrack() {
    const t = DAW.findTrack(project.rollTrackId);
    return t && t.kind === 'synth' ? t : DAW.synthTracks()[0];
  }

  const lowPitch = (track) => 12 * (track.octave + 1); // C of track.octave
  const topPitch = (track) => lowPitch(track) + ROWS - 1;

  // ---------- Rendering ----------
  function render() {
    const track = selectedTrack();
    root.innerHTML = '';
    rulerCells = [];
    if (!track) {
      root.appendChild(el('p', 'placeholder', 'No synth track.'));
      return;
    }

    const steps = project.loopSteps;
    root.style.setProperty('--steps', steps);
    root.style.setProperty('--spb', project.stepsPerBeat);
    root.style.setProperty('--rows', ROWS);
    root.style.setProperty('--track-color', track.color);
    root.classList.toggle('is-silent', DAW.isSilent(track));

    // Header: synth track tabs + octave controls
    const header = el('div', 'roll-header');
    const tabs = el('div', 'synth-tabs');
    for (const t of DAW.synthTracks()) {
      const tab = el('div', 'synth-tab');
      tab.style.setProperty('--track-color', t.color);
      tab.classList.toggle('is-open', t.id === track.id);
      tab.classList.toggle('is-selected', t.id === project.selectedTrackId);
      tab.classList.toggle('is-silent', DAW.isSilent(t));

      const name = el('button', 'synth-tab-name', t.name);
      name.type = 'button';
      name.title = `Edit ${t.name}`;
      name.dataset.focusKey = `sel-${t.id}`;
      name.setAttribute('aria-pressed', t.id === track.id ? 'true' : 'false');
      name.addEventListener('click', () => DAW.tracks.selectTrack(t.id));
      tab.append(name, DAW.tracks.muteSoloButtons(t));
      tabs.appendChild(tab);
    }
    header.appendChild(tabs);

    const octDown = el('button', 'icon-btn', '▼');
    octDown.type = 'button';
    octDown.setAttribute('aria-label', 'Octave down');
    octDown.disabled = track.octave <= OCTAVE_MIN;
    octDown.addEventListener('click', () => shiftOctave(track, -1));

    const octUp = el('button', 'icon-btn', '▲');
    octUp.type = 'button';
    octUp.setAttribute('aria-label', 'Octave up');
    octUp.disabled = track.octave >= OCTAVE_MAX;
    octUp.addEventListener('click', () => shiftOctave(track, 1));

    const range = el('span', 'roll-range',
      `${DAW.noteName(lowPitch(track))}–${DAW.noteName(topPitch(track))}`);

    const octave = el('div', 'octave-controls');
    hiddenHint = el('span', 'roll-hint');
    octave.append(hiddenHint, octDown, range, octUp);
    header.appendChild(octave);
    root.appendChild(header);

    // Body: [corner | ruler] / [keys | note area]
    const body = el('div', 'roll-body');

    body.appendChild(el('div', 'grid-corner'));
    const ruler = el('div', 'roll-ruler');
    for (let i = 0; i < steps; i++) {
      const cell = el('div', 'ruler-cell');
      if (i % project.stepsPerBeat === 0) {
        cell.classList.add('beat-start');
        cell.textContent = i / project.stepsPerBeat + 1;
      }
      ruler.appendChild(cell);
      rulerCells.push(cell);
    }
    body.appendChild(ruler);

    const keys = el('div', 'roll-keys');
    area = el('div', 'roll-area');
    const rows = el('div', 'roll-rows');

    for (let r = 0; r < ROWS; r++) {
      const pitch = topPitch(track) - r;
      const black = DAW.isBlackKey(pitch);
      const isC = pitch % 12 === 0;

      const key = el('button', 'roll-key' + (black ? ' black' : '') + (isC ? ' is-c' : ''));
      key.type = 'button';
      key.textContent = isC ? DAW.noteName(pitch) : '';
      key.setAttribute('aria-label', `Play ${DAW.noteName(pitch)}`);
      key.addEventListener('click', () => audio.previewSynth(track, pitch));
      keys.appendChild(key);

      rows.appendChild(el('div', 'roll-row' + (black ? ' black' : '') + (isC ? ' is-c' : '')));
    }

    notesLayer = el('div', 'roll-notes');
    playheadEl = el('div', 'roll-playhead');
    area.append(rows, notesLayer, playheadEl);
    attachPointerHandlers(area);

    body.append(keys, area);
    root.appendChild(body);

    renderNotes();
    setPlayhead(currentStep);
  }

  function renderNotes() {
    const track = selectedTrack();
    if (!track || !notesLayer) return;
    const steps = project.loopSteps;
    const top = topPitch(track);
    const low = lowPitch(track);
    let above = 0;
    let below = 0;

    notesLayer.innerHTML = '';
    track.notes.forEach((note, index) => {
      if (note.pitch > top) { above++; return; }
      if (note.pitch < low) { below++; return; }
      const row = top - note.pitch;
      const n = el('div', 'note');
      n.dataset.index = index;
      n.title = `${DAW.noteName(note.pitch)} (click to delete)`;
      n.style.left = `calc(${(note.start * 100) / steps}% + 1px)`;
      n.style.width = `calc(${(note.length * 100) / steps}% - 2px)`;
      n.style.top = `calc(${(row * 100) / ROWS}% + 1px)`;
      n.style.height = `calc(${100 / ROWS}% - 2px)`;
      const handle = el('div', 'note-handle');
      handle.title = 'Drag to resize';
      n.appendChild(handle);
      notesLayer.appendChild(n);
    });

    // Let the user know about notes outside the visible two octaves.
    const parts = [];
    if (above) parts.push(`${above} note${above > 1 ? 's' : ''} above ▲`);
    if (below) parts.push(`${below} note${below > 1 ? 's' : ''} below ▼`);
    hiddenHint.textContent = parts.join(' · ');
  }

  function shiftOctave(track, delta) {
    track.octave = Math.min(OCTAVE_MAX, Math.max(OCTAVE_MIN, track.octave + delta));
    render();
  }

  // ---------- Editing ----------
  function cellAt(e) {
    const rect = area.getBoundingClientRect();
    const steps = project.loopSteps;
    const step = Math.floor(((e.clientX - rect.left) / rect.width) * steps);
    const row = Math.floor(((e.clientY - rect.top) / rect.height) * ROWS);
    return {
      step: Math.min(steps - 1, Math.max(0, step)),
      row: Math.min(ROWS - 1, Math.max(0, row)),
    };
  }

  // A note may extend to the loop end or the next note at the same pitch.
  function maxLength(track, note) {
    let limit = project.loopSteps - note.start;
    for (const other of track.notes) {
      if (other !== note && other.pitch === note.pitch && other.start > note.start) {
        limit = Math.min(limit, other.start - note.start);
      }
    }
    return limit;
  }

  function attachPointerHandlers(target) {
    target.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      const track = selectedTrack();
      const noteEl = e.target.closest('.note');

      if (noteEl) {
        const index = Number(noteEl.dataset.index);
        if (e.target.classList.contains('note-handle')) {
          drag = { track, note: track.notes[index] };
          target.setPointerCapture(e.pointerId);
        } else {
          track.notes.splice(index, 1);
          renderNotes();
        }
        return;
      }

      const { step, row } = cellAt(e);
      const note = { pitch: topPitch(track) - row, start: step, length: 1 };
      track.notes.push(note);
      renderNotes();
      if (!DAW.scheduler.isPlaying) audio.previewSynth(track, note.pitch);
      drag = { track, note };
      target.setPointerCapture(e.pointerId);
    });

    target.addEventListener('pointermove', (e) => {
      if (!drag) return;
      const { step } = cellAt(e);
      const length = Math.min(maxLength(drag.track, drag.note), Math.max(1, step - drag.note.start + 1));
      if (length !== drag.note.length) {
        drag.note.length = length;
        renderNotes();
      }
    });

    const end = () => { drag = null; };
    target.addEventListener('pointerup', end);
    target.addEventListener('pointercancel', end);
  }

  // ---------- Playhead ----------
  function setPlayhead(step) {
    if (currentStep >= 0 && rulerCells[currentStep]) {
      rulerCells[currentStep].classList.remove('is-current');
    }
    currentStep = step;
    if (!playheadEl) return;
    if (step >= 0) {
      if (rulerCells[step]) rulerCells[step].classList.add('is-current');
      playheadEl.style.left = `${(step * 100) / project.loopSteps}%`;
      playheadEl.hidden = false;
    } else {
      playheadEl.hidden = true;
    }
  }

  // ---------- Scheduling ----------
  // Book every synth note that starts on this step.
  function scheduleStep(step, time, stepDur) {
    for (const track of DAW.synthTracks()) {
      for (const note of track.notes) {
        if (note.start === step) audio.playSynth(track, note.pitch, time, note.length * stepDur);
      }
    }
  }

  DAW.pianoRoll = { render, setPlayhead, scheduleStep };
})(window.DAW);
