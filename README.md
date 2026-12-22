<p align="center"><img src="build/icon.png" width="96" alt=""></p>

<h1 align="center">Binovar Recorder</h1>

<p align="center"><b>Free, open source recorder for meetings, calls and your screen.<br>Transcribes on your own computer: no account, no cloud, no cost.</b></p>

<p align="center">
  <a href="../../releases/latest"><img alt="Download" src="https://img.shields.io/github/v/release/binovar/binovar-record?label=download&color=8a5cf0"></a>
  <a href="LICENSE"><img alt="License: AGPL-3.0" src="https://img.shields.io/badge/license-AGPL--3.0-c9a4ff"></a>
  <img alt="Windows and macOS" src="https://img.shields.io/badge/Windows%20%C2%B7%20macOS-supported-555">
  <a href="https://record.binovar.ai/?utm_source=github&utm_medium=readme&utm_campaign=open_core"><img alt="Web version" src="https://img.shields.io/badge/web%20version-record.binovar.ai-ff5a7a"></a>
</p>

<p align="center">
  <a href="../../releases/latest"><b>⬇ Download for Windows or Mac</b></a> &nbsp;·&nbsp;
  <a href="https://record.binovar.ai/?utm_source=github&utm_medium=readme&utm_campaign=open_core"><b>Try the web version free →</b></a>
</p>

Records your microphone **and** your computer audio (Zoom, Meet, Teams, WhatsApp, YouTube…), optionally the screen, and turns it into a transcript. Transcription runs **free on your own computer** (whisper.cpp, offline), or with **your own OpenAI API key**, which also adds a summary and next steps.

Made by **[binovar.ai](https://binovar.ai)** · [AGPL-3.0](LICENSE) · Windows and macOS · English, Português, עברית (RTL)

![Binovar Recorder](docs/screens-en.png)

## Desktop (free) or Web?

This app is free and always will be. If you want your meetings to work for you without installing anything, **[Binovar Recorder Web](https://record.binovar.ai/?utm_source=github&utm_medium=readme&utm_campaign=open_core)** adds what a local app can't do.

| | **Desktop** (this repo) | **Web** · [record.binovar.ai](https://record.binovar.ai/?utm_source=github&utm_medium=readme&utm_campaign=open_core) |
|---|:---:|:---:|
| Record mic + computer audio + screen | ✅ | ✅ |
| Transcription on your own computer, offline | ✅ | no |
| Timestamps and TXT/SRT export | ✅ | ✅ |
| AI summary and next steps | with your own OpenAI key | ✅ included, no key |
| Assistant that answers questions about your meetings | no | ✅ |
| Open your recordings from your phone | no | ✅ |
| Share a recording or summary with your team | no | ✅ |
| Nothing to install, works on any computer | no | ✅ |
| Price | free | free to try |

<p align="center"><a href="https://record.binovar.ai/?utm_source=github&utm_medium=readme&utm_campaign=open_core"><b>Try Binovar Recorder Web free →</b></a></p>

---

## Download

Get the latest installer from **[Releases](../../releases/latest)**:

| System | File | Notes |
|---|---|---|
| Windows 10/11 | `Binovar-Recorder-Setup-x.y.z.exe` | Windows may say "unknown publisher": click **More info → Run anyway**. |
| macOS 14.2+ (Apple Silicon and Intel) | `Binovar-Recorder-x.y.z.dmg` | See "First open on Mac" below. Allow **Microphone** and **Screen & System Audio Recording** when asked. |

### First open on Mac

The app is not notarized by Apple yet, so macOS says it "could not verify" it. Click **OK** (not Move to Trash), then open **System Settings → Privacy & Security**, scroll down and click **Open Anyway** next to Binovar Recorder. This is needed only once.
Or in Terminal: `xattr -dr com.apple.quarantine "/Applications/Binovar Recorder.app"`

The app lives in the menu bar (cube icon, top right). Opening it again from Applications brings the window back.

On macOS the app lives in the **menu bar** and opens right under its icon. On Windows it opens in the middle of the screen and keeps an icon in the tray.

## How it works

1. Nothing to set up: transcription runs on your computer. The model (190 MB light, or 570 MB best) downloads once, on the first recording.
   Optional: paste your OpenAI API key ([get one here](https://platform.openai.com/api-keys)) for faster cloud transcription plus summary and next steps. It is stored only on your computer, encrypted by the system keychain.
2. Choose what to record: **Microphone**, **Computer audio**, **Screen**.
3. Press the red button. Press stop when you are done.
4. The transcript appears with timestamps, plus a **summary** and **next steps**. Click any line to hear that moment. Copy it, download TXT/SRT, or send it to your own server.

**Meeting detection:** when Zoom, Teams, Meet (in the browser), WhatsApp, FaceTime or another app starts using the microphone, a notification asks "Meeting detected · Zoom. Click to record." When that app stops using the microphone, another one offers to stop. Nothing is recorded until you click, and you can turn it off in Settings. On Windows it reads the system's microphone usage list; on macOS a tiny helper ([`native/mic-watch.swift`](native/mic-watch.swift)) asks Core Audio which processes are using audio input.

Under the hood:

- Audio is mixed and recorded in **3-minute parts** (Opus, 32 kbps ≈ 0.7 MB each). Each part is sent to OpenAI as soon as it is saved, so the transcript is almost ready when you stop, and no file ever comes near OpenAI's 25 MB limit.
- **Local (default without a key):** [whisper.cpp](https://github.com/ggml-org/whisper.cpp) ships inside the app. Models: `ggml-small-q5_1` (light) or `ggml-large-v3-turbo-q5_0` (best), stored in the app's data folder. Uses Metal on Apple Silicon. A Mac M1 or newer transcribes much faster than real time; an older PC without a GPU may take 10-30 minutes for a 1-hour meeting.
- Each part is cut into ~30 s pieces at a quiet moment and every piece detects its own language, so a conversation that switches language (e.g. Portuguese → Hebrew) is transcribed correctly. Silence is skipped (Silero voice detection), and phrases Whisper is known to "hear" in silence ("Subtitles by…", "Legenda por…") are removed.
- **OpenAI:** `whisper-1` (with timestamps) and `gpt-4o-mini` for the summary. Both can be changed in **Settings → Advanced**.
- Everything is saved in `Documents/Binovar Recorder/<recording>/` (audio parts, `screen.webm`, `recording.json`). You can change the folder in Settings.
- If the app closes during transcription, it continues the next time it opens.
- **Is my computer fast enough?** Settings shows a verdict from the hardware (Apple Silicon, cores, memory) and then from the real speed of your transcriptions. If local transcription is slower than real time, the app suggests switching to an OpenAI key.

Cost: local transcription is free. With OpenAI you pay them directly. Whisper costs about US$ 0.006 per minute, so a 1-hour meeting is roughly US$ 0.36 plus a fraction of a cent for the summary.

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
| [`src/renderer/recorder.js`](src/renderer/recorder.js) | Browser capture engine: mic + system audio mixed with Web Audio, 3-minute parts, optional screen video, levels for meters. Works in any Chromium page (`getDisplayMedia` for the system audio). |
| [`src/local.js`](src/local.js) | Local transcription: runs whisper.cpp's `whisper-cli`, downloads the model once, reads its JSON output. |
| [`src/openai.js`](src/openai.js) | Transcription (with timestamps) and summary with plain `fetch`. Set `OPENAI_BASE_URL` to use any OpenAI-compatible API. |
| [`src/upload.js`](src/upload.js) | Upload to your server. |
| [`src/main.js`](src/main.js) | Electron shell: menu bar/tray window, system audio loopback, storage, queue. |

## Use it inside Claude (skill)

[`skills/binovar-transcrever`](skills/binovar-transcrever) is a [Claude skill](https://support.claude.com/en/articles/12512180-use-skills-in-claude) that does what this app does, right in a chat: send Claude an audio or video file (a meeting, a call, a WhatsApp voice message, a screen recording) and ask it to transcribe it. You get back:

- a **title**, a **summary** (3-6 sentences) and **next steps** with who and when, under the same rules the app gives its summary model, in the language you wrote in (English, Português or עברית);
- the **transcript with timestamps**, in the same layout as the app's "Export TXT", plus an SRT file if you want subtitles.

It uses the same engine as the app: Whisper `small` (light) or `large-v3-turbo` (best) running locally through [faster-whisper](https://github.com/SYSTRAN/faster-whisper), Silero voice detection to skip silence, ~30 s pieces that each detect their own language (so a call that switches from Portuguese to Hebrew comes out right), and the same filter for phrases Whisper "hears" in silence. No key and no cost. If the model can't be downloaded, it falls back to your OpenAI key (`whisper-1`), like the app.

**Install it**

- **Claude (web, desktop or mobile):** download the [`skills/binovar-transcrever`](skills/binovar-transcrever) folder as a ZIP (the folder itself at the top level, with `SKILL.md` inside it) and upload it in **Customize → Skills → + → Create skill → Upload a skill**. Code execution must be on (**Settings → Capabilities**).
- **Claude Code:** copy the folder to `~/.claude/skills/binovar-transcrever` (for you) or `.claude/skills/binovar-transcrever` (for one project).

```bash
git clone https://github.com/binovar/binovar-record
cd binovar-record/skills && zip -r binovar-transcrever.zip binovar-transcrever   # for claude.ai
cp -r binovar-transcrever ~/.claude/skills/                                     # for Claude Code
```

**Use it:** attach the file and write, for example, "transcreve esse áudio", "transcribe this meeting and list the next steps" or "תמלל את ההקלטה". The script also runs on its own:

```bash
pip install faster-whisper   # needs ffmpeg
python3 skills/binovar-transcrever/scripts/transcrever.py meeting.m4a --modelo light --idioma auto --saida out/
# out/transcript.txt  ([mm:ss] text), out/transcript.srt, out/segments.json
```

## Build from source

```bash
git clone https://github.com/binovar/binovar-record
cd binovar-record
npm install
# local transcription in dev: build whisper.cpp and put whisper-cli in bin/mac, bin/win or bin/linux
npm start            # run
npm run dist:win     # Windows installer (on Windows)
npm run dist:mac     # macOS dmg (on a Mac)
```

Every push to `main` with a new version in `package.json` builds both installers on GitHub Actions and publishes them as a GitHub release.

## Privacy

No account, no telemetry, no Binovar server. With local transcription the audio never leaves your computer. With OpenAI it goes only to OpenAI (with your key) and, if you set it, to your own server.

## License

**Open source** under the [GNU Affero General Public License v3.0](LICENSE) (AGPL-3.0). You can use it for free, at home or at work, study it, change it and share it.

The one condition: if you distribute a changed version, or offer it to others as a service (for example on a website), you must publish your full source code under the same license. Want to build it into a closed product without that obligation? Binovar offers a **commercial license**: talk to us at **[binovar.ai](https://binovar.ai)**.

Copyright © 2026 Binovar. "Binovar" and the cube logo are trademarks of Binovar and are not covered by the code license.

## Credits

Built and maintained by **[binovar.ai](https://binovar.ai)**.

---

### Português

Gravador **grátis e open source** da **[binovar.ai](https://binovar.ai)** (licença AGPL-3.0). Grava o microfone e o som do computador (e a tela, se quiser) e gera a transcrição **de graça, no próprio computador** (sem internet e sem chave). Com a sua chave da OpenAI, também gera resumo e próximos passos. No Mac fica na barra de cima; no Windows abre no meio da tela. Opcionalmente envia tudo para a sua VPS (receptor pronto em PHP ou Node.js na pasta `server/`).

**[⬇ Baixar para Windows ou Mac](../../releases/latest)** · Quer resumo com IA sem chave, assistente, acesso pelo celular e partilha com a equipa? **[Experimente grátis a versão web em record.binovar.ai →](https://record.binovar.ai/?utm_source=github&utm_medium=readme&utm_campaign=open_core)**

![Telas em português](docs/screens-pt.png)

**Skill para o Claude:** a pasta [`skills/binovar-transcrever`](skills/binovar-transcrever) faz o mesmo dentro de uma conversa com o Claude: você manda um áudio ou vídeo e recebe título, resumo, próximos passos e a transcrição com tempos, grátis e sem chave. Para instalar, envie a pasta em ZIP em **Personalizar → Skills → + → Criar skill → Enviar uma skill** (ou copie para `~/.claude/skills/` no Claude Code). Detalhes em [Use it inside Claude](#use-it-inside-claude-skill).

### עברית

מקליט **חינמי בקוד פתוח** של **[binovar.ai](https://binovar.ai)** (רישיון AGPL-3.0). מקליט את המיקרופון ואת השמע של המחשב (וגם את המסך, אם רוצים) ומפיק תמלול **בחינם, על המחשב עצמו** (בלי אינטרנט ובלי מפתח). עם מפתח OpenAI שלכם הוא גם מפיק סיכום וצעדים הבאים. ב-Mac הוא יושב בשורת התפריטים; ב-Windows הוא נפתח במרכז המסך. הממשק תומך בעברית מימין לשמאל.

**[⬇ הורדה ל-Windows או Mac](../../releases/latest)** · רוצים סיכום AI בלי מפתח, עוזר, גישה מהנייד ושיתוף עם הצוות? **[נסו בחינם את גרסת הווב ב-record.binovar.ai ←](https://record.binovar.ai/?utm_source=github&utm_medium=readme&utm_campaign=open_core)**

![עברית ואנגלית](docs/screens-he-en.png)

**סקיל ל-Claude:** התיקייה [`skills/binovar-transcrever`](skills/binovar-transcrever) עושה את אותו הדבר בתוך שיחה עם Claude: שולחים קובץ שמע או וידאו ומקבלים כותרת, סיכום, צעדים הבאים ותמלול עם חותמות זמן, בחינם ובלי מפתח. להתקנה, מעלים את התיקייה כ-ZIP ב-**Customize ← Skills ← + ← Upload a skill** (או מעתיקים ל-`~/.claude/skills/` ב-Claude Code). פרטים ב-[Use it inside Claude](#use-it-inside-claude-skill).
