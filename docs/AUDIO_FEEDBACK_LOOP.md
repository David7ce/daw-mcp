# Audio feedback loop: compose, render, analyze, revise

daw-mcp does the first two steps. Analysis is **not** done here: it uses an existing offline
tool, so there is no audio-analysis code in this repo. Verified on Windows 11 + Bitwig 6.1.10.

## 1. Compose (daw-mcp)

`batch_create_clips` + `batch_set_notes` on a track that has a sounding instrument.

## 2. Render (daw-mcp, real time)

```
master_recording {action: "start"}
launch_clip {trackIndex, slotIndex}
...wait for the clip length (beats * 60 / bpm) plus the release tail...
stop_clip {trackIndex}
master_recording {action: "stop"}
```

Bitwig writes `<project folder>\master-recordings\<project> - <date time>.wav` (24-bit, 48 kHz,
the whole master output). A looping clip keeps playing until `stop_clip`, so the file can hold
the pattern more than once. The recording is real time only.

## 3. Analyze (existing tool: `bitwig-agent audio analyze`, offline)

[bitwig-agent](https://github.com/BANANASJIM/bitwig-agent) (MIT) ships an offline audio analyzer
that needs **no Bitwig and no extension**; only its optional `audio` extra (numpy, scipy, soundfile).
Install it once, isolated, and never run `bitwig-agent-install` (that would add a second Bitwig bridge):

```powershell
uv tool install "bitwig-agent[audio]"
bitwig-agent audio analyze --path="<file.wav>" --mode=loudness
```

Modes: `loudness` (BS.1770-4 LUFS, true peak, loudness range), `level` (peak/RMS/silence per
window), `onsets` (note onset times), `mono_pitch` (pitch per onset, for monophonic material),
`bands` (sub/low/mid/high/air energy, spectral centroid, strongest spectral peaks with note names,
optional key and spectrogram PNG). Pass `--bpm` to align windows or the 16th grid to the project.

Measured on the test render (Polysynth, C4-E4-G4-C5 at 110 BPM, looped twice): peak -22.5 dBFS,
integrated -29.6 LUFS, 8 onsets 0.545 s apart (one beat), pitches 60/64/67/72 recovered exactly,
spectral peaks at C4, E4, G4, C5.

## 4. Revise

Compare what was written with what was measured (onsets vs the 16th grid, pitches vs the notes,
LUFS vs a target) and edit the clip. Three different judgements, never conflated:

1. **The MIDI is valid**: readback of `batch_get_notes` equals what was written.
2. **The composition is coherent**: harmony and rhythm; `get_clip_stats` and the music analysis.
3. **It sounds good**: only a listener decides. The numbers above check level, timing, pitch and
   spectrum; they cannot judge taste, mix balance or timbre.
