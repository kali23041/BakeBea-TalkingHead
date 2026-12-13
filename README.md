<div align="center">

# BakeBea Studio

**A local desktop studio that turns one portrait photo and one voice recording into a lip-synced, gesturing talking-head video, entirely on your Mac.**

![Platform](https://img.shields.io/badge/platform-macOS%20(Apple%20silicon)-black)
![Electron](https://img.shields.io/badge/Electron-45.5.0-47848F?logo=electron&logoColor=white)
![JavaScript](https://img.shields.io/badge/JavaScript-ES%20modules-F7DF1E?logo=javascript&logoColor=black)
![Python](https://img.shields.io/badge/Python-3.11-3776AB?logo=python&logoColor=white)
![WebGL](https://img.shields.io/badge/rendering-WebGL%20%2B%20Core%20ML-555)
![Inference](https://img.shields.io/badge/inference-100%25%20local-2ea44f)

<img src="docs/images/01-source-portrait.jpg" alt="Sample studio portrait used as the input to BakeBea Studio" width="760">

<sub>The bundled sample portrait: the single input photo the pipeline animates.</sub>

</div>

---

## Overview

BakeBea Studio is an Electron application for Apple silicon Macs. You give it a portrait with a clear, front-facing face and an audio recording. It separates the person from the background, aligns mouth shapes to the speech, animates the head, face and arms, and exports an H.264 and AAC MP4 at 25 fps.

All inference runs on the local machine from model files on disk. There are no paid APIs and no cloud calls at run time. The app window also cancels every outgoing http and https request.

## How it works

Everything below is taken from the code in `ui/`, `engine/` and `main.cjs`.

**1. Source portrait** (shown at the top of this page)
The image is scaled so its longest side is at most 1920 px. MediaPipe Face Landmarker finds a single face (minimum detection confidence 0.35) and returns the landmarks used to place the mouth, eyes, brows and head pivot.

**2. Person cutout**

<p align="center">
  <img src="docs/images/02-person-cutout.png" alt="Portrait with the background removed, showing the separated person layer" width="620">
</p>

<p align="center"><sub>The person layer separated from the background. The editor can save it as a transparent PNG.</sub></p>

The person is segmented with two models and the stricter alpha wins: Apple Vision person segmentation (a small Objective-C helper, `engine/person-mask.m`) and the MediaPipe multiclass selfie segmenter. Edge pixels are colour-corrected against the reconstructed background. Fine hair and objects crossing the body can still affect the edges.

**3. Backdrop reconstruction**
The area hidden behind the person is filled once per portrait with LaMa running on Core ML (`engine/backdrop.py`). If the neural fill is unavailable, the editor falls back to an edge-filled background, and the tooltip on the background selector tells you which method was used.

**4. Joints and gestures**
MediaPipe Pose Landmarker and Hand Landmarker locate visible elbows, wrists and palms. Those joints drive arm and hand motion on vocal accents. Hand poses are limited to what is visible in the source photo.

**5. Speech analysis**

<p align="center">
  <img src="docs/images/03-face-frames.jpg" alt="Twelve close-up face frames of the same portrait with slightly different mouth shapes" width="620">
</p>

<p align="center"><sub>Close-up face frames of the animated portrait; the mouth shape changes from frame to frame as the voice plays.</sub></p>

The recording is converted by FFmpeg to 16 kHz mono PCM. The Rhubarb Lip Sync WebAssembly port (`lip-sync-engine`, phonetic recogniser) returns timed mouth cues. Mouth shapes A to H and X are mapped to jaw, lip-roundness and teeth parameters. A short-time energy curve at 25 fps drives expression and a rhythm model (`ui/rhythm.mjs`) that gives each vocal accent a nod, beat and head turn.

**6. Live WebGL preview**
A fragment shader (`ui/portrait.mjs`) warps the photo in real time: mouth and jaw, blinks, brows, head drift and tilt, breathing lift and arm rotation. The face landmark overlay can be shown on the paused source frame.

**7. Neural render and composite**
On Generate preview or Export, the animated body frames are piped to FFmpeg (x264, CRF 15). The Ampixa TalkingHead runtime then renders the face from the portrait and the audio with Core ML (`engine/render.py`). A final FFmpeg pass alpha-merges the generated head over the animated body using a feathered face mask and muxes the original soundtrack (x264 CRF 17, AAC 192 kbit/s, faststart).

Ready-made examples rendered with the app are in `exports/`.

### Architecture

~~~mermaid
flowchart LR
    A[Portrait photo] --> B[Face landmarks<br/>MediaPipe]
    A --> C[Person segmentation<br/>Apple Vision + MediaPipe]
    C --> D[Backdrop fill<br/>LaMa on Core ML]
    A --> E[Pose and hands<br/>MediaPipe]
    F[Voice recording] --> G[FFmpeg<br/>16 kHz mono]
    G --> H[Mouth cues<br/>Rhubarb WASM]
    B --> I[WebGL preview<br/>and body frames]
    C --> I
    D --> I
    E --> I
    H --> I
    I --> J[FFmpeg body.mp4]
    A --> K[TalkingHead<br/>Core ML face render]
    F --> K
    J --> L[FFmpeg composite<br/>head over body + audio]
    K --> L
    L --> M[MP4 export<br/>H.264 + AAC, 25 fps]
~~~

The Electron main process (`main.cjs`) owns every file and subprocess. The renderer (`ui/`) is sandboxed, loaded from a custom `studio://` protocol, restricted by a Content Security Policy, and talks to the main process only through the narrow API in `preload.cjs`. Renders are cancellable and run in a temporary working directory that is deleted on exit.

## Features

- Photo plus voice in, MP4 out, with a live preview and a rendered neural preview.
- Bundled sample portrait and sample voice, so the app is usable on first launch.
- Lip movement, head and expression, and hand gesture strength sliders.
- Background modes: Original, Soft focus and Solid color.
- Save the person as a transparent cutout PNG and the reconstructed background as a PNG.
- Optional face landmark overlay on the paused source frame.
- Voice timeline with waveform and seeking.
- Accepts mp3, m4a, wav, aiff, aif, ogg, flac, opus, mp4, aac and webm audio.
- Cancellable renders and atomic file saves.
- No network access from the app window.

## Tech stack

| Area | Technology |
| --- | --- |
| Desktop shell | Electron 45.5.0, electron-packager 20.3.1 |
| UI | Vanilla JavaScript ES modules, HTML, CSS, WebGL fragment shader |
| Vision | MediaPipe Tasks Vision 0.10.22-rc (face, pose, hand landmarkers and selfie multiclass segmenter) |
| Native helper | Objective-C using Apple Vision and Core Image (`engine/person-mask.m`) |
| Inpainting | LaMa (Core ML package) driven by Python with coremltools and Pillow |
| Talking-head model | Ampixa TalkingHead on Core ML (Python 3.11 virtual environment) |
| Speech | lip-sync-engine 2.0.1 (Rhubarb Lip Sync compiled to WebAssembly) |
| Video | FFmpeg (libx264, AAC) |

## Requirements

- A Mac with Apple silicon, running macOS 14 or later (the Core ML models need it).
- FFmpeg (found at `/opt/homebrew/bin/ffmpeg`, `/usr/local/bin/ffmpeg` or on `PATH`).
- [uv](https://github.com/astral-sh/uv), which provisions Python 3.11 for the engine.
- Python 3, Node.js with npm, and Git.
- Xcode Command Line Tools (the person-mask helper is compiled with `clang`).
- An internet connection for the one-time setup only.

## Setup and run

~~~sh
git clone https://github.com/kali23041/BakeBea-TalkingHead.git
cd BakeBea-TalkingHead

# 1. Install the offline runtime and model files (one time)
python3 engine/setup.py

# 2. Install the app dependencies
npm ci

# 3. Launch the studio
npm start
~~~

What `engine/setup.py` does: compiles `person-mask`, creates a Python 3.11 virtual environment with uv, installs Ampixa TalkingHead from a pinned commit, and downloads the TalkingHead and LaMa model files from pinned Hugging Face revisions. Downloads are checked against SHA-256 hashes where the source provides them. Everything goes into `~/Library/Application Support/BakeBea/engine`.

To build a macOS app bundle:

~~~sh
npm run package
~~~

This writes `BakeBea Studio` for darwin arm64 into `release/` (ignored by Git). The packaged app uses the separately installed engine runtime.

### Using the studio

1. Choose **Replace image** and pick a portrait with a clear face. Include wrists and elbows in the frame if you want hand gestures.
2. Choose **Replace audio** and pick a recording.
3. Adjust lip movement, head and expression, hand gestures and the background.
4. Choose **Generate preview**. Changing the portrait, voice or motion settings needs a new render.
5. Choose **Export MP4**.

## Configuration

BakeBea Studio has no configuration file and needs no secrets or API keys. Behaviour is set in the app:

| Setting | Range | Default |
| --- | --- | --- |
| Lip movement | 0 to 150 percent | 100 |
| Head and expression | 0 to 100 percent | 65 |
| Hand gestures | 0 to 100 percent | 80 |
| Background | Original, Soft focus, Solid color | Original |

Environment variables are set by the app itself for the render subprocess and do not need to be defined by you: `AMPIXA_TH_WEIGHTS` (points at the downloaded model files), `HF_HUB_OFFLINE`, `HF_HUB_DISABLE_TELEMETRY` and `PYTHONUNBUFFERED`.

## Project structure

~~~text
main.cjs          Electron main process: files, FFmpeg, render jobs, IPC
preload.cjs       Narrow, sandboxed API exposed to the UI
ui/               Studio interface, WebGL renderer, segmentation, rhythm model
engine/           setup.py, render.py (TalkingHead), backdrop.py (LaMa), person-mask.m
assets/           Sample portrait and voice, precomputed sample layers, MediaPipe models
exports/          Example videos rendered with the app
docs/images/      Images used in this README
~~~

## Roadmap

These are ideas, not commitments.

- Add screenshots and a short demo GIF of the studio interface.
- Signed and notarised macOS release builds.
- Support for other platforms, following the upstream TalkingHead runtime.
- Batch rendering of several recordings with one portrait.
- Automated tests for the audio and motion helpers.

## Credits

BakeBea Studio builds on open models and libraries. Please see each project for its licence terms.

- [Ampixa TalkingHead](https://github.com/Ampixa/talkinghead) and its [model weights](https://huggingface.co/ampixa/talkinghead), which the upstream project releases under Apache-2.0 and which derive from Ditto and LivePortrait.
- [LaMa](https://github.com/advimman/lama) for inpainting, with the [Core ML conversion](https://huggingface.co/gumka/lama-coreml) (Apache-2.0).
- [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/guide) for face, pose, hand and selfie segmentation models.
- [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync) and its WebAssembly port [lip-sync-engine](https://github.com/biolimbo/lip-sync-engine) (MIT).
- [FFmpeg](https://ffmpeg.org/), [Electron](https://www.electronjs.org/), Apple Vision and Core ML.

## Licence

Third-party components keep their own licences, listed under Credits. No open-source licence is granted for BakeBea Studio's own source code; all rights are reserved by the author.

## Contact

Built by **Kartik Sabale**, AI Engineer and full-stack developer based in Pune, India.

- GitHub: [kali23041](https://github.com/kali23041)
- Website: [kartiksabale.com](https://kartiksabale.com)
