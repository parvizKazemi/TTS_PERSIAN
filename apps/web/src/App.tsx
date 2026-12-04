import React, { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  AudioLines,
  BookMarked,
  CheckCircle2,
  Download,
  History,
  Mic,
  Pause,
  Play,
  RefreshCw,
  Sliders,
  Sparkles,
  Trash2,
  Upload,
  UserCheck,
  Volume2,
  Wand2,
} from 'lucide-react';
import { ttsApi } from './api';
import { LexiconModal } from './components/LexiconModal';
import { PhonemeCheatSheet } from './components/PhonemeCheatSheet';
import type {
  HistoryItem,
  PhonemeChunk,
  SynthesizeResponse,
  TtsHealth,
  VoiceInfo,
} from './types';

const DEMO_SCRIPTS = {
  commercial: `@block voice=executive_male emotion=serious_formal rate=0.98 pauseAfter=450
فروش [مویرگی|muyragiye] سنتی، [کُند|kond] و پُر از خطاست!

@block voice=broadcaster_male emotion=broadcast rate=1.0 pauseAfter=400
با سامانه هوشمند [پخشِ زمرد|paxSe1 zomorrod] آشنا شوید. [pause:260ms] کنترل کامل از انبار تا فروشگاه.

@block voice=energetic_male emotion=energetic_promo rate=1.05 pauseAfter=350
با قفل اتمیک [ردیس|rediss]، تداخل فروش همزمان به صفر می‌رسد و موتور پورسانت جلالی، فیش حقوقی را با خروجی [اکسل|?eksel] و [پی‌دی‌اف|pi di ?ef] صادر می‌کند.`,

  dialogue: `@block voice=broadcaster_male emotion=broadcast pauseAfter=350
چطور می‌توانیم فروش مویرگی و انبارها را همزمان کنترل کنیم؟

@block voice=female_studio emotion=warm_story pauseAfter=350
با سامانه هوشمند [پخشِ زمرد|paxSe1 zomorrod]! تمام سفارش‌ها و موجودی انبارها، به‌صورت خودکار هماهنگ می‌شوند.`,

  story: `@block voice=calm_male emotion=warm_story rate=0.95 pauseAfter=400
سلام! به استودیو گویندگی هوشمند خوش آمدید. [pause:300ms]
در این سیستم می‌توانید صدا، لحن، سرعت و تلفظ دقیق هر واژه فارسی را به‌سادگی کنترل کنید.`,
};

export default function App() {
  const [health, setHealth] = useState<TtsHealth | null>(null);
  const [lexicon, setLexicon] = useState<Record<string, string>>({});
  const [lexiconOpen, setLexiconOpen] = useState(false);
  const [showGuide, setShowGuide] = useState(true);

  // Script & Studio Controls
  const [title, setTitle] = useState('emerald-narration');
  const [script, setScript] = useState(DEMO_SCRIPTS.commercial);
  const [engine, setEngine] = useState('pocket-tts-v2');
  const [defaultEmotion, setDefaultEmotion] = useState('broadcast');
  const [defaultPrompt, setDefaultPrompt] = useState('broadcaster_male.wav');
  const [masterRate, setMasterRate] = useState(1.0);
  const [masterPitch, setMasterPitch] = useState(0.0);
  const [commaPauseMs, setCommaPauseMs] = useState(150);
  const [sentencePauseMs, setSentencePauseMs] = useState(260);
  const [blockPauseMs, setBlockPauseMs] = useState(380);
  const [maxTokens, setMaxTokens] = useState(19);
  const [useLexicon, setUseLexicon] = useState(true);
  const [loudnorm, setLoudnorm] = useState(true);
  const [applyPresetEq, setApplyPresetEq] = useState(true);
  const [outputFormat, setOutputFormat] = useState<'wav' | 'mp3'>('wav');

  // Step 2: Editable Phoneme Chunks
  const [chunks, setChunks] = useState<PhonemeChunk[]>([]);
  const [phonemizing, setPhonemizing] = useState(false);
  const [synthesizing, setSynthesizing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Output & History
  const [result, setResult] = useState<SynthesizeResponse | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [uploadingPrompt, setUploadingPrompt] = useState(false);
  const [promptPreviewPlaying, setPromptPreviewPlaying] = useState<string | null>(null);

  const loadInitial = useCallback(async () => {
    try {
      const [h, lex, hist] = await Promise.all([
        ttsApi.health(),
        ttsApi.getLexicon(),
        ttsApi.history(),
      ]);
      setHealth(h);
      setLexicon(lex);
      setHistory(hist.items);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در اتصال به سرور NestJS');
    }
  }, []);

  useEffect(() => {
    void loadInitial();
    const timer = setInterval(() => {
      void ttsApi
        .health()
        .then((h) => setHealth(h))
        .catch(() => undefined);
    }, 5000);
    return () => clearInterval(timer);
  }, [loadInitial]);

  async function handlePhonemize() {
    setError(null);
    setPhonemizing(true);
    try {
      const res = await ttsApi.phonemize({
        script,
        defaultEmotion,
        defaultPrompt,
        maxTokens,
        minTokens: 7,
        commaPauseMs,
        sentencePauseMs,
        blockPauseMs,
        useLexicon,
      });
      setChunks(res.chunks);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تحلیل آوایی');
    } finally {
      setPhonemizing(false);
    }
  }

  async function handleSynthesize() {
    setError(null);
    setSynthesizing(true);
    try {
      let targetChunks = chunks;
      if (targetChunks.length === 0) {
        const ph = await ttsApi.phonemize({
          script,
          defaultEmotion,
          defaultPrompt,
          maxTokens,
          minTokens: 7,
          commaPauseMs,
          sentencePauseMs,
          blockPauseMs,
          useLexicon,
        });
        targetChunks = ph.chunks;
        setChunks(targetChunks);
      }

      const res = await ttsApi.synthesize({
        engine,
        chunks: targetChunks,
        defaultEmotion,
        defaultPrompt,
        masterRate,
        masterPitch,
        loudnorm,
        applyPresetEq,
        outputFormat,
        title,
      });
      setResult(res);
      setHistory((prev) => [res.historyEntry, ...prev.filter((i) => i.jobId !== res.jobId)]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در تولید صدا');
    } finally {
      setSynthesizing(false);
    }
  }

  async function handleUploadPrompt(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPrompt(true);
    setError(null);
    try {
      const cleanName = file.name.replace(/\.[^.]+$/, '');
      const { promptFile } = await ttsApi.uploadPrompt(file, cleanName);
      const h = await ttsApi.health();
      setHealth(h);
      setDefaultPrompt(promptFile);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'خطا در آپلود نمونه صدا');
    } finally {
      setUploadingPrompt(false);
      e.target.value = '';
    }
  }

  function insertSnippet(snippet: string) {
    setScript((prev) => `${prev}${prev.endsWith('\n') || !prev ? '' : '\n'}${snippet}`);
  }

  function updateChunk(idx: number, patch: Partial<PhonemeChunk>) {
    setChunks((prev) => prev.map((c, i) => (i === idx ? { ...c, ...patch } : c)));
  }

  const presets = health?.presets ?? {};
  const voices: VoiceInfo[] = health?.voices ?? [
    {
      id: 'broadcaster_male',
      labelFa: 'شهرام — گوینده خبری و تبلیغاتی',
      descriptionFa: 'صدای مقتدر، شفاف و حرفه‌ای',
      gender: 'male',
      engine: 'pocket-tts-v2',
      promptFile: 'broadcaster_male.wav',
      isCustom: false,
    },
  ];

  return (
    <div dir="rtl" lang="fa" className="min-h-screen bg-[#060f0d] text-slate-100">
      {/* Top Studio Header */}
      <header className="sticky top-0 z-30 border-b border-white/10 bg-[#081512]/90 backdrop-blur-md">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-5 py-3.5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-emerald-500 to-teal-700 shadow-lg shadow-emerald-950/50">
              <AudioLines className="h-6 w-6 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-extrabold text-white">
                  استودیو گویندگی فارسی (PersianTTS)
                </h1>
                <span className="rounded-md border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                  Local AI Studio
                </span>
              </div>
              <p className="text-xs text-slate-400">
                کنترل استاندارد تلفظ، احساس، سرعت و ساختار جملات روی مدل‌های بومی
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              className={`inline-flex items-center gap-2 rounded-xl border px-3 py-1.5 text-xs font-bold ${
                health?.ready
                  ? 'border-emerald-500/35 bg-emerald-500/15 text-emerald-300'
                  : 'border-amber-500/35 bg-amber-500/15 text-amber-300'
              }`}
            >
              <Activity className="h-3.5 w-3.5" />
              <span>
                {health?.ready
                  ? 'هسته گوینده و G2P آماده است'
                  : health?.workerConnected
                    ? 'در حال بارگذاری مدل‌های محلی...'
                    : 'در انتظار اتصال به موتور پایتون'}
              </span>
            </div>

            <button
              type="button"
              onClick={() => setLexiconOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-xl border border-white/15 bg-white/5 px-3.5 py-1.5 text-xs font-bold text-slate-200 hover:border-emerald-400/50 hover:bg-emerald-500/10"
            >
              <BookMarked className="h-4 w-4 text-emerald-400" />
              <span>فرهنگ تلفظ ({Object.keys(lexicon).length})</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGuide((v) => !v)}
              className="rounded-xl border border-white/15 bg-white/5 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:bg-white/10"
            >
              {showGuide ? 'مخفی‌سازی راهنما' : 'نمایش راهنمای استاندارد'}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-7xl space-y-5 px-5 py-6">
        {error && (
          <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-200">
            {error}
          </div>
        )}

        {showGuide && <PhonemeCheatSheet />}

        <div className="grid gap-5 lg:grid-cols-12">
          {/* Right Config Column (4 cols in RTL = right side) */}
          <aside className="space-y-4 lg:col-span-4">
            {/* Engine & Emotion Card */}
            <section className="space-y-4 rounded-2xl border border-white/10 bg-[#0b1916] p-5">
              <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                <Sliders className="h-4 w-4 text-emerald-400" />
                <span>تنظیمات مدل، احساس و ساختار صدا</span>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-300">
                  مدل گفتار محلی (Local TTS Engine)
                </label>
                <select
                  value={engine}
                  onChange={(e) => setEngine(e.target.value)}
                  className="w-full rounded-xl border border-white/15 bg-[#060f0d] px-3 py-2.5 text-sm font-semibold text-white focus:border-emerald-400 focus:outline-none"
                >
                  <option value="pocket-tts-v2">
                    Pocket-TTS Farsi v2 (صدای طبیعی + کلونینگ احساس)
                  </option>
                  <option value="piper-ganji-adabi">Piper ONNX — گنجی ادبی</option>
                  <option value="piper-ganji">Piper ONNX — گنجی</option>
                  <option value="piper-reza">Piper ONNX — رضا ابراهیم</option>
                </select>
              </div>

              <div>
                <label className="mb-1.5 block text-xs font-bold text-slate-300">
                  احساس و لحن بیان (Emotion Preset)
                </label>
                <select
                  value={defaultEmotion}
                  onChange={(e) => {
                    const next = e.target.value;
                    setDefaultEmotion(next);
                    const p = presets[next];
                    if (p) {
                      setCommaPauseMs(p.commaPauseMs);
                      setSentencePauseMs(p.sentencePauseMs);
                    }
                  }}
                  className="w-full rounded-xl border border-white/15 bg-[#060f0d] px-3 py-2.5 text-sm font-semibold text-white focus:border-emerald-400 focus:outline-none"
                >
                  {Object.entries(presets).map(([key, p]) => (
                    <option key={key} value={key}>
                      {p.labelFa}
                    </option>
                  ))}
                  {Object.keys(presets).length === 0 && (
                    <option value="broadcast">گوینده خبری و تبلیغاتی</option>
                  )}
                </select>
              </div>

              {/* Dedicated Voice Selector */}
              {engine === 'pocket-tts-v2' && (
                <div className="space-y-2.5 rounded-xl border border-emerald-500/20 bg-black/30 p-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-300">
                      <UserCheck className="h-4 w-4" />
                      <span>انتخاب گوینده / صدا ({voices.length})</span>
                    </div>
                    <label className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-emerald-500/35 bg-emerald-500/15 px-2.5 py-1 text-[11px] font-bold text-emerald-300 hover:bg-emerald-500/25">
                      <Upload className="h-3 w-3" />
                      <span>{uploadingPrompt ? 'در حال تبدیل...' : 'آپلود صدای جدید'}</span>
                      <input
                        type="file"
                        accept="audio/*"
                        className="hidden"
                        onChange={(e) => void handleUploadPrompt(e)}
                      />
                    </label>
                  </div>

                  <div className="max-h-56 space-y-1.5 overflow-y-auto pe-0.5">
                    {voices.map((v) => {
                      const active = defaultPrompt === v.promptFile;
                      const genderLabel =
                        v.gender === 'female'
                          ? 'خانم'
                          : v.gender === 'male'
                            ? 'آقا'
                            : 'سفارشی';
                      const genderCls =
                        v.gender === 'female'
                          ? 'bg-pink-500/15 text-pink-300 border-pink-500/30'
                          : v.gender === 'male'
                            ? 'bg-sky-500/15 text-sky-300 border-sky-500/30'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/30';
                      return (
                        <div
                          key={v.promptFile}
                          onClick={() => setDefaultPrompt(v.promptFile)}
                          className={`flex cursor-pointer items-center justify-between gap-2 rounded-xl border px-2.5 py-2 transition ${
                            active
                              ? 'border-emerald-400 bg-emerald-500/15'
                              : 'border-white/10 bg-white/[0.02] hover:border-white/25'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="truncate text-xs font-extrabold text-white">
                                {v.labelFa}
                              </span>
                              <span
                                className={`shrink-0 rounded-md border px-1.5 py-0.5 text-[10px] font-bold ${genderCls}`}
                              >
                                {genderLabel}
                              </span>
                            </div>
                            <div className="truncate text-[11px] text-slate-400">
                              {v.descriptionFa}
                            </div>
                          </div>
                          <button
                            type="button"
                            title="پخش نمونه صدا"
                            onClick={(ev) => {
                              ev.stopPropagation();
                              const audio = new Audio(
                                `/api/v1/tts/prompts/${encodeURIComponent(v.promptFile)}`,
                              );
                              setPromptPreviewPlaying(v.promptFile);
                              audio.onended = () => setPromptPreviewPlaying(null);
                              void audio.play();
                            }}
                            className="shrink-0 rounded-lg border border-white/15 bg-white/5 p-1.5 text-emerald-300 hover:bg-emerald-500/20"
                          >
                            {promptPreviewPlaying === v.promptFile ? (
                              <Pause className="h-3.5 w-3.5" />
                            ) : (
                              <Play className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Speaking Structure Sliders */}
              <div className="space-y-3 border-t border-white/10 pt-3">
                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-300">سرعت کلی بیان</span>
                    <span dir="ltr" className="font-mono font-bold text-emerald-300">
                      {masterRate.toFixed(2)}x
                    </span>
                  </div>
                  <input
                    type="range"
                    min="0.80"
                    max="1.25"
                    step="0.01"
                    value={masterRate}
                    onChange={(e) => setMasterRate(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <div>
                  <div className="mb-1 flex justify-between text-xs">
                    <span className="text-slate-300">تغییر گام صدا (Pitch)</span>
                    <span dir="ltr" className="font-mono font-bold text-emerald-300">
                      {masterPitch > 0 ? `+${masterPitch}` : masterPitch} st
                    </span>
                  </div>
                  <input
                    type="range"
                    min="-4"
                    max="4"
                    step="0.2"
                    value={masterPitch}
                    onChange={(e) => setMasterPitch(Number(e.target.value))}
                    className="w-full accent-emerald-500"
                  />
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      مکث ویرگول (ms)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="1500"
                      step="20"
                      value={commaPauseMs}
                      onChange={(e) => setCommaPauseMs(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#060f0d] px-2 py-1.5 text-xs font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      مکث جمله (ms)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="2000"
                      step="20"
                      value={sentencePauseMs}
                      onChange={(e) => setSentencePauseMs(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#060f0d] px-2 py-1.5 text-xs font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      مکث بلوک (ms)
                    </label>
                    <input
                      type="number"
                      min="0"
                      max="3000"
                      step="20"
                      value={blockPauseMs}
                      onChange={(e) => setBlockPauseMs(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#060f0d] px-2 py-1.5 text-xs font-bold text-white"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-1">
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      سقف توکن هر قطعه
                    </label>
                    <input
                      type="number"
                      min="10"
                      max="25"
                      value={maxTokens}
                      onChange={(e) => setMaxTokens(Number(e.target.value))}
                      className="w-full rounded-lg border border-white/15 bg-[#060f0d] px-2.5 py-1.5 text-xs font-bold text-white"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-400">
                      فرمت خروجی
                    </label>
                    <select
                      value={outputFormat}
                      onChange={(e) => setOutputFormat(e.target.value as 'wav' | 'mp3')}
                      className="w-full rounded-lg border border-white/15 bg-[#060f0d] px-2.5 py-1.5 text-xs font-bold text-white"
                    >
                      <option value="wav">WAV استودیویی</option>
                      <option value="mp3">MP3 فشرده</option>
                    </select>
                  </div>
                </div>

                <div className="space-y-2 pt-1 text-xs">
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={useLexicon}
                      onChange={(e) => setUseLexicon(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    <span>اعمال خودکار فرهنگ تلفظ اختصاصی (Lexicon)</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={applyPresetEq}
                      onChange={(e) => setApplyPresetEq(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    <span>اکولایزر استودیویی متناسب با احساس</span>
                  </label>
                  <label className="flex cursor-pointer items-center gap-2">
                    <input
                      type="checkbox"
                      checked={loudnorm}
                      onChange={(e) => setLoudnorm(e.target.checked)}
                      className="accent-emerald-500"
                    />
                    <span>تنظیم استاندارد بلندی صدا (-15 LUFS)</span>
                  </label>
                </div>
              </div>
            </section>

            {/* History List */}
            <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1916] p-5">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2 text-sm font-extrabold text-white">
                  <History className="h-4 w-4 text-amber-400" />
                  <span>تاریخچه خروجی‌ها</span>
                </div>
                <span className="fa-nums text-xs text-slate-400">
                  {history.length} فایل
                </span>
              </div>

              <div className="max-h-72 space-y-2 overflow-y-auto">
                {history.length === 0 && (
                  <p className="text-xs text-slate-500">
                    هنوز فایل صوتی تولید نشده است.
                  </p>
                )}
                {history.map((item) => (
                  <div
                    key={item.jobId}
                    className="rounded-xl border border-white/10 bg-black/25 p-3 text-xs"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold text-white">
                        {item.filename}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <span className="fa-nums text-[11px] text-emerald-300">
                          {item.durationSec}s
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            await ttsApi.deleteHistoryItem(item.filename);
                            setHistory((prev) =>
                              prev.filter((h) => h.filename !== item.filename),
                            );
                          }}
                          className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                    <p className="mt-1 truncate text-[11px] text-slate-400">
                      {item.scriptPreview}
                    </p>
                    <audio
                      controls
                      preload="none"
                      src={`/api/v1/tts/audio/${encodeURIComponent(item.filename)}`}
                      className="mt-2 h-8 w-full"
                    />
                  </div>
                ))}
              </div>
            </section>
          </aside>

          {/* Left Workspace Column (8 cols) */}
          <div className="space-y-5 lg:col-span-8">
            {/* Script Editor Card */}
            <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1916] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Mic className="h-5 w-5 text-emerald-400" />
                  <h2 className="text-base font-extrabold text-white">
                    متن نریشن با ساختار استاندارد و برچسب تلفظ
                  </h2>
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => setScript(DEMO_SCRIPTS.commercial)}
                    className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/10"
                  >
                    نمونه تبلیغاتی
                  </button>
                  <button
                    type="button"
                    onClick={() => setScript(DEMO_SCRIPTS.dialogue)}
                    className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/10"
                  >
                    گفتگوی دونفره
                  </button>
                  <button
                    type="button"
                    onClick={() => setScript(DEMO_SCRIPTS.story)}
                    className="rounded-lg border border-white/15 bg-white/5 px-2.5 py-1 text-xs font-semibold text-slate-200 hover:bg-white/10"
                  >
                    نمونه داستانی
                  </button>
                </div>
              </div>

              {/* Markup Insert Toolbar */}
              <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs">
                <span className="font-bold text-slate-400">درج سریع برچسب:</span>
                <button
                  type="button"
                  onClick={() =>
                    insertSnippet(
                      `@block voice=${defaultPrompt.replace('.wav', '')} emotion=${defaultEmotion} pauseAfter=350\n`,
                    )
                  }
                  className="rounded-lg bg-cyan-500/15 px-2.5 py-1 font-semibold text-cyan-300 hover:bg-cyan-500/25"
                >
                  + بلوک گوینده و احساس
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('[کلمه|phoneme] ')}
                  className="rounded-lg bg-amber-500/15 px-2.5 py-1 font-semibold text-amber-300 hover:bg-amber-500/25"
                >
                  + تلفظ دلخواه
                </button>
                <button
                  type="button"
                  onClick={() => insertSnippet('[pause:350ms] ')}
                  className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-semibold text-emerald-300 hover:bg-emerald-500/25"
                >
                  + مکث ۳۵۰ms
                </button>
                <div className="ms-auto flex items-center gap-2">
                  <span className="text-slate-400">نام فایل:</span>
                  <input
                    type="text"
                    dir="ltr"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    className="w-36 rounded-lg border border-white/15 bg-[#060f0d] px-2.5 py-1 font-mono text-xs text-white"
                  />
                </div>
              </div>

              <textarea
                rows={7}
                value={script}
                onChange={(e) => {
                  setScript(e.target.value);
                  setChunks([]);
                }}
                placeholder="جملات فارسی خود را با برچسب‌های احساس و کنترل تلفظ وارد کنید..."
                className="w-full rounded-xl border border-white/15 bg-[#060f0d] p-4 text-base leading-relaxed text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
              />

              <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                  type="button"
                  disabled={phonemizing || !health?.ready}
                  onClick={() => void handlePhonemize()}
                  className="inline-flex items-center gap-2 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-5 py-2.5 text-sm font-extrabold text-emerald-300 hover:bg-emerald-500/25 disabled:opacity-50"
                >
                  <Wand2 className="h-4 w-4" />
                  <span>
                    {phonemizing
                      ? 'در حال تحلیل آوایی...'
                      : '۱. تحلیل آوایی و بررسی تلفظ کلمات'}
                  </span>
                </button>

                <button
                  type="button"
                  disabled={synthesizing || !health?.ready}
                  onClick={() => void handleSynthesize()}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-l from-emerald-600 to-teal-600 px-6 py-2.5 text-sm font-extrabold text-white shadow-lg shadow-emerald-950/60 hover:from-emerald-500 hover:to-teal-500 disabled:opacity-50"
                >
                  <Volume2 className="h-4 w-4" />
                  <span>
                    {synthesizing
                      ? 'در حال تولید فایل صوتی...'
                      : '۲. تولید و پخش صدای نهایی'}
                  </span>
                </button>
              </div>
            </section>

            {/* Generated Audio Result Banner */}
            {result && (
              <section className="rounded-2xl border border-emerald-500/40 bg-gradient-to-br from-emerald-950/60 to-[#0b1916] p-5 shadow-xl">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                    <div>
                      <h3 className="text-sm font-extrabold text-white">
                        فایل صوتی آماده شد: {result.filename}
                      </h3>
                      <p className="fa-nums text-xs text-emerald-300">
                        مدت زمان: {result.durationSec} ثانیه • فرمت:{' '}
                        {result.format.toUpperCase()}
                      </p>
                    </div>
                  </div>
                  <a
                    href={result.audioUrl}
                    download={result.filename}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-4 py-2 text-xs font-extrabold text-white hover:bg-emerald-500"
                  >
                    <Download className="h-4 w-4" />
                    <span>دانلود فایل نهایی</span>
                  </a>
                </div>
                <audio
                  controls
                  autoPlay
                  src={result.audioUrl}
                  className="mt-4 w-full"
                />
              </section>
            )}

            {/* Step 2: Editable Chunk & Phoneme Inspector */}
            <section className="space-y-3 rounded-2xl border border-white/10 bg-[#0b1916] p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-5 w-5 text-amber-400" />
                  <div>
                    <h2 className="text-base font-extrabold text-white">
                      بازبینی و ویرایش دقیق آواها (قطعه به قطعه)
                    </h2>
                    <p className="text-xs text-slate-400">
                      کسره اضافه (1)، حروف صدادار و مکث پس از هر بخش را قبل از تولید صدا اصلاح کنید
                    </p>
                  </div>
                </div>
                {chunks.length > 0 && (
                  <span className="fa-nums rounded-lg bg-white/5 px-3 py-1 text-xs font-bold text-slate-300">
                    {chunks.length} قطعه گفتاری
                  </span>
                )}
              </div>

              {chunks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-white/15 bg-black/20 p-8 text-center text-sm text-slate-400">
                  روی دکمه «تحلیل آوایی» کلیک کنید تا ساختار جملات و تلفظ دقیق هر کلمه نمایش داده شود، یا مستقیماً دکمه «تولید صدا» را بزنید.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {chunks.map((ch, idx) => {
                    const overBudget = ch.tokenCount > 19;
                    return (
                      <div
                        key={ch.id}
                        className="rounded-xl border border-white/10 bg-black/25 p-3.5"
                      >
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <span className="fa-nums rounded-md bg-emerald-500/20 px-2 py-0.5 text-xs font-bold text-emerald-300">
                              #{idx + 1}
                            </span>
                            <span className="text-sm font-bold text-white">
                              {ch.persianText}
                            </span>
                          </div>
                          <div className="flex items-center gap-2 text-xs">
                            <span
                              className={`fa-nums rounded-md px-2 py-0.5 font-bold ${
                                overBudget
                                  ? 'bg-amber-500/20 text-amber-300'
                                  : 'bg-white/10 text-slate-300'
                              }`}
                            >
                              {ch.tokenCount} توکن
                            </span>
                            {engine === 'pocket-tts-v2' && (
                              <select
                                value={ch.promptFile}
                                onChange={(e) =>
                                  updateChunk(idx, { promptFile: e.target.value })
                                }
                                className="max-w-44 rounded-lg border border-white/15 bg-[#060f0d] px-2 py-1 text-xs text-emerald-300"
                              >
                                {voices.map((v) => (
                                  <option key={v.promptFile} value={v.promptFile}>
                                    {v.labelFa}
                                  </option>
                                ))}
                              </select>
                            )}
                            <select
                              value={ch.emotion}
                              onChange={(e) => {
                                updateChunk(idx, { emotion: e.target.value });
                              }}
                              className="rounded-lg border border-white/15 bg-[#060f0d] px-2 py-1 text-xs text-slate-200"
                            >
                              {Object.entries(presets).map(([k, p]) => (
                                <option key={k} value={k}>
                                  {p.labelFa}
                                </option>
                              ))}
                            </select>
                            <div className="flex items-center gap-1">
                              <span className="text-[11px] text-slate-400">مکث:</span>
                              <input
                                type="number"
                                min="0"
                                max="3000"
                                step="20"
                                value={ch.pauseAfterMs}
                                onChange={(e) =>
                                  updateChunk(idx, { pauseAfterMs: Number(e.target.value) })
                                }
                                className="w-16 rounded-lg border border-white/15 bg-[#060f0d] px-1.5 py-0.5 text-xs text-white"
                              />
                            </div>
                            <button
                              type="button"
                              title="تغییر بذر تصادفی صدا برای رفع لغزش احتمالی"
                              onClick={() => updateChunk(idx, { seed: ch.seed + 37 })}
                              className="rounded-lg border border-white/15 bg-white/5 p-1 text-slate-300 hover:bg-white/10"
                            >
                              <RefreshCw className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <input
                          type="text"
                          dir="ltr"
                          value={ch.phonemes}
                          onChange={(e) =>
                            updateChunk(idx, { phonemes: e.target.value })
                          }
                          className="w-full rounded-lg border border-white/10 bg-[#060f0d] px-3 py-2 font-mono text-sm text-emerald-300 focus:border-emerald-400 focus:outline-none"
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </div>
      </main>

      {lexiconOpen && (
        <LexiconModal
          open={lexiconOpen}
          lexicon={lexicon}
          onClose={() => setLexiconOpen(false)}
          onSave={async (next) => {
            const saved = await ttsApi.saveLexicon(next);
            setLexicon(saved);
          }}
        />
      )}
    </div>
  );
}
