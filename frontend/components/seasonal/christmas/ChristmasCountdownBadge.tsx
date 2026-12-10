'use client';

import { useEffect, useState } from 'react';

function getChristmasStatusLabel(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
  }).formatToParts(now);

  const values = Object.fromEntries(parts.map(({ type, value }) => [type, Number(value)]));
  const currentUtcDay = Date.UTC(values.year, values.month - 1, values.day);
  const christmasUtcDay = Date.UTC(values.year, 11, 25); // Dec 25
  const diffDays = Math.round((christmasUtcDay - currentUtcDay) / (24 * 60 * 60 * 1000));

  if (diffDays > 1) {
    return `Giáng Sinh • Còn ${diffDays} ngày tới Noel`;
  }
  if (diffDays === 1) {
    return 'Đêm Giáng Sinh an lành ✨';
  }
  if (diffDays === 0) {
    return 'Merry Christmas 2026 ✨';
  }
  return 'Mùa lễ hội ấm áp cùng Moly ✨';
}

export default function ChristmasCountdownBadge() {
  const [label, setLabel] = useState(() => getChristmasStatusLabel());

  useEffect(() => {
    setLabel(getChristmasStatusLabel());
  }, []);

  return (
    <div className="inline-flex items-center gap-2 rounded-full border border-amber-300/50 bg-[linear-gradient(110deg,rgba(136,12,26,0.72),rgba(180,32,38,0.62))] px-4 py-2 text-xs font-bold text-amber-50 shadow-[0_8px_22px_rgba(100,8,18,0.36)] backdrop-blur-md sm:text-sm">
      <span aria-hidden="true" className="text-sm leading-none sm:text-base">🎄</span>
      <span className="tracking-tight">{label}</span>
    </div>
  );
}
