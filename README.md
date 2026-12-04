# PersianTTS Studio — استودیو گویندگی فارسی محلی

A complete local Persian Text-to-Speech Studio served by **NestJS** (`apps/api`), a **React + Tailwind RTL Web UI** (`apps/web`), and a persistent **Python Inference Worker** (`python-worker/`) wrapping the local downloaded Persian models:

- **`mehdi-hf/pocket-tts-farsi-v2`** + **`mehdi-hf/Homo-GE2PE-Persian-HF`** (Natural Iranian speech with ezafe prediction & zero-shot 4.8s voice/emotion cloning)
  - Built-in voices in `storage/prompts/`:
    - `broadcaster_male.wav` (شهرام — گوینده خبری و تبلیغاتی مقتدر)
    - `female_studio.wav` (نیلوفر — گوینده استودیویی خانم)
    - `executive_male.wav` (کیوان — صدای بم و سازمانی)
    - `energetic_male.wav` (آرش — جوان و پرانرژی)
    - `calm_male.wav` (سروش — آرام و داستانی)
    - `warm_female.wav` (نگار — محاوره و صمیمی خانم)
    - Plus custom `.wav`/`.mp3` voice uploads directly from the Web UI!
- **Piper ONNX Persian voices** (`fa_IR-ganji_adabi-medium`, `fa_IR-ganji-medium`, `fa_IR-reza_ibrahim-medium`) in `storage/piper/`

## Running the Project

```bash
cd /home/perwiz/Projects/Perwiz/PersianTTS
npm run dev      # Web UI (:4000) + NestJS API (:4100) + Python worker (:4105)
```

Or production single-server mode:

```bash
npm run build
npm start        # Web UI + API + Worker served at http://localhost:4100
```

## Persian Speech Markup Standard (PSML)

1. **Inline Word Pronunciation (`[word|phoneme]`):**
   ```text
   با قفل اتمیک [ردیس|rediss]، فروش [مویرگی|muyragiye] را مدیریت کنید.
   ```
2. **Per-Block Voice, Emotion & Speaking Structure (`@block ...`):**
   ```text
   @block voice=broadcaster_male emotion=broadcast pauseAfter=350
   چطور می‌توانیم فروش مویرگی را هوشمند کنیم؟

   @block voice=female_studio emotion=warm_story pauseAfter=350
   با سامانه هوشمند [پخشِ زمرد|paxSe1 zomorrod]!
   ```
3. **Inline Pauses (`[pause:350ms]`):** Insert exact silence gaps anywhere inside a sentence.
4. **Custom Pronunciation Dictionary (`storage/lexicon.json`):** Editable directly from the Web UI (`فرهنگ تلفظ`).
5. **Two-Step Phoneme & Multi-Voice Inspector:** Click **"تحلیل آوایی"** to inspect and edit per-chunk voice, emotion, pause (`ms`), and romanized phonemes (`A=آ, a=َ, e=ِ, o=ُ, ?=ع/ء, S=ش, C=چ, ;=ژ, x=خ, q=ق/غ, 1=کسره اضافه`) before synthesizing `.wav` or `.mp3`.
