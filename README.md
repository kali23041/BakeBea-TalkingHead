# BakeBea Studio

A local Electron talking-portrait editor for Apple silicon. Open **release/BakeBea Studio-darwin-arm64/BakeBea Studio.app**. The supplied portrait and sample voice are ready to use. Watch **exports/Neural portrait.mp4** for an example rendered on this Mac.

## Make a video

1. Choose **Replace image** and select a portrait with a clear face. Include the wrists and elbows in the frame for hand gestures.
2. Choose **Replace audio** and select a recording. Adjust facial movement, hand gestures, and the background.
3. Choose **Generate preview**. The app renders the clip locally and plays it. Seeking and playback use the rendered MP4. Changing the portrait, voice, or motion settings requires a new render.
4. Choose **Export MP4** to save the result with the original soundtrack. The output uses H.264 and AAC at 25 fps. The longest side is limited to 1920 pixels.

**Save cutout PNG** saves the person with a transparent background. **Save backdrop PNG** saves the background with the occluded region filled in. The backdrop is a reconstruction. Fine hair and objects crossing the body can affect the edges.

## Animation

Ampixa TalkingHead uses the audio to drive neural facial motion and pose, rendered with Core ML. Lip movement scales expression and head movement scales pose. Apple Vision and MediaPipe segment the person. LaMa reconstructs the area behind the cutout. When neural inpainting is unavailable the editor can fill from surrounding pixels. The background selector's tooltip identifies the method used.

MediaPipe detects visible elbow, wrist and hand positions. WebGL animates the photographed arm around those joints on vocal accents. Hand poses are limited to the source photograph. The editor blends the generated head and animated body before saving the video. The face landmark overlay is available on the paused source preview.

## Development and installation

This Mac has the rendering runtime, model files and FFmpeg installed. There are no paid APIs. Inference uses local model files. The Python environment and native helpers are in **~/Library/Application Support/BakeBea/engine**. On a fresh Apple silicon Mac with FFmpeg, uv, Python 3, Node.js, Git and the Xcode Command Line Tools installed, run:

```sh
python3 engine/setup.py
npm ci
npm start
```

Run `npm run package` to rebuild the macOS application. Setup downloads dependencies and pinned model revisions. The Mac app uses the separately installed runtime.

[TalkingHead source](https://github.com/Ampixa/talkinghead) · [TalkingHead weights](https://huggingface.co/ampixa/talkinghead) · [LaMa for Core ML](https://huggingface.co/gumka/lama-coreml) · [MediaPipe](https://ai.google.dev/edge/mediapipe/solutions/guide) · [Rhubarb Lip Sync](https://github.com/DanielSWolf/rhubarb-lip-sync) · [FFmpeg](https://ffmpeg.org/)
