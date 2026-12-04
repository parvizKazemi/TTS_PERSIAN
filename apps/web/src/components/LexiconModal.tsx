import React, { useState } from 'react';
import { BookMarked, Plus, Save, Trash2, X } from 'lucide-react';

interface LexiconModalProps {
  open: boolean;
  lexicon: Record<string, string>;
  onClose: () => void;
  onSave: (next: Record<string, string>) => Promise<void>;
}

export const LexiconModal: React.FC<LexiconModalProps> = ({
  open,
  lexicon,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<Array<{ word: string; phoneme: string }>>(() =>
    Object.entries(lexicon).map(([word, phoneme]) => ({ word, phoneme })),
  );
  const [newWord, setNewWord] = useState('');
  const [newPhoneme, setNewPhoneme] = useState('');
  const [saving, setSaving] = useState(false);

  if (!open) return null;

  function addEntry() {
    if (!newWord.trim() || !newPhoneme.trim()) return;
    setDraft((prev) => [
      { word: newWord.trim(), phoneme: newPhoneme.trim() },
      ...prev.filter((r) => r.word !== newWord.trim()),
    ]);
    setNewWord('');
    setNewPhoneme('');
  }

  async function handleSave() {
    setSaving(true);
    try {
      const next: Record<string, string> = {};
      for (const row of draft) {
        if (row.word.trim() && row.phoneme.trim()) {
          next[row.word.trim()] = row.phoneme.trim();
        }
      }
      await onSave(next);
      onClose();
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div className="flex max-h-[85vh] w-full max-w-2xl flex-col rounded-2xl border border-emerald-500/30 bg-[#0b1916] shadow-2xl">
        <div className="flex items-center justify-between border-b border-white/10 px-5 py-4">
          <div className="flex items-center gap-2.5">
            <BookMarked className="h-5 w-5 text-emerald-400" />
            <div>
              <h3 className="text-base font-bold text-white">
                فرهنگ تلفظ اختصاصی (Lexicon)
              </h3>
              <p className="text-xs text-slate-400">
                تبدیل خودکار کلمات خاص، برندها و اصطلاحات فنی به آوانگاری دقیق
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 border-b border-white/10 bg-black/25 px-5 py-3">
          <input
            type="text"
            value={newWord}
            onChange={(e) => setNewWord(e.target.value)}
            placeholder="کلمه فارسی (مثلاً ردیس)"
            className="flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 text-sm text-white placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
          <input
            type="text"
            dir="ltr"
            value={newPhoneme}
            onChange={(e) => setNewPhoneme(e.target.value)}
            placeholder="Phoneme (e.g. rediss)"
            className="flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2 font-mono text-sm text-emerald-300 placeholder:text-slate-500 focus:border-emerald-400 focus:outline-none"
          />
          <button
            type="button"
            onClick={addEntry}
            className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-600 px-3.5 py-2 text-sm font-bold text-white hover:bg-emerald-500"
          >
            <Plus className="h-4 w-4" />
            <span>افزودن</span>
          </button>
        </div>

        <div className="flex-1 space-y-2 overflow-y-auto p-5">
          {draft.map((row, idx) => (
            <div
              key={`${row.word}-${idx}`}
              className="flex items-center gap-2 rounded-xl border border-white/10 bg-white/[0.03] px-3 py-2"
            >
              <input
                type="text"
                value={row.word}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft((prev) =>
                    prev.map((item, i) => (i === idx ? { ...item, word: val } : item)),
                  );
                }}
                className="w-1/2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 text-sm font-semibold text-white"
              />
              <input
                type="text"
                dir="ltr"
                value={row.phoneme}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraft((prev) =>
                    prev.map((item, i) =>
                      i === idx ? { ...item, phoneme: val } : item,
                    ),
                  );
                }}
                className="w-1/2 rounded-lg border border-white/10 bg-black/30 px-2.5 py-1.5 font-mono text-sm text-emerald-300"
              />
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => prev.filter((_, i) => i !== idx))
                }
                className="rounded-lg p-1.5 text-rose-400 hover:bg-rose-500/20"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-white/10 px-5 py-3.5">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-white/15 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5"
          >
            انصراف
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
          >
            <Save className="h-4 w-4" />
            <span>{saving ? 'در حال ذخیره...' : 'ذخیره فرهنگ تلفظ'}</span>
          </button>
        </div>
      </div>
    </div>
  );
};
