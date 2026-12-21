# Binovar Recorder

**Free, open source recorder for meetings, calls and your screen.**
Records your microphone **and** your computer audio (Zoom, Meet, Teams, WhatsApp, YouTube…), optionally the screen, and turns it into a transcript with a summary and next steps, using **your own OpenAI API key**.

Made by **[binovar.ai](https://binovar.ai)** · MIT license · Windows and macOS · English, Português, עברית (RTL)

![Binovar Recorder](docs/screens-en.png)

---

## Download

Get the latest installer from **[Releases](../../releases/latest)**:

| System | File | Notes |
|---|---|---|
| Windows 10/11 | `Binovar-Recorder-Setup-x.y.z.exe` | Windows may say "unknown publisher": click **More info → Run anyway**. |
| macOS 14.2+ (Apple Silicon and Intel) | `Binovar-Recorder-x.y.z.dmg` | First open: right-click the app → **Open**. Allow **Microphone** and **Screen & System Audio Recording** when asked. |

On macOS the app lives in the **menu bar** and opens right under its icon. On Windows it opens in the middle of the screen and keeps an icon in the tray.

## How it works

1. Paste your OpenAI API key once ([get one here](https://platform.openai.com/api-keys)). It is stored only on your computer, encrypted by the system keychain.
2. Choose what to record: **Microphone**, **Computer audio**, **Screen**.
3. Press the red button. Press stop when you are done.
4. The transcript appears with timestamps, plus a **summary** and **next steps**. Click any line to hear that moment. Copy it, download TXT/SRT, or send it to your own server.

Under the hood:

- Audio is mixed and recorded in **3‑minute parts** (Opus, 32 kbps ≈ 0.7 MB each). Each part is sent to OpenAI as soon as it is saved, so the transcript is almost ready when you stop, and no file ever comes near OpenAI's 25 MB limit.
- Transcription uses `whisper-1` (with timestamps). Summary uses `gpt-4o-mini`. Both can be changed in **Settings → Advanced**.
- Everything is saved in `Documents/Binovar Recorder/<recording>/` (audio parts, `screen.webm`, `recording.json`). You can change the folder in Settings.
- If the app closes during transcription, it continues the next time it opens.

Cost: you pay OpenAI directly. Whisper costs about US$ 0.006 per minute, so a 1‑hour meeting is roughly US$ 0.36 plus a fraction of a cent for the summary.

## Send recordings to your own server (optional)

Pick one receiver from [`server/`](server), put it on your server, and fill **Upload URL** and **Token** in Settings. Turn on **Upload automatically** to send every recording when it is done.

**PHP** (any shared hosting, e.g. Hostinger):

1. Upload `server/php/upload.php` to e.g. `https://your-site.com/recorder/upload.php`.
2. Edit the `$TOKEN` line (or set `BINOVAR_RECORDER_TOKEN`).
3. For screen videos, raise `upload_max_filesize` and `post_max_size`.

**Node.js** (VPS, no dependencies, Node 18+):

```bash
BINOVAR_RECORDER_TOKEN=your-long-random-token PORT=8790 node server/node/server.js
```

Put it behind your HTTPS proxy (nginx, Caddy). Both receivers save to `recordings/<id>/` and answer `GET` with `{"ok":true}` for **Test connection**.

The request is simple if you want your own backend: `POST` with `Authorization: Bearer <token>` and `multipart/form-data` fields `id`, `title`, `created_at`, `duration_ms`, `language`, `meta` (recording.json), `transcript` (transcript.txt), `audio[]` (parts in order) and `screen` (optional).

## Use it in your own project

The pieces are small and independent:

| File | What it does |
|---|---|
| [`src/renderer/recorder.js`](src/renderer/recorder.js) | Browser capture engine: mic + system audio mixed with Web Audio, 3‑minute parts, optional screen video, levels for meters. Works in any Chromium page (`getDisplayMedia` for the system audio). |
| [`src/openai.js`](src/openai.js) | Transcription (with timestamps) and summary with plain `fetch`. Set `OPENAI_BASE_URL` to use any OpenAI‑compatible API. |
| [`src/upload.js`](src/upload.js) | Upload to your server. |
| [`src/main.js`](src/main.js) | Electron shell: menu bar/tray window, system audio loopback, storage, queue. |

## Build from source

```bash
git clone https://github.com/binovar/binovar-record
cd binovar-record
npm install
npm start            # run
npm run dist:win     # Windows installer (on Windows)
npm run dist:mac     # macOS dmg (on a Mac)
```

Pushing a tag like `v1.0.1` builds both installers on GitHub Actions and attaches them to the release.

## Privacy

No account, no telemetry, no Binovar server. Audio goes only from your computer to OpenAI (with your key) and, if you set it, to your own server.

## Credits

Built and maintained by **[binovar.ai](https://binovar.ai)**. If you use this code in your project, a link back to binovar.ai is appreciated.

---

### Português

Gravador gratuito e de código aberto da **[binovar.ai](https://binovar.ai)**. Grava o microfone e o som do computador (e a tela, se quiser) e gera a transcrição, o resumo e os próximos passos com a **sua** chave da OpenAI. No Mac fica na barra de cima; no Windows abre no meio da tela. Opcionalmente envia tudo para a sua VPS (receptor pronto em PHP ou Node.js na pasta `server/`).

![Telas em português](docs/screens-pt.png)

### עברית

מקליט חינמי בקוד פתוח של **[binovar.ai](https://binovar.ai)**. מקליט את המיקרופון ואת השמע של המחשב (וגם את המסך, אם רוצים) ומפיק תמלול, סיכום וצעדים הבאים עם מפתח OpenAI שלכם. ב-Mac הוא יושב בשורת התפריטים; ב-Windows הוא נפתח במרכז המסך. הממשק תומך בעברית מימין לשמאל.

![עברית ואנגלית](docs/screens-he-en.png)
