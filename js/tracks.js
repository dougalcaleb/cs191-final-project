// Track selection, mute/solo buttons, and the sound panel (sidebar) for
// the selected track: volume, sound/preset and knobs.
(function (DAW) {
  const { project, audio } = DAW;
  const panel = document.getElementById('track-panel');

  const DRUM_VOICES = [
    { value: 'kick', label: 'Kick' },
    { value: 'snare', label: 'Snare' },
    { value: 'hat', label: 'Hi-hat' },
    { value: 'clap', label: 'Clap' },
  ];
  const PRESET_OPTIONS = [
    { value: 'bass', label: 'Bass' },
    { value: 'lead', label: 'Lead' },
    { value: 'pad', label: 'Pad' },
  ];
  const WAVES = [
    { value: 'sine', label: 'Sine' },
    { value: 'triangle', label: 'Triangle' },
    { value: 'square', label: 'Square' },
    { value: 'sawtooth', label: 'Sawtooth' },
  ];

  // Cutoff slider is logarithmic: 0..1000 maps to 100 Hz..12 kHz.
  const CUTOFF_MIN = 100;
  const CUTOFF_RATIO = 120;
  const cutoffFromSlider = (v) => CUTOFF_MIN * Math.pow(CUTOFF_RATIO, v / 1000);
  const sliderFromCutoff = (f) => (Math.log(f / CUTOFF_MIN) / Math.log(CUTOFF_RATIO)) * 1000;

  const pct = (v) => `${Math.round(v * 100)}%`;
  const ms = (v) => (v < 1 ? `${Math.round(v * 1000)} ms` : `${v.toFixed(2)} s`);
  const hz = (v) => (v < 1000 ? `${Math.round(v)} Hz` : `${(v / 1000).toFixed(1)} kHz`);

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  // ---------- Selection + full refresh ----------
  // Re-renders every view, keeping keyboard focus on the same control.
  function refresh() {
    const active = document.activeElement;
    const key = active && active.dataset ? active.dataset.focusKey : null;
    DAW.sequencer.render();
    DAW.pianoRoll.render();
    renderPanel();
    if (key) {
      const again = document.querySelector(`[data-focus-key="${key}"]`);
      if (again) again.focus();
    }
  }

  function selectTrack(id) {
    const track = DAW.findTrack(id);
    if (!track) return;
    project.selectedTrackId = id;
    if (track.kind === 'synth') project.rollTrackId = id;
    refresh();
  }

  // ---------- Mute / solo ----------
  function muteSoloButtons(track) {
    const wrap = el('div', 'ms');
    const make = (prop, letter, verb) => {
      const b = el('button', `ms-btn ms-${prop}`, letter);
      b.type = 'button';
      b.dataset.focusKey = `${prop}-${track.id}`;
      b.title = `${verb} ${track.name}`;
      b.setAttribute('aria-label', `${verb} ${track.name}`);
      b.setAttribute('aria-pressed', track[prop] ? 'true' : 'false');
      b.classList.toggle('is-active', track[prop]);
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        track[prop] = !track[prop];
        audio.updateChannels();
        refresh();
      });
      return b;
    };
    wrap.append(make('mute', 'M', 'Mute'), make('solo', 'S', 'Solo'));
    return wrap;
  }

  // ---------- Panel controls ----------
  let idCounter = 0;

  function selectControl(label, options, value, onChange) {
    const id = `ctl-${++idCounter}`;
    const row = el('div', 'ctl');
    const lab = el('label', 'ctl-label', label);
    lab.htmlFor = id;
    const sel = el('select', 'ctl-select');
    sel.id = id;
    for (const o of options) {
      const opt = el('option', null, o.label);
      opt.value = o.value;
      sel.appendChild(opt);
    }
    sel.value = value;
    sel.addEventListener('change', () => onChange(sel.value));
    row.append(lab, sel);
    return row;
  }

  // Range slider with a live value readout.
  function sliderControl(label, { min, max, step, value }, format, onInput) {
    const id = `ctl-${++idCounter}`;
    const row = el('div', 'ctl');
    const head = el('div', 'ctl-head');
    const lab = el('label', 'ctl-label', label);
    lab.htmlFor = id;
    const out = el('output', 'ctl-value');
    out.htmlFor = id;
    head.append(lab, out);

    const input = el('input', 'ctl-range');
    input.type = 'range';
    input.id = id;
    input.min = min;
    input.max = max;
    input.step = step;
    input.value = value;
    out.textContent = format(Number(value));
    input.addEventListener('input', () => {
      const v = Number(input.value);
      out.textContent = format(onInput(v));
    });
    row.append(head, input);
    return row;
  }

  function renderPanel() {
    const track = DAW.findTrack(project.selectedTrackId);
    panel.innerHTML = '';
    if (!track) return;
    panel.style.setProperty('--track-color', track.color);

    const header = el('div', 'panel-header');
    header.appendChild(el('h2', 'panel-title', track.name));
    header.appendChild(el('span', 'panel-kind', track.kind === 'drum' ? 'Drum' : 'Synth'));
    panel.appendChild(header);

    panel.appendChild(sliderControl('Volume',
      { min: 0, max: 1, step: 0.01, value: track.volume }, pct, (v) => {
        track.volume = v;
        audio.updateChannels();
        return v;
      }));

    if (track.kind === 'drum') {
      panel.appendChild(selectControl('Sound', DRUM_VOICES, track.voice, (v) => {
        track.voice = v;
        audio.previewDrum(track);
      }));
      panel.appendChild(sliderControl('Tone',
        { min: 0, max: 1, step: 0.01, value: track.params.tone }, pct, (v) => {
          track.params.tone = v;
          return v;
        }));
      panel.appendChild(sliderControl('Decay',
        { min: 0, max: 1, step: 0.01, value: track.params.decay }, pct, (v) => {
          track.params.decay = v;
          return v;
        }));
    } else {
      // Tweaking any knob turns the preset into "Custom".
      const presetOptions = track.preset === 'custom'
        ? [...PRESET_OPTIONS, { value: 'custom', label: 'Custom' }]
        : PRESET_OPTIONS;
      const markCustom = () => {
        if (track.preset !== 'custom') {
          track.preset = 'custom';
          const sel = panel.querySelector('.ctl-select');
          const opt = el('option', null, 'Custom');
          opt.value = 'custom';
          sel.appendChild(opt);
          sel.value = 'custom';
        }
      };

      panel.appendChild(selectControl('Preset', presetOptions, track.preset, (v) => {
        if (v === 'custom') return;
        track.preset = v;
        track.params = { ...DAW.PRESETS[v] };
        renderPanel();
        previewSelected();
      }));
      panel.appendChild(selectControl('Wave', WAVES, track.params.wave, (v) => {
        track.params.wave = v;
        markCustom();
        previewSelected();
      }));
      panel.appendChild(sliderControl('Cutoff',
        { min: 0, max: 1000, step: 1, value: sliderFromCutoff(track.params.cutoff) },
        () => hz(track.params.cutoff), (v) => {
          track.params.cutoff = cutoffFromSlider(v);
          markCustom();
        }));
      panel.appendChild(sliderControl('Attack',
        { min: 0, max: 1, step: 0.005, value: track.params.attack }, ms, (v) => {
          track.params.attack = v;
          markCustom();
          return v;
        }));
      panel.appendChild(sliderControl('Release',
        { min: 0.02, max: 2, step: 0.01, value: track.params.release }, ms, (v) => {
          track.params.release = v;
          markCustom();
          return v;
        }));
    }

    const preview = el('button', 'preview-btn', 'Preview sound');
    preview.type = 'button';
    preview.addEventListener('click', previewSelected);
    panel.appendChild(preview);

    panel.appendChild(el('p', 'panel-hint',
      'Click a drum name or synth tab to edit its sound.'));
  }

  function previewSelected() {
    const track = DAW.findTrack(project.selectedTrackId);
    if (!track) return;
    if (track.kind === 'drum') audio.previewDrum(track);
    else audio.previewSynth(track, 12 * (track.octave + 1) + 12); // C an octave up
  }

  DAW.tracks = { selectTrack, muteSoloButtons, refresh, renderPanel };
})(window.DAW);
