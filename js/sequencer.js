// Drum step-sequencer grid: a ruler row plus one row of step buttons per
// drum track. Click toggles a step; click-and-drag paints across cells.
(function (DAW) {
  const { project, audio } = DAW;
  const grid = document.getElementById('step-grid');

  let columns = [];      // columns[step] = every cell in that column (ruler + rows)
  let currentStep = -1;
  let paint = null;      // { value } while a drag-paint is in progress

  function el(tag, className) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    return node;
  }

  function setCellState(cell, on) {
    cell.classList.toggle('is-on', on);
    cell.setAttribute('aria-pressed', on ? 'true' : 'false');
  }

  function render() {
    const steps = project.loopSteps;
    const spb = project.stepsPerBeat;
    grid.style.setProperty('--steps', steps);
    grid.innerHTML = '';
    columns = Array.from({ length: steps }, () => []);

    // Ruler row
    grid.appendChild(el('div', 'grid-corner'));
    for (let i = 0; i < steps; i++) {
      const cell = el('div', 'ruler-cell');
      if (i % spb === 0) {
        cell.classList.add('beat-start');
        cell.textContent = i / spb + 1;
      }
      grid.appendChild(cell);
      columns[i].push(cell);
    }

    // One row per drum track
    for (const track of DAW.drumTracks()) {
      const silent = DAW.isSilent(track);
      const head = el('div', 'row-head');
      head.style.setProperty('--track-color', track.color);
      head.classList.toggle('is-selected', project.selectedTrackId === track.id);
      head.classList.toggle('is-silent', silent);

      const label = el('button', 'row-label');
      label.type = 'button';
      label.textContent = track.name;
      label.title = `Edit and preview ${track.name}`;
      label.dataset.focusKey = `sel-${track.id}`;
      label.addEventListener('click', () => {
        DAW.tracks.selectTrack(track.id);
        audio.previewDrum(track);
      });
      head.append(label, DAW.tracks.muteSoloButtons(track));
      grid.appendChild(head);

      for (let i = 0; i < steps; i++) {
        const cell = el('button', 'step-cell');
        if (silent) cell.classList.add('is-silent');
        cell.type = 'button';
        cell.dataset.trackId = track.id;
        cell.dataset.step = i;
        cell.style.setProperty('--track-color', track.color);
        cell.setAttribute('aria-label', `${track.name} step ${i + 1}`);
        if (Math.floor(i / spb) % 2 === 1) cell.classList.add('alt-beat');
        setCellState(cell, track.steps[i]);
        grid.appendChild(cell);
        columns[i].push(cell);
      }
    }

    if (currentStep >= 0) setPlayhead(currentStep);
  }

  function cellInfo(cell) {
    return {
      track: DAW.findTrack(Number(cell.dataset.trackId)),
      step: Number(cell.dataset.step),
    };
  }

  function applyPaint(cell) {
    const { track, step } = cellInfo(cell);
    if (!track || track.steps[step] === paint.value) return;
    track.steps[step] = paint.value;
    setCellState(cell, paint.value);
  }

  // ---------- Mouse / touch: toggle + drag-paint ----------
  grid.addEventListener('pointerdown', (e) => {
    const cell = e.target.closest('.step-cell');
    if (!cell || e.button !== 0) return;
    e.preventDefault(); // no text selection while dragging
    const { track, step } = cellInfo(cell);
    paint = { value: !track.steps[step] };
    applyPaint(cell);
    // Audition the sound when switching a step on while stopped.
    if (paint.value && !DAW.scheduler.isPlaying) audio.previewDrum(track);
  });

  // elementFromPoint works for touch too, where pointerover doesn't fire
  // on other elements during a drag.
  grid.addEventListener('pointermove', (e) => {
    if (!paint) return;
    const target = document.elementFromPoint(e.clientX, e.clientY);
    const cell = target && target.closest('.step-cell');
    if (cell) applyPaint(cell);
  });

  const endPaint = () => { paint = null; };
  window.addEventListener('pointerup', endPaint);
  window.addEventListener('pointercancel', endPaint);

  // ---------- Keyboard: Enter/Space on a focused cell ----------
  // Mouse clicks are already handled on pointerdown; e.detail === 0 means
  // the click came from the keyboard.
  grid.addEventListener('click', (e) => {
    const cell = e.target.closest('.step-cell');
    if (!cell || e.detail !== 0) return;
    const { track, step } = cellInfo(cell);
    track.steps[step] = !track.steps[step];
    setCellState(cell, track.steps[step]);
    if (track.steps[step] && !DAW.scheduler.isPlaying) audio.previewDrum(track);
  });

  // ---------- Playhead ----------
  function setPlayhead(step) {
    if (currentStep >= 0 && columns[currentStep]) {
      for (const c of columns[currentStep]) c.classList.remove('is-current');
    }
    currentStep = step;
    if (step >= 0 && columns[step]) {
      for (const c of columns[step]) c.classList.add('is-current');
    }
  }

  // ---------- Scheduling ----------
  // Book every active drum step on the audio clock.
  function scheduleStep(step, time) {
    for (const track of DAW.drumTracks()) {
      if (track.steps[step]) audio.playDrum(track, time);
    }
  }

  DAW.sequencer = { render, setPlayhead, scheduleStep };
})(window.DAW);
