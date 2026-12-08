# Mini DAW

Sketch loops in the browser: a drum step sequencer, a piano roll and two synths with editable envelopes. No install, no build step, no dependencies.

**Try it:** https://dougalcaleb.github.io/cs191-final-project/

## Features

- **Drums**: 16-step grid with kick, snare, hi-hat and clap voices, each with tone and decay.
- **Piano roll**: draw notes for the Bass and Lead synths across a 2-octave range, shifting octaves as needed.
- **Synth sound**: waveform, filter cutoff, and presets (Bass, Lead, Pad).
- **ADSR envelope editor**: drag the handles on the envelope graph to shape attack, decay, sustain and release. Switch each stage between linear and exponential curves. While the loop plays, a dot follows each sounding note along the curve.
- **Transport**: tempo (40–240 BPM), master volume, metronome, per-track volume, mute and solo, and Clear with undo.

## Using the envelope editor

Select a synth (Bass or Lead) to show its envelope in the sidebar.

| Handle | Drag to change |
|---|---|
| First (peak) | Attack time |
| Middle (corner) | Decay time (left/right) and sustain level (up/down) |
| Last | Release time |

Keyboard: Tab to the A / D / S / R values under the graph and use the arrow keys (hold Shift for bigger steps; Home/End jump to the limits). The **Lin/Exp** buttons switch each stage's curve. A preview note plays after each edit.

## Shortcuts

| Key | Action |
|---|---|
| Space | Play / stop |

## Run locally

Open `index.html` in a browser. Everything runs from the file. There's no server or build.

## How it works

Plain HTML, CSS and JavaScript on the Web Audio API. All scripts share one global `DAW` object (no ES modules), which is why the page also works straight from disk.

| File | Role |
|---|---|
| `js/state.js` | Project data, presets and the default loop |
| `js/envelope.js` | ADSR math. `levelAt()` defines the envelope shape for both the audio and the editor graph. |
| `js/audio.js` | Audio engine: drum voices, synth voice, channels, metronome |
| `js/scheduler.js` | Lookahead clock that schedules notes on the audio clock |
| `js/envelope-editor.js` | Canvas envelope editor with draggable handles |
| `js/tracks.js` | Sound panel, track selection, mute/solo |
| `js/sequencer.js` | Drum step grid |
| `js/pianoroll.js` | Piano roll |
| `js/main.js` | Transport controls and startup |

The synth envelope is sampled from `levelAt()` into a gain curve (`setValueCurveAtTime`), so the curve drawn in the editor is the one you hear, including notes released before their attack finishes.
