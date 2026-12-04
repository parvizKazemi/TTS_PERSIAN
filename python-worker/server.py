"""
PersianTTS Local Inference Worker (FastAPI)
Serves:
  - mehdi-hf/pocket-tts-farsi-v2 (FlowLM + Mimi 24kHz CPU zero-shot cloning)
  - mehdi-hf/Homo-GE2PE-Persian-HF (Persian G2P + ezafe prediction)
  - Piper ONNX Persian voices (ganji_adabi, ganji, reza_ibrahim)
  - PSML (Persian Speech Markup Language): [word|phoneme], [pause:350ms],
    @block emotion=... rate=... pitch=... pauseAfter=...
"""

import json
import math
import os
import re
import subprocess
import tempfile
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any

import imageio_ffmpeg
import numpy as np
import sphn
import torch
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from pydantic import BaseModel, Field
from transformers import AutoTokenizer, T5ForConditionalGeneration

from normalize_fa import ZWNJ, normalize_for_model

BASE_DIR = Path(__file__).resolve().parent.parent
WORKER_DIR = Path(__file__).resolve().parent
STORAGE_DIR = BASE_DIR / "storage"
PROMPTS_DIR = STORAGE_DIR / "prompts"
PIPER_DIR = STORAGE_DIR / "piper"
OUTPUTS_DIR = STORAGE_DIR / "outputs"
LEXICON_PATH = STORAGE_DIR / "lexicon.json"
MODEL_YAML = WORKER_DIR / "model.yaml"
PIPER_BIN = PIPER_DIR / "piper" / "piper"
FFMPEG_EXE = imageio_ffmpeg.get_ffmpeg_exe()

TO_PHONEMES = str.maketrans({"/": "a", "a": "A", "@": "?", "$": "S", "c": "C"})
HARD_BREAK = re.compile(r"(?<=[.!؟])\s+")
SOFT_BREAK = re.compile(r"(?<=[،؛:])\s+")
BREAK_CHARS = (".", "!", "؟", "،", "؛", ":")
EZAFE_MARK = "1"

VOICE_META: dict[str, dict[str, str]] = {
    "broadcaster_male.wav": {
        "id": "broadcaster_male",
        "labelFa": "شهرام — گوینده خبری و تبلیغاتی",
        "descriptionFa": "صدای مقتدر، شفاف و حرفه‌ای برای تیزر و معرفی محصول",
        "gender": "male",
    },
    "female_studio.wav": {
        "id": "female_studio",
        "labelFa": "نیلوفر — گوینده استودیویی خانم",
        "descriptionFa": "صدای استاندارد، شفاف و بدون نویز استودیویی",
        "gender": "female",
    },
    "executive_male.wav": {
        "id": "executive_male",
        "labelFa": "کیوان — صدای بم و سازمانی",
        "descriptionFa": "لحن جدی، مطمئن و مناسب متون رسمی و مدیریتی",
        "gender": "male",
    },
    "energetic_male.wav": {
        "id": "energetic_male",
        "labelFa": "آرش — جوان و پرانرژی",
        "descriptionFa": "ریتم پویا، مدرن و مناسب معرفی اپلیکیشن و استارتاپ",
        "gender": "male",
    },
    "calm_male.wav": {
        "id": "calm_male",
        "labelFa": "سروش — آرام و داستانی",
        "descriptionFa": "لحن ملایم، صمیمی و مناسب نریشن‌های روایی و آموزشی",
        "gender": "male",
    },
    "warm_female.wav": {
        "id": "warm_female",
        "labelFa": "نگار — محاوره و صمیمی خانم",
        "descriptionFa": "لحن گرم و گفتگویی مناسب دیالوگ و پاسخگویی",
        "gender": "female",
    },
}

# Emotion & Delivery Profiles: acoustic + sampling parameters (decoupled from voice)
EMOTION_PRESETS: dict[str, dict[str, Any]] = {
    "broadcast": {
        "labelFa": "گوینده خبری و تبلیغاتی (مقتدر)",
        "labelEn": "Broadcast Commercial",
        "prompt": "broadcaster_male.wav",
        "temperature": 0.28,
        "rate": 1.00,
        "pitchSemitones": 0.0,
        "commaPauseMs": 150,
        "sentencePauseMs": 260,
        "eq": "equalizer=f=120:t=q:w=1.2:g=2.0,equalizer=f=3200:t=q:w=1.4:g=2.5",
    },
    "warm_story": {
        "labelFa": "صمیمی و داستانی (گرم)",
        "labelEn": "Warm Storytelling",
        "prompt": "calm_male.wav",
        "temperature": 0.36,
        "rate": 0.94,
        "pitchSemitones": -0.5,
        "commaPauseMs": 220,
        "sentencePauseMs": 360,
        "eq": "equalizer=f=180:t=q:w=1.0:g=3.0,equalizer=f=5000:t=q:w=1.5:g=1.2",
    },
    "energetic_promo": {
        "labelFa": "پرانرژی و تبلیغاتی (هیجانی)",
        "labelEn": "Energetic Promo",
        "prompt": "broadcaster_male.wav",
        "temperature": 0.38,
        "rate": 1.07,
        "pitchSemitones": 0.9,
        "commaPauseMs": 110,
        "sentencePauseMs": 190,
        "eq": "equalizer=f=220:t=q:w=1.2:g=1.5,equalizer=f=3800:t=q:w=1.4:g=3.5",
    },
    "calm_explainer": {
        "labelFa": "آموزشی و آرام (شمرده)",
        "labelEn": "Calm Explainer",
        "prompt": "calm_male.wav",
        "temperature": 0.24,
        "rate": 0.92,
        "pitchSemitones": 0.0,
        "commaPauseMs": 240,
        "sentencePauseMs": 400,
        "eq": "equalizer=f=160:t=q:w=1.2:g=1.8,equalizer=f=2800:t=q:w=1.3:g=1.5",
    },
    "serious_formal": {
        "labelFa": "رسمی و سازمانی (جدی)",
        "labelEn": "Serious Formal",
        "prompt": "broadcaster_male.wav",
        "temperature": 0.22,
        "rate": 0.96,
        "pitchSemitones": -0.8,
        "commaPauseMs": 180,
        "sentencePauseMs": 320,
        "eq": "equalizer=f=110:t=q:w=1.0:g=2.8,equalizer=f=2500:t=q:w=1.2:g=1.8",
    },
    "female_warm": {
        "labelFa": "گوینده خانم (ملایم و محاوره)",
        "labelEn": "Warm Female",
        "prompt": "warm_female.wav",
        "temperature": 0.32,
        "rate": 0.98,
        "pitchSemitones": 0.0,
        "commaPauseMs": 170,
        "sentencePauseMs": 290,
        "eq": "equalizer=f=240:t=q:w=1.2:g=1.5,equalizer=f=3600:t=q:w=1.4:g=2.0",
    },
}

state_store: dict[str, Any] = {
    "g2p_tok": None,
    "g2p_model": None,
    "pocket_model": None,
    "prompt_cache": {},
    "ready": False,
}


@asynccontextmanager
async def lifespan(app: FastAPI):
    OUTPUTS_DIR.mkdir(parents=True, exist_ok=True)
    PROMPTS_DIR.mkdir(parents=True, exist_ok=True)

    g2p_name = "mehdi-hf/Homo-GE2PE-Persian-HF"
    state_store["g2p_tok"] = AutoTokenizer.from_pretrained(g2p_name)
    state_store["g2p_model"] = T5ForConditionalGeneration.from_pretrained(g2p_name).eval()

    from pocket_tts import TTSModel
    state_store["pocket_model"] = TTSModel.load_model(
        config=str(MODEL_YAML), temp=0.3, eos_threshold=-2.0
    )
    state_store["ready"] = True
    yield


app = FastAPI(title="PersianTTS Local Inference Engine", lifespan=lifespan)


class PhonemizeRequest(BaseModel):
    script: str
    defaultEmotion: str = "broadcast"
    defaultPrompt: str | None = None
    maxTokens: int = Field(default=19, ge=10, le=28)
    minTokens: int = Field(default=7, ge=4, le=14)
    commaPauseMs: int | None = None
    sentencePauseMs: int | None = None
    blockPauseMs: int = 380
    useLexicon: bool = True


class ChunkInput(BaseModel):
    id: str
    blockIndex: int = 0
    persianText: str = ""
    phonemes: str
    emotion: str = "broadcast"
    promptFile: str | None = None
    pauseAfterMs: int = 180
    rate: float | None = None
    pitchSemitones: float | None = None
    temperature: float | None = None
    seed: int = 42


class SynthesizeRequest(BaseModel):
    engine: str = "pocket-tts-v2"  # "pocket-tts-v2" | "piper-ganji-adabi" | "piper-ganji" | "piper-reza"
    chunks: list[ChunkInput]
    defaultEmotion: str = "broadcast"
    defaultPrompt: str | None = None
    masterRate: float = Field(default=1.0, ge=0.7, le=1.4)
    masterPitch: float = Field(default=0.0, ge=-6.0, le=6.0)
    loudnorm: bool = True
    applyPresetEq: bool = True
    outputFormat: str = "wav"  # "wav" | "mp3"
    title: str = "persian-tts"


def load_lexicon() -> dict[str, str]:
    if not LEXICON_PATH.exists():
        return {}
    return json.loads(LEXICON_PATH.read_text(encoding="utf-8"))


def strip_ezafe(text: str) -> str:
    return text.replace(EZAFE_MARK, "")


def _binds_to_next(word: str) -> bool:
    return word.endswith(EZAFE_MARK)


def phonemise_raw_persian(text: str) -> str:
    # Skip punctuation-only spans left between inline tags (e.g. ".", "،", "!")
    if not re.search(r"[\u0600-\u06FF\d]", text):
        return ""
    try:
        norm = normalize_for_model(text).replace("؟", "").replace("?", "").strip()
    except ValueError:
        return ""
    if not norm:
        return ""
    tok = state_store["g2p_tok"]
    g2p = state_store["g2p_model"]
    enc = tok([norm], add_special_tokens=False, return_tensors="pt")
    with torch.no_grad():
        out = g2p.generate(**enc, num_beams=5, max_length=512, early_stopping=True)
    raw = tok.batch_decode(out, skip_special_tokens=True)[0].strip()
    return raw.translate(TO_PHONEMES)


def apply_pronunciation_standard(
    text: str, lexicon: dict[str, str], use_lexicon: bool
) -> tuple[str, dict[str, str]]:
    """
    Replaces inline `[word|phoneme]` overrides and optionally lexicon entries
    with unique placeholder tokens before G2P, so G2P handles surrounding ezafes
    while preserving exact user-specified phonemes for target words.
    """
    placeholder_map: dict[str, str] = {}
    counter = 0

    def next_token(ph: str) -> str:
        nonlocal counter
        # Phonetic dummy word that G2P keeps clean as one unit, replaced after G2P
        marker = f"ZZWORD{counter}ZZ"
        counter += 1
        placeholder_map[marker] = ph.strip()
        return marker

    # 1. Replace explicit inline [word|phoneme]
    inline_pattern = re.compile(r"\[([^|\[\]]+)\|([^\[\]]+)\]")

    def _inline_sub(m: re.Match) -> str:
        return next_token(m.group(2))

    processed = inline_pattern.sub(_inline_sub, text)

    # 2. Apply lexicon longest-match first (skipping already placed markers)
    if use_lexicon and lexicon:
        sorted_terms = sorted(lexicon.keys(), key=len, reverse=True)
        for term in sorted_terms:
            if not term.strip():
                continue
            escaped = re.escape(term)
            # Match whole word/phrase bounded by whitespace/punctuation/ZWNJ boundaries
            pat = re.compile(rf"(?<![\w\u0600-\u06FF]){escaped}(?![\w\u0600-\u06FF])")
            processed = pat.sub(lambda _m, ph=lexicon[term]: next_token(ph), processed)

    return processed, placeholder_map


def g2p_segment_with_placeholders(
    segment: str, lexicon: dict[str, str], use_lexicon: bool
) -> str:
    """
    Preserves full Persian clause context for Homo-GE2PE so ezafe chains remain intact,
    then applies word-aligned inline `[word|phoneme]` overrides (verbatim) and
    lexicon entries (preserving detected ezafe suffix).
    """
    inline_pattern = re.compile(r"\[([^|\[\]]+)\|([^\[\]]+)\]")
    raw_spans: list[tuple[str, str, str | None]] = []  # ("inline"|"fa", text, override_ph)

    pos = 0
    for m in inline_pattern.finditer(segment):
        if m.start() > pos:
            raw_spans.append(("fa", segment[pos:m.start()], None))
        raw_spans.append(("inline", m.group(1).strip(), m.group(2).strip()))
        pos = m.end()
    if pos < len(segment):
        raw_spans.append(("fa", segment[pos:], None))

    # Expand lexicon matches inside plain ("fa", ...) spans
    lex_spans: list[tuple[str, str, str | None]] = []  # ("inline"|"lex"|"fa", text, ph)
    sorted_terms = (
        sorted((k for k in lexicon.keys() if k.strip()), key=len, reverse=True)
        if use_lexicon and lexicon
        else []
    )
    lex_pat = (
        re.compile(
            r"(?<![\u0600-\u06FF])("
            + "|".join(re.escape(t) for t in sorted_terms)
            + r")(?![\u0600-\u06FF])"
        )
        if sorted_terms
        else None
    )

    for kind, val, ph in raw_spans:
        if kind != "fa" or not lex_pat:
            lex_spans.append((kind, val, ph))
            continue
        p = 0
        for lm in lex_pat.finditer(val):
            if lm.start() > p:
                lex_spans.append(("fa", val[p:lm.start()], None))
            matched = lm.group(1)
            lex_spans.append(("lex", matched, lexicon[matched].strip()))
            p = lm.end()
        if p < len(val):
            lex_spans.append(("fa", val[p:], None))

    # Build normalized word array + track word-index spans for overrides
    plain_words: list[str] = []
    override_ranges: list[tuple[int, int, str, str]] = []  # (start, end, kind, custom_ph)

    for kind, txt, custom_ph in lex_spans:
        if not re.search(r"[\u0600-\u06FF\d]", txt):
            continue
        try:
            norm_txt = normalize_for_model(txt).replace("؟", "").replace("?", "").strip()
        except ValueError:
            continue
        words = [w for w in norm_txt.split() if w]
        if not words:
            continue
        start_idx = len(plain_words)
        plain_words.extend(words)
        end_idx = len(plain_words)
        if kind in ("inline", "lex") and custom_ph:
            override_ranges.append((start_idx, end_idx, kind, custom_ph))

    if not plain_words:
        return " ".join(ph for _, _, ph in lex_spans if ph)

    # Run G2P on the full clause at once so ezafe links across words stay accurate
    full_norm = " ".join(plain_words)
    full_ph = phonemise_raw_persian(full_norm)
    ph_words = full_ph.split()

    if len(ph_words) == len(plain_words):
        result_words: list[str] = list(ph_words)
        # Apply overrides from end to start so indices stay valid
        for start_idx, end_idx, kind, custom_ph in reversed(override_ranges):
            final_ph = custom_ph
            if kind == "lex":
                # Preserve ezafe detected by G2P on the final word of the lexicon span
                orig_last_ph = ph_words[end_idx - 1]
                has_ezafe = orig_last_ph.endswith("1") or orig_last_ph.endswith("ye")
                if orig_last_ph.endswith("ye1") and not custom_ph.endswith(("e", "e1", "ye", "ye1")):
                    final_ph = (
                        f"{custom_ph}ye1"
                        if custom_ph.endswith(("A", "u", "i", "e", "o"))
                        else f"{custom_ph}e1"
                    )
                elif orig_last_ph.endswith("e1") and not custom_ph.endswith(("e", "e1", "ye", "ye1")):
                    final_ph = (
                        f"{custom_ph}ye1"
                        if custom_ph.endswith(("A", "u", "i", "e", "o"))
                        else f"{custom_ph}e1"
                    )
                elif has_ezafe and orig_last_ph.endswith("ye") and not custom_ph.endswith(("e", "e1", "ye", "ye1")):
                    final_ph = f"{custom_ph}ye"
            result_words[start_idx:end_idx] = [final_ph]
        return " ".join(result_words).strip()

    # Fallback if G2P word count diverged (e.g. compound split)
    out_parts: list[str] = []
    for kind, val, custom_ph in lex_spans:
        if custom_ph:
            out_parts.append(custom_ph)
        else:
            ph = phonemise_raw_persian(val)
            if ph:
                out_parts.append(ph)
    return " ".join(out_parts).strip()


def split_phoneme_chunks(
    phonemes: str, count_tokens, max_tokens: int, min_tokens: int
) -> list[str]:
    phonemes = " ".join(phonemes.split())
    if not phonemes:
        return []
    if count_tokens(phonemes) <= max_tokens:
        return [phonemes]

    words = phonemes.split()
    total = count_tokens(phonemes)
    n_chunks = max(1, math.ceil(total / max_tokens))
    out: list[str] = []
    cur = ""
    target = math.ceil(total / n_chunks)
    for w in words:
        trial = f"{cur} {w}".strip()
        owed = len(out) < n_chunks - 1
        bound = bool(cur) and _binds_to_next(cur.split()[-1])
        if cur and not bound and (count_tokens(trial) > max_tokens or (owed and count_tokens(trial) > target)):
            out.append(cur)
            cur = w
        else:
            cur = trial
    if cur:
        out.append(cur)

    # Pull back words if last chunk is below min_tokens
    for i in range(len(out) - 1, 0, -1):
        if count_tokens(out[i]) >= min_tokens:
            continue
        while count_tokens(out[i]) < min_tokens:
            ws = out[i - 1].split()
            if len(ws) < 2 or count_tokens(" ".join(ws[:-1])) < min_tokens:
                break
            out[i - 1] = " ".join(ws[:-1])
            out[i] = f"{ws[-1]} {out[i]}"
    return out


def parse_structured_script(script: str, default_emotion: str, default_prompt: str | None):
    """
    Parses PSML blocks:
      Lines starting with `@block` configure block emotion/prompt/rate/pitch/pauseAfter:
        `@block emotion=energetic_promo rate=1.08 pauseAfter=400`
      Otherwise lines are grouped into blocks separated by blank lines or `---`.
      Inline `[pause:350ms]` tags split into explicit pause timings.
    """
    blocks: list[dict[str, Any]] = []
    cur_meta = {
        "emotion": default_emotion,
        "prompt": default_prompt,
        "rate": None,
        "pitchSemitones": None,
        "temperature": None,
        "pauseAfterMs": None,
    }
    cur_lines: list[str] = []

    def flush_block():
        nonlocal cur_lines
        text = " ".join(cur_lines).strip()
        if text:
            blocks.append({"text": text, **cur_meta})
        cur_lines = []

    for raw_line in script.splitlines():
        line = raw_line.strip()
        if not line or line == "---":
            flush_block()
            if line == "---":
                cur_meta = {
                    "emotion": default_emotion,
                    "prompt": default_prompt,
                    "rate": None,
                    "pitchSemitones": None,
                    "temperature": None,
                    "pauseAfterMs": None,
                }
            continue
        if line.startswith("@block"):
            flush_block()
            cur_meta = {
                "emotion": default_emotion,
                "prompt": default_prompt,
                "rate": None,
                "pitchSemitones": None,
                "temperature": None,
                "pauseAfterMs": None,
            }
            for kv in re.findall(r"(\w+)=([^\s]+)", line):
                k, v = kv
                if k == "emotion":
                    cur_meta["emotion"] = v
                elif k in ("prompt", "voice"):
                    cur_meta["prompt"] = v if v.endswith(".wav") else f"{v}.wav"
                elif k in ("rate", "pitchSemitones", "temperature"):
                    cur_meta[k] = float(v)
                elif k in ("pauseAfter", "pauseAfterMs"):
                    cur_meta["pauseAfterMs"] = int(re.sub(r"[^\d]", "", v) or "300")
            continue
        cur_lines.append(line)

    flush_block()
    return blocks


def get_prompt_state(prompt_file: str):
    pocket_model = state_store["pocket_model"]
    resolved = PROMPTS_DIR / prompt_file
    if not resolved.exists():
        resolved = PROMPTS_DIR / "broadcaster_male.wav"
    cache_key = str(resolved)
    if cache_key in state_store["prompt_cache"]:
        return state_store["prompt_cache"][cache_key]

    wav, sr = sphn.read(str(resolved))
    keep = int(4.8 * sr)
    mono = wav.mean(axis=0) if wav.ndim > 1 else wav
    if mono.shape[-1] > keep:
        mono = mono[:keep]
    tmp_path = Path(tempfile.mkdtemp()) / "prompt_48.wav"
    sphn.write_wav(str(tmp_path), mono, int(sr))
    st = pocket_model.get_state_for_audio_prompt(str(tmp_path))
    state_store["prompt_cache"][cache_key] = st
    return st


def trim_silence(a: np.ndarray, sr: int, keep_head_ms: float = 45.0, keep_tail_ms: float = 95.0) -> np.ndarray:
    if a.size == 0:
        return a
    rms = float(np.sqrt((a.astype(np.float64) ** 2).mean()))
    if rms <= 0:
        return a
    win = int(0.015 * sr)
    thr = 0.035 * rms
    loud = [
        i for i in range(0, max(len(a) - win, 1), win)
        if np.sqrt((a[i:i + win].astype(np.float64) ** 2).mean()) > thr
    ]
    if not loud:
        return a
    s = max(0, loud[0] - int(keep_head_ms / 1000.0 * sr))
    e = min(len(a), loud[-1] + win + int(keep_tail_ms / 1000.0 * sr))
    out = a[s:e].copy()
    fade = min(int(0.012 * sr), len(out) // 3)
    if fade > 0:
        ramp = np.linspace(0.0, 1.0, fade, dtype=np.float32)
        out[:fade] *= ramp
        out[-fade:] *= ramp[::-1]
    return out


def generate_pocket_chunk(model, state, phonemes: str, sr: int, seed: int, temp: float | None) -> np.ndarray:
    if temp is not None:
        model.temp = float(temp)
    tokens = model.flow_lm.conditioner.prepare(phonemes).shape[1]
    cap_sec = tokens / 3.0 + 2.0
    best = None
    for attempt in range(4):
        torch.manual_seed(seed + attempt * 101)
        audio = np.asarray(
            model.generate_audio(state, phonemes, frames_after_eos=2), dtype=np.float32
        ).reshape(-1)
        if len(audio) / sr <= 0.90 * cap_sec:
            return audio
        if best is None or len(audio) < len(best):
            best = audio
    return best if best is not None else np.zeros(1, dtype=np.float32)


def postprocess_segment_ffmpeg(
    in_wav: str,
    out_wav: str,
    rate: float,
    pitch_semitones: float,
    eq_filter: str | None,
) -> None:
    filters: list[str] = []
    # Pitch shift via asetrate + resampler, then adjust tempo back
    pitch_factor = 2.0 ** (pitch_semitones / 12.0)
    if abs(pitch_semitones) > 0.05:
        filters.append(f"asetrate=24000*{pitch_factor:.5f}")
        filters.append("aresample=24000")
    effective_tempo = max(0.65, min(1.5, rate / pitch_factor))
    if abs(effective_tempo - 1.0) > 0.01:
        filters.append(f"atempo={effective_tempo:.4f}")
    if eq_filter:
        filters.append(eq_filter)
    filters.append("aresample=44100")
    af = ",".join(filters)
    subprocess.run(
        [FFMPEG_EXE, "-y", "-i", in_wav, "-af", af, "-ac", "2", "-c:a", "pcm_s16le", out_wav],
        check=True,
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )


@app.get("/health")
def health():
    prompts = sorted(p.name for p in PROMPTS_DIR.glob("*.wav"))
    piper_models = sorted(p.stem for p in PIPER_DIR.glob("*.onnx"))
    voices = []
    # Built-in voices first in curated order, then any user-uploaded custom voices
    ordered = [k for k in VOICE_META if k in prompts] + [p for p in prompts if p not in VOICE_META]
    for fname in ordered:
        meta = VOICE_META.get(fname)
        if meta:
            voices.append({
                "id": meta["id"],
                "labelFa": meta["labelFa"],
                "descriptionFa": meta["descriptionFa"],
                "gender": meta["gender"],
                "engine": "pocket-tts-v2",
                "promptFile": fname,
                "isCustom": False,
            })
        else:
            stem = Path(fname).stem
            voices.append({
                "id": stem,
                "labelFa": f"صدای سفارشی ({stem})",
                "descriptionFa": "نمونه صدای آپلودشده توسط کاربر",
                "gender": "custom",
                "engine": "pocket-tts-v2",
                "promptFile": fname,
                "isCustom": True,
            })
    return {
        "ready": state_store["ready"],
        "models": {
            "pocketTtsFarsiV2": state_store["pocket_model"] is not None,
            "homoGe2pe": state_store["g2p_model"] is not None,
            "piperModels": piper_models,
        },
        "prompts": prompts,
        "voices": voices,
        "presets": EMOTION_PRESETS,
    }


@app.post("/phonemize")
def phonemize_script(req: PhonemizeRequest):
    if not state_store["ready"]:
        raise HTTPException(503, "Models are still loading")
    lexicon = load_lexicon()
    pocket_model = state_store["pocket_model"]
    sp = pocket_model.flow_lm.conditioner.tokenizer.sp

    blocks = parse_structured_script(req.script, req.defaultEmotion, req.defaultPrompt)
    chunks_out: list[dict[str, Any]] = []
    pause_tag = re.compile(r"\[(?:pause|پاز)\s*:\s*(\d+)\s*(?:ms|میلی‌ثانیه)?\]", re.IGNORECASE)

    chunk_counter = 0
    for b_idx, blk in enumerate(blocks):
        preset = EMOTION_PRESETS.get(blk["emotion"], EMOTION_PRESETS["broadcast"])
        comma_ms = req.commaPauseMs if req.commaPauseMs is not None else preset["commaPauseMs"]
        sent_ms = req.sentencePauseMs if req.sentencePauseMs is not None else preset["sentencePauseMs"]

        # Split block text by explicit [pause:XXXms] tags first
        parts = pause_tag.split(blk["text"])
        # parts alternates: [text, optional_pause_ms, text, ...]
        segments: list[tuple[str, int | None]] = []
        for i in range(0, len(parts), 2):
            seg_txt = parts[i].strip()
            explicit_pause = int(parts[i + 1]) if i + 1 < len(parts) else None
            if seg_txt:
                segments.append((seg_txt, explicit_pause))

        for s_idx, (seg_txt, explicit_pause) in enumerate(segments):
            # Split by sentence endings then commas
            clauses = [c.strip() for c in HARD_BREAK.split(seg_txt) if c.strip()]
            sub_clauses: list[tuple[str, int]] = []
            for c_idx, cl in enumerate(clauses):
                softs = [s.strip() for s in SOFT_BREAK.split(cl) if s.strip()]
                for j, sf in enumerate(softs):
                    is_last_soft = j == len(softs) - 1
                    pause_ms = sent_ms if is_last_soft else comma_ms
                    sub_clauses.append((sf, pause_ms))

            for cl_idx, (cl_text, default_pause) in enumerate(sub_clauses):
                ph_full = g2p_segment_with_placeholders(cl_text, lexicon, req.useLexicon)
                if not ph_full:
                    continue
                sub_phs = split_phoneme_chunks(
                    ph_full,
                    lambda s: len(sp.encode(strip_ezafe(s))),
                    req.maxTokens,
                    req.minTokens,
                )
                for p_i, ph_chunk in enumerate(sub_phs):
                    is_last_in_sub = p_i == len(sub_phs) - 1
                    is_last_in_seg = (cl_idx == len(sub_clauses) - 1) and is_last_in_sub
                    is_last_in_blk = (s_idx == len(segments) - 1) and is_last_in_seg

                    if is_last_in_seg and explicit_pause is not None:
                        pause_after = explicit_pause
                    elif is_last_in_blk:
                        pause_after = blk["pauseAfterMs"] if blk["pauseAfterMs"] is not None else req.blockPauseMs
                    elif is_last_in_sub:
                        pause_after = default_pause
                    else:
                        pause_after = 90

                    spoken = strip_ezafe(ph_chunk)
                    tok_count = len(sp.encode(spoken))
                    chunks_out.append({
                        "id": f"c_{chunk_counter}",
                        "blockIndex": b_idx,
                        "persianText": cl_text if p_i == 0 else f"↳ {cl_text}",
                        "phonemes": ph_chunk,
                        "spokenPhonemes": spoken,
                        "tokenCount": tok_count,
                        "emotion": blk["emotion"],
                        "promptFile": blk["prompt"] or preset["prompt"],
                        "pauseAfterMs": pause_after,
                        "rate": blk["rate"],
                        "pitchSemitones": blk["pitchSemitones"],
                        "temperature": blk["temperature"],
                        "seed": 42 + chunk_counter * 7,
                    })
                    chunk_counter += 1

    return {"chunks": chunks_out, "lexiconCount": len(lexicon)}


@app.post("/synthesize")
def synthesize(req: SynthesizeRequest):
    if not state_store["ready"]:
        raise HTTPException(503, "Models are still loading")
    if not req.chunks:
        raise HTTPException(400, "No chunks provided")

    job_id = str(uuid.uuid4())[:8]
    safe_title = re.sub(r"[^a-zA-Z0-9_-]", "-", req.title).strip("-") or "persian-tts"
    tmp_dir = Path(tempfile.mkdtemp(prefix="ptts_"))

    segment_files: list[str] = []
    chunk_timings: list[dict[str, Any]] = []
    cursor_sec = 0.0

    if req.engine.startswith("piper-"):
        model_map = {
            "piper-ganji-adabi": PIPER_DIR / "fa_IR-ganji_adabi-medium.onnx",
            "piper-ganji": PIPER_DIR / "fa_IR-ganji-medium.onnx",
            "piper-reza": PIPER_DIR / "fa_IR-reza_ibrahim-medium.onnx",
        }
        onnx_path = model_map.get(req.engine)
        if not onnx_path or not onnx_path.exists() or not PIPER_BIN.exists():
            raise HTTPException(400, f"Piper model unavailable: {req.engine}")

        def clean_for_piper(txt: str) -> str:
            t = txt.lstrip("↳ ").strip()
            t = re.sub(r"\[([^|\[\]]+)\|([^\[\]]+)\]", r"\1", t)
            return t

        full_text = " . ".join(clean_for_piper(c.persianText) for c in req.chunks)
        raw_out = tmp_dir / "piper_raw.wav"
        subprocess.run(
            [str(PIPER_BIN), "--model", str(onnx_path), "--output_file", str(raw_out)],
            input=full_text,
            text=True,
            check=True,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
        )
        proc_out = tmp_dir / "piper_proc.wav"
        preset = EMOTION_PRESETS.get(req.defaultEmotion, EMOTION_PRESETS["broadcast"])
        postprocess_segment_ffmpeg(
            str(raw_out),
            str(proc_out),
            req.masterRate * preset["rate"],
            req.masterPitch + preset["pitchSemitones"],
            preset["eq"] if req.applyPresetEq else None,
        )
        segment_files.append(str(proc_out))
    else:
        pocket_model = state_store["pocket_model"]
        sr = int(pocket_model.mimi.sample_rate)

        for idx, ch in enumerate(req.chunks):
            preset = EMOTION_PRESETS.get(ch.emotion or req.defaultEmotion, EMOTION_PRESETS["broadcast"])
            prompt_name = ch.promptFile or req.defaultPrompt or preset["prompt"]
            prompt_state = get_prompt_state(prompt_name)
            temp = ch.temperature if ch.temperature is not None else preset["temperature"]
            spoken = strip_ezafe(ch.phonemes).strip()
            if not spoken:
                continue

            raw_audio = generate_pocket_chunk(pocket_model, prompt_state, spoken, sr, ch.seed, temp)
            trimmed = trim_silence(raw_audio, sr)

            raw_wav = tmp_dir / f"seg_{idx}_raw.wav"
            proc_wav = tmp_dir / f"seg_{idx}_proc.wav"
            sphn.write_wav(str(raw_wav), trimmed, sr)

            eff_rate = (ch.rate if ch.rate is not None else preset["rate"]) * req.masterRate
            eff_pitch = (ch.pitchSemitones if ch.pitchSemitones is not None else preset["pitchSemitones"]) + req.masterPitch
            eq_filter = preset["eq"] if req.applyPresetEq else None
            postprocess_segment_ffmpeg(str(raw_wav), str(proc_wav), eff_rate, eff_pitch, eq_filter)

            data, seg_sr = sphn.read(str(proc_wav))
            seg_dur = data.shape[-1] / seg_sr
            chunk_timings.append({
                "id": ch.id,
                "startSec": round(cursor_sec, 3),
                "endSec": round(cursor_sec + seg_dur, 3),
                "durationSec": round(seg_dur, 3),
                "emotion": ch.emotion,
            })
            cursor_sec += seg_dur
            segment_files.append(str(proc_wav))

            if idx < len(req.chunks) - 1 and ch.pauseAfterMs > 0:
                pause_wav = tmp_dir / f"pause_{idx}.wav"
                pause_sec = ch.pauseAfterMs / 1000.0
                subprocess.run(
                    [
                        FFMPEG_EXE, "-y", "-f", "lavfi", "-i", f"anullsrc=r=44100:cl=stereo",
                        "-t", f"{pause_sec:.3f}", "-c:a", "pcm_s16le", str(pause_wav),
                    ],
                    check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                )
                segment_files.append(str(pause_wav))
                cursor_sec += pause_sec

    if not segment_files:
        raise HTTPException(400, "Nothing synthesized")

    concat_list = tmp_dir / "concat.txt"
    concat_list.write_text("\n".join(f"file '{f}'" for f in segment_files), encoding="utf-8")

    ext = "mp3" if req.outputFormat == "mp3" else "wav"
    out_filename = f"{safe_title}-{job_id}.{ext}"
    out_path = OUTPUTS_DIR / out_filename

    af_chain = "loudnorm=I=-15:TP=-1.5:LRA=8,aresample=44100" if req.loudnorm else "aresample=44100"
    codec_args = ["-c:a", "libmp3lame", "-q:a", "2"] if ext == "mp3" else ["-c:a", "pcm_s16le"]

    subprocess.run(
        [
            FFMPEG_EXE, "-y", "-f", "concat", "-safe", "0", "-i", str(concat_list),
            "-af", af_chain, "-ac", "2", *codec_args, str(out_path),
        ],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )

    if ext == "wav":
        data, final_sr = sphn.read(str(out_path))
        total_dur = data.shape[-1] / final_sr
    elif req.engine.startswith("piper-"):
        wav_check, sr_check = sphn.read(str(segment_files[0]))
        total_dur = wav_check.shape[-1] / sr_check
    else:
        total_dur = cursor_sec

    return {
        "jobId": job_id,
        "filename": out_filename,
        "format": ext,
        "durationSec": round(total_dur, 3),
        "chunks": chunk_timings,
    }


@app.post("/convert-prompt")
async def convert_prompt(
    file: UploadFile = File(...),
    name: str = Form("custom_voice"),
):
    safe = re.sub(r"[^a-zA-Z0-9_-]", "_", name).strip("_") or "custom_voice"
    tmp_dir = Path(tempfile.mkdtemp(prefix="ptts_prompt_"))
    raw_path = tmp_dir / (file.filename or "upload.bin")
    raw_path.write_bytes(await file.read())
    out_name = f"{safe}.wav"
    out_path = PROMPTS_DIR / out_name
    subprocess.run(
        [
            FFMPEG_EXE, "-y", "-i", str(raw_path),
            "-t", "4.8", "-ac", "1", "-ar", "24000", "-c:a", "pcm_s16le", str(out_path),
        ],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    state_store["prompt_cache"].pop(str(out_path), None)
    return {"promptFile": out_name}
