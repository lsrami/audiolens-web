# AudioLens Web

Standalone audio inspection service: waveform, spectrogram, multichannel tracks,
playback, file browsing and text preview — in the browser, no AI host required.

Port lineage: [SimZhou/vscode-audiolens](https://github.com/SimZhou/vscode-audiolens)
(Apache-2.0) → dsh-audiolens → AudioLens Web. The upstream rendering layer
(`src/upstream/`) and the adapter/bridge layers are reused unmodified; this port
adds the HTTP service, single-page shell, file tree and text preview.

## Quick start

```bash
./install.sh                                  # build client bundle (once)
node lib/serve.mjs --free --host <ip> --port 8765 --no-open
```

Open the printed URL. `skill/USAGE.md` has the full usage reference
(also usable as an assistant skill in any host).

## Startup modes

| Command | Landing | Access scope |
|---|---|---|
| `serve.mjs a.wav` | viewer for a.wav | its directory |
| `serve.mjs a.wav --root DIR` | viewer for a.wav | DIR |
| `serve.mjs --root DIR` / directory arg | directory browse | DIR |
| `serve.mjs --free [--root DIR]` | DIR or cwd | whole machine (read-only) |

`--root` sets the default landing directory; `--free` opens the access scope.
They compose. Default root = launch cwd.

## Features

- Single-page app: persistent file tree + content area (directory ↔ viewer),
  hash routing (`#file=` / `#text=` / `#dir=`), browser back/forward, shareable URLs
- Waveform + spectrogram, multichannel mute/solo/gain/pan, selection analysis,
  loop playback, raw PCM parameter panel, 17 UI languages
- Text preview in a draggable/resizable floating window (8-edge resize)
- Right-click: copy path, copy share link, download, preview
- Breadcrumb navigation with collapsible long paths and inline edit
- >32MB files chunk-read automatically; path whitelist with symlink-escape check

## API

- `GET /list?dir=` → `{dirs, files, others}`
- `GET /stat?file=` → `{size}`
- `GET /bytes?file=&offset=&length=` → raw bytes
- `GET /text?file=` → text preview (5MB cap)
- `GET /download?file=` → attachment download

## Limits

wav/mp3/flac/ogg/opus + raw PCM; no m4a/aac; read-only; no auth — trusted networks only.

## Development

```bash
npm install
node scripts/build-client.mjs    # rebuild lib/client.js
npm test                         # protocol unit tests (14)
node scripts/browser-smoke.mjs   # browser smoke (service on 8765)
```

## License

Apache-2.0 (upstream SimZhou/vscode-audiolens).
