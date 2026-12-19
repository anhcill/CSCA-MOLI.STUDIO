'use client';

import { useState } from 'react';
import learningApi from '@/lib/api/learning';
import type { ExternalUnitDetailDto } from '@/lib/types/courses';

type Props = {
  profileId: string;
  unitId: string;
  survey?: ExternalUnitDetailDto['survey'];
  refresh: () => Promise<void>;
};

export function ExternalActivity({ profileId, unitId, survey, refresh }: Props) {
  const [rating, setRating] = useState(0);
  const [feedback, setFeedback] = useState('');
  const [state, setState] = useState<'idle' | 'saving' | 'done' | 'error'>('idle');
  const done = Boolean(survey?.rating) || state === 'done';

  async function submit() {
    setState('saving');
    try {
      await learningApi.completeExternalActivity(profileId, unitId, survey
        ? { kind: 'survey', surveyId: String(survey.id), prompt: survey.prompt, rating, feedback }
        : { kind: 'read' });
      setState('done');
      await refresh();
    } catch {
      setState('error');
    }
  }

  return (
    <section className="space-y-3 rounded-2xl border border-slate-300 bg-white p-5 text-sm text-slate-800 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100">
      {survey && <h2 className="font-bold">{survey.prompt}</h2>}
      {done ? (
        <p role="status">{survey ? `Đã gửi đánh giá ${survey.rating || rating}/5` : 'Đã xác nhận đọc bài.'}</p>
      ) : (
        <>
          {survey && (
            <>
              <div className="flex gap-2" role="group" aria-label="Đánh giá từ 1 đến 5">
                {[1, 2, 3, 4, 5].map(value => (
                  <button key={value} type="button" aria-pressed={rating === value} onClick={() => setRating(value)}
                    className="h-10 w-10 rounded-xl border aria-pressed:bg-teal-700 aria-pressed:text-white">
                    {value}
                  </button>
                ))}
              </div>
              <textarea aria-label="Góp ý" maxLength={2000} placeholder="Góp ý thêm (không bắt buộc)"
                value={feedback} onChange={e => setFeedback(e.target.value)}
                className="block w-full rounded-xl border bg-transparent p-3" />
            </>
          )}
          {state === 'error' && <p role="alert">Chưa lưu được. Vui lòng tải lại bài và thử lại.</p>}
          <button type="button" disabled={state === 'saving' || Boolean(survey && !rating)}
            onClick={submit} className="rounded-xl bg-teal-700 px-4 py-2 font-bold text-white disabled:opacity-60">
            {state === 'saving' ? 'Đang lưu…' : survey ? 'Gửi khảo sát' : 'Xác nhận đã đọc bài'}
          </button>
        </>
      )}
    </section>
  );
}