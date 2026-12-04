import React from 'react';
import { BookOpen, Sparkles } from 'lucide-react';

const PHONEME_MAP = [
  { sym: 'A', fa: 'آ کشیده (مثل آب)', ex: '?Ab' },
  { sym: 'a', fa: 'فتحه / زَبَر (مثل دست)', ex: 'dast' },
  { sym: 'e', fa: 'کسره / زیر (مثل دل)', ex: 'del' },
  { sym: 'o', fa: 'ضمه / پیش (مثل گل)', ex: 'gol' },
  { sym: '?', fa: 'همزه / عین (ابتدای مصوت)', ex: '?anbAr' },
  { sym: 'S', fa: 'ش (مثل شهر)', ex: 'Sahr' },
  { sym: 'C', fa: 'چ (مثل چراغ)', ex: 'CerAq' },
  { sym: ';', fa: 'ژ (مثل ژاله)', ex: ';Ale' },
  { sym: 'x', fa: 'خ (مثل خوب)', ex: 'xub' },
  { sym: 'q', fa: 'ق / غ (مثل قلب)', ex: 'qalb' },
  { sym: '1', fa: 'قفل کسره اضافه (جلوگیری از شکست)', ex: 'foruSe1' },
];

export const PhonemeCheatSheet: React.FC = () => {
  return (
    <div className="rounded-2xl border border-emerald-500/25 bg-[#0b1916] p-4 text-xs">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 font-bold text-emerald-300">
          <BookOpen className="h-4 w-4" />
          <span>استاندارد ساختار گفتار و کنترل تلفظ (PSML)</span>
        </div>
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300">
          <Sparkles className="h-3 w-3" />
          استاندارد دو مرحله‌ای
        </span>
      </div>

      <div className="mb-3 grid gap-2 md:grid-cols-3">
        <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
          <div className="font-bold text-amber-300">۱. کنترل تلفظ کلمه</div>
          <code dir="ltr" className="mt-1 block text-[11px] text-slate-200">
            [ردیس|rediss] یا [مویرگی|muyragi]
          </code>
          <p className="mt-1 text-[11px] text-slate-400">
            تلفظ دقیق کلمه با حروف آوایی لاتین یا کسره اضافه اجباری
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
          <div className="font-bold text-cyan-300">۲. کنترل گوینده و احساس بلوک</div>
          <code dir="ltr" className="mt-1 block text-[11px] text-slate-200">
            @block voice=female_studio emotion=broadcast
          </code>
          <p className="mt-1 text-[11px] text-slate-400">
            تغییر گوینده، لحن، سرعت و مکث بین پاراگراف‌ها یا دیالوگ‌ها
          </p>
        </div>
        <div className="rounded-xl border border-white/10 bg-black/25 p-2.5">
          <div className="font-bold text-emerald-300">۳. درج مکث دقیق</div>
          <code dir="ltr" className="mt-1 block text-[11px] text-slate-200">
            [pause:400ms]
          </code>
          <p className="mt-1 text-[11px] text-slate-400">
            ایجاد سکوت کنترل‌شده برای دراماتیک کردن جمله
          </p>
        </div>
      </div>

      <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-6">
        {PHONEME_MAP.map((item) => (
          <div
            key={item.sym}
            className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-2.5 py-1.5"
          >
            <div className="truncate text-[11px] text-slate-300">{item.fa}</div>
            <div dir="ltr" className="ms-1.5 flex items-center gap-1 font-mono">
              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 text-[11px] font-bold text-emerald-300">
                {item.sym}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
};
