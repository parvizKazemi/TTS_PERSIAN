export interface EmotionPreset {
  labelFa: string;
  labelEn: string;
  prompt: string;
  temperature: number;
  rate: number;
  pitchSemitones: number;
  commaPauseMs: number;
  sentencePauseMs: number;
}

export interface VoiceInfo {
  id: string;
  labelFa: string;
  descriptionFa: string;
  gender: 'male' | 'female' | 'custom';
  engine: string;
  promptFile: string;
  isCustom: boolean;
}

export interface TtsHealth {
  apiStatus: string;
  workerConnected: boolean;
  ready: boolean;
  models?: {
    pocketTtsFarsiV2: boolean;
    homoGe2pe: boolean;
    piperModels: string[];
  };
  prompts?: string[];
  voices?: VoiceInfo[];
  presets?: Record<string, EmotionPreset>;
  error?: string;
}

export interface PhonemeChunk {
  id: string;
  blockIndex: number;
  persianText: string;
  phonemes: string;
  spokenPhonemes: string;
  tokenCount: number;
  emotion: string;
  promptFile: string;
  pauseAfterMs: number;
  rate: number | null;
  pitchSemitones: number | null;
  temperature: number | null;
  seed: number;
}

export interface ChunkTiming {
  id: string;
  startSec: number;
  endSec: number;
  durationSec: number;
  emotion: string;
}

export interface HistoryItem {
  jobId: string;
  title: string;
  filename: string;
  format: string;
  engine: string;
  defaultEmotion: string;
  durationSec: number;
  createdAt: string;
  scriptPreview: string;
}

export interface SynthesizeResponse {
  jobId: string;
  filename: string;
  format: string;
  durationSec: number;
  audioUrl: string;
  chunks: ChunkTiming[];
  historyEntry: HistoryItem;
}
