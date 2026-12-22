#!/usr/bin/env python3
"""Transcreve audio/video no padrao do Binovar Recorder (github.com/binovar/binovar-record).

Uso: python3 transcrever.py ARQUIVO [--modelo light|best] [--idioma auto|pt|en|he] [--saida PASTA]
Gera: transcript.txt ([mm:ss] texto), transcript.srt e segments.json.
"""
import argparse, json, os, re, subprocess, sys, tempfile

# Mesmos modelos do app: light = small, best = large-v3-turbo
MODELS = {"light": "small", "best": "large-v3-turbo"}

# Frases que o Whisper "ouve" no silencio (copiadas de src/local.js)
PHANTOMS = [r"^legenda(s|do)? (por|pela|de)\b", r"amara\.org", r"^legendas? pela comunidade",
    r"^transcri[çc][ãa]o (por|de)\b", r"^obrigad[oa] por (assistir|ver)", r"^inscreva-se", r"^tchau[,.!]?\s*tchau",
    r"^subtitles? by\b", r"^(thanks|thank you) for watching", r"^please subscribe", r"^captions? by\b",
    r"^תודה שצפיתם", r"^כתוביות(:| על ידי| ע\"י)", r"^תרגום(:| על ידי| ע\"י)",
    r"^sous-titr", r"^untertitel", r"^subt[ií]tulos? (por|realizados)"]

def is_phantom(t):
    t = (t or "").strip()
    if not t or re.match(r"^\[[^\]]*\]$", t) or re.match(r"^\([^)]*\)$", t) or re.match(r"^[♪♫\s.…-]+$", t):
        return True
    return any(re.search(p, t, re.I) for p in PHANTOMS)

def fmt(sec):  # igual ao fmt() do app: mm:ss ou h:mm:ss
    s = max(0, int(sec)); h, m, x = s // 3600, (s % 3600) // 60, s % 60
    return f"{h}:{m:02d}:{x:02d}" if h else f"{m:02d}:{x:02d}"

def srt_ts(sec):
    ms = max(0, round(sec * 1000)); h, ms = divmod(ms, 3600000); m, ms = divmod(ms, 60000); s, ms = divmod(ms, 1000)
    return f"{h:02d}:{m:02d}:{s:02d},{ms:03d}"

def chunks(audio, sr, target=30, window=5):
    """Corta em ~30 s, procurando o trecho mais silencioso entre 25 e 35 s."""
    import numpy as np
    n, i, out, hop = len(audio), 0, [], sr // 10
    while i < n:
        if n - i <= (target + window) * sr:
            out.append((i, n)); break
        a0, a1 = i + (target - window) * sr, i + (target + window) * sr
        seg = audio[a0:a1]
        frames = seg[: len(seg) // hop * hop].reshape(-1, hop)
        cut = a0 + int(np.argmin((frames ** 2).mean(axis=1))) * hop + hop // 2
        out.append((i, cut)); i = cut
    return out

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("arquivo"); ap.add_argument("--modelo", default="light", choices=MODELS)
    ap.add_argument("--idioma", default="auto"); ap.add_argument("--saida", default=None)
    a = ap.parse_args()
    out = a.saida or os.path.splitext(a.arquivo)[0] + "-transcricao"
    os.makedirs(out, exist_ok=True)

    # 16 kHz mono WAV, como o app faz antes do whisper.cpp (funciona com video tambem)
    wav = os.path.join(tempfile.mkdtemp(), "audio.wav")
    subprocess.run(["ffmpeg", "-nostdin", "-loglevel", "error", "-y", "-i", a.arquivo, "-vn", "-ac", "1", "-ar", "16000", wav], check=True)

    from faster_whisper import WhisperModel
    model = WhisperModel(MODELS[a.modelo], device="auto", compute_type="int8")
    # le o WAV com numpy (evita depender da versao do PyAV)
    import wave, numpy as np
    with wave.open(wav) as w:
        audio = np.frombuffer(w.readframes(w.getnframes()), np.int16).astype(np.float32) / 32768.0
    sr = 16000
    fixed = None if a.idioma == "auto" else a.idioma
    rows, langs = [], []
    # Como o app: pedacos de ~30 s cortados num momento de silencio, cada um detecta o
    # proprio idioma (conversa que troca PT -> HE sai certa).
    for c0, c1 in chunks(audio, sr):
        segs, info = model.transcribe(audio[c0:c1], language=fixed, vad_filter=True,  # Silero, como no app
                                      condition_on_previous_text=False)
        segs = list(segs)
        if segs:
            langs.append(info.language)
        for s in segs:
            t = s.text.strip()
            if is_phantom(t) or (s.no_speech_prob > 0.6 and s.avg_logprob < -1):
                continue
            st, en = s.start + c0 / sr, s.end + c0 / sr
            rows.append({"start": round(st, 2), "end": round(en, 2), "text": t, "lang": info.language})
            print(f"[{fmt(st)}] {t}", file=sys.stderr, flush=True)
    duration = len(audio) / sr
    language = max(set(langs), key=langs.count) if langs else None

    with open(os.path.join(out, "transcript.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(f"[{fmt(r['start'])}] {r['text']}" for r in rows) + "\n")
    with open(os.path.join(out, "transcript.srt"), "w", encoding="utf-8") as f:
        f.write("\n".join(f"{i+1}\n{srt_ts(r['start'])} --> {srt_ts(r['end'])}\n{r['text']}\n" for i, r in enumerate(rows)))
    with open(os.path.join(out, "segments.json"), "w", encoding="utf-8") as f:
        json.dump({"language": language, "languages": sorted(set(langs)), "duration": round(duration, 2), "segments": rows}, f, ensure_ascii=False, indent=1)
    print(json.dumps({"saida": out, "idiomas": sorted(set(langs)), "duracao": fmt(duration), "segmentos": len(rows)}))

if __name__ == "__main__":
    main()
