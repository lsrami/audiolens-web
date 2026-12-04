---
name: audiolens-web
description: Inspect audio files (wav/mp3/flac/ogg/opus/pcm/raw) with waveform, spectrogram, multichannel tracks and playback via AudioLens Web, a standalone local service. Use when the user asks to view/inspect/analyze an audio file, see its waveform or spectrogram, check channels or sample rate, browse a corpus directory, or preview annotation files next to audio. Host-agnostic — works from any AI assistant or plain shell.
---

# AudioLens Web — Usage

Standalone audio inspection service. No dependency on any AI host; this document just tells an assistant (or a human) how to drive it.

## Start the service

```bash
cd <audiolens-web-dir>
./install.sh                 # build once (idempotent)
node lib/serve.mjs [audio-file|dir] [--root DIR] [--free] [--host IP] [--port N] [--no-open]
```

Startup modes:

| Command | Landing page | Access scope |
|---|---|---|
| `serve.mjs a.wav` | viewer for a.wav | a.wav's directory |
| `serve.mjs a.wav --root DIR` | viewer for a.wav | DIR |
| `serve.mjs --root DIR` (or a directory arg) | directory browse | DIR |
| `serve.mjs --free [--root DIR]` | DIR (or cwd) | whole machine, read-only |

- `--root` = default landing directory; `--free` = access scope switch. They compose.
- Default root is the working directory at launch.
- For remote access bind a reachable IP: `--host <machine-ip> --no-open`; the printed URL is directly shareable.
- Run detached for a persistent service: `setsid nohup node lib/serve.mjs … > /tmp/audiolens-web.log 2>&1 < /dev/null &`
- Stop: `./install.sh --stop` or `pkill -f serve.mjs`.

## URLs (shareable)

- `http://<host>:<port>/#file=<abs-path>` — open an audio file in the viewer
- `http://<host>:<port>/#text=<abs-path>` — open a text file in the floating preview
- `http://<host>:<port>/#dir=<abs-path>` — open a directory

## UI

- Left file tree (Files button): lazy directories, `..` navigation, breadcrumb path with jump/edit, right-click for Copy path / Copy share link / Download / Preview.
- Audio viewer: waveform + spectrogram, multichannel mute/solo/gain/pan, selection analysis, loop playback, raw PCM parameter panel. Close button returns to the directory.
- Text files open in a draggable, resizable floating window (all 8 edges/corners).
- Browser back/forward works (hash routing).

## For assistants

1. Resolve the absolute path the user wants.
2. Start (or reuse) the service; give the user the `#file=` URL.
3. Do not analyze the audio yourself unless asked; for facts (duration/channels/sample rate) use soundfile/ffprobe.

## Limits

- wav/mp3/flac/ogg/opus via browser decode; raw PCM via parameter panel; m4a/aac not supported.
- >32MB files read in 1MB chunks automatically.
- Read-only service; no editing, no auth — bind trusted networks only.
