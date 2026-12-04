import type { HistoryItem, PhonemeChunk, SynthesizeResponse, TtsHealth } from './types';

const API_BASE = '/api/v1/tts';

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  const txt = await res.text();
  if (!res.ok) {
    let msg = txt;
    try {
      const parsed = JSON.parse(txt) as { message?: string };
      if (parsed.message) msg = parsed.message;
    } catch {
      // keep raw text
    }
    throw new Error(msg || `HTTP ${res.status}`);
  }
  return JSON.parse(txt) as T;
}

export const ttsApi = {
  health: () => requestJson<TtsHealth>(`${API_BASE}/health`),

  getLexicon: () => requestJson<Record<string, string>>(`${API_BASE}/lexicon`),

  saveLexicon: (entries: Record<string, string>) =>
    requestJson<Record<string, string>>(`${API_BASE}/lexicon`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries }),
    }),

  uploadPrompt: async (file: File, name: string) => {
    const form = new FormData();
    form.append('file', file);
    form.append('name', name);
    return requestJson<{ promptFile: string }>(`${API_BASE}/prompts`, {
      method: 'POST',
      body: form,
    });
  },

  phonemize: (payload: {
    script: string;
    defaultEmotion: string;
    defaultPrompt?: string;
    maxTokens: number;
    minTokens: number;
    commaPauseMs?: number;
    sentencePauseMs?: number;
    blockPauseMs: number;
    useLexicon: boolean;
  }) =>
    requestJson<{ chunks: PhonemeChunk[]; lexiconCount: number }>(
      `${API_BASE}/phonemize`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      },
    ),

  synthesize: (payload: {
    engine: string;
    chunks: PhonemeChunk[];
    defaultEmotion: string;
    defaultPrompt?: string;
    masterRate: number;
    masterPitch: number;
    loudnorm: boolean;
    applyPresetEq: boolean;
    outputFormat: 'wav' | 'mp3';
    title: string;
  }) =>
    requestJson<SynthesizeResponse>(`${API_BASE}/synthesize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    }),

  history: () => requestJson<{ items: HistoryItem[] }>(`${API_BASE}/history`),

  deleteHistoryItem: (filename: string) =>
    requestJson<{ deleted: string }>(
      `${API_BASE}/audio/${encodeURIComponent(filename)}`,
      { method: 'DELETE' },
    ),
};
