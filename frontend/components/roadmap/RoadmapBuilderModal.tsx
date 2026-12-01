'use client';

import { useEffect, useState } from 'react';
import { FiCheck, FiClock, FiCompass, FiSliders, FiTarget, FiX, FiZap } from 'react-icons/fi';
import type { CreateStudyPlanPayload, StudyPlanGoalProfile } from '@/lib/api/insights';

const SUBJECT_CHOICES = [
  { code: 'MATH', label: 'Toán học', desc: 'Đại số, Giải tích, Xác suất' },
  { code: 'PHYSICS', label: 'Vật lý', desc: 'Cơ, Điện từ, Quang học' },
  { code: 'CHEMISTRY', label: 'Hóa học', desc: 'Vô cơ, Hữu cơ, Cân bằng' },
  { code: 'CHINESE_SOC', label: 'Tiếng Trung XH', desc: 'Xã hội, Kinh tế, Đọc hiểu' },
  { code: 'CHINESE_SCI', label: 'Tiếng Trung TN', desc: 'Thuật ngữ KHTN & Đề thi' },
];

const TRACK_PRESETS: Array<{
  id: 'natural' | 'social' | 'all';
  label: string;
  desc: string;
  subjects: string[];
}> = [
  {
    id: 'natural',
    label: 'Khối Tự nhiên',
    desc: 'Toán · Lý · Hóa · Tiếng Trung TN',
    subjects: ['MATH', 'PHYSICS', 'CHEMISTRY', 'CHINESE_SCI'],
  },
  {
    id: 'social',
    label: 'Khối Xã hội',
    desc: 'Toán · Tiếng Trung Xã hội',
    subjects: ['MATH', 'CHINESE_SOC'],
  },
  {
    id: 'all',
    label: 'Toàn diện 5 môn',
    desc: 'Phủ đầy đủ toàn bộ khung CSCA',
    subjects: ['MATH', 'PHYSICS', 'CHEMISTRY', 'CHINESE_SOC', 'CHINESE_SCI'],
  },
];

const SCORE_PRESETS = [
  { value: 75, label: '75+ điểm', note: 'Đạt chuẩn an toàn' },
  { value: 85, label: '85+ điểm', note: 'Cạnh tranh học bổng' },
  { value: 90, label: '90+ điểm', note: 'Top học bổng CSC' },
  { value: 95, label: '95+ điểm', note: 'Xuất sắc toàn diện' },
];

const WEEK_PRESETS = [
  { value: 2, label: '2 tuần', note: 'Nước rút' },
  { value: 4, label: '4 tuần', note: 'Tăng tốc' },
  { value: 8, label: '8 tuần', note: 'Toàn diện' },
  { value: 12, label: '12 tuần', note: 'Từ nền tảng' },
];

const MINUTE_PRESETS = [45, 60, 90, 120];

const LEVEL_PRESETS: Array<{ id: 'beginner' | 'intermediate' | 'advanced'; label: string; desc: string }> = [
  { id: 'beginner', label: 'Mới bắt đầu', desc: 'Cần dựng nền tảng & công thức chuẩn' },
  { id: 'intermediate', label: 'Đã có nền tảng', desc: 'Cần vá lỗ hổng & tăng độ chính xác' },
  { id: 'advanced', label: 'Luyện đề nước rút', desc: 'Tối ưu tốc độ & câu vận dụng cao' },
];

interface RoadmapBuilderModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (payload: CreateStudyPlanPayload) => Promise<void>;
  generating: boolean;
  scopedSubjectCode?: string;
  scopedSubjectLabel?: string;
  initialProfile?: StudyPlanGoalProfile | null;
}

export default function RoadmapBuilderModal({
  open,
  onClose,
  onSubmit,
  generating,
  scopedSubjectCode,
  scopedSubjectLabel,
  initialProfile,
}: RoadmapBuilderModalProps) {
  const [targetTrack, setTargetTrack] = useState<'all' | 'natural' | 'social' | 'custom'>('natural');
  const [subjects, setSubjects] = useState<string[]>(['MATH', 'PHYSICS', 'CHEMISTRY', 'CHINESE_SCI']);
  const [targetScore, setTargetScore] = useState<number>(85);
  const [weeks, setWeeks] = useState<number>(4);
  const [dailyMinutes, setDailyMinutes] = useState<number>(90);
  const [currentLevel, setCurrentLevel] = useState<'beginner' | 'intermediate' | 'advanced'>('intermediate');
  const [focusNote, setFocusNote] = useState<string>('');

  useEffect(() => {
    if (!open) return;
    if (initialProfile) {
      const track = initialProfile.targetTrack === 'single' ? 'custom' : initialProfile.targetTrack;
      setTargetTrack(track || 'natural');
      setSubjects(
        scopedSubjectCode
          ? [scopedSubjectCode]
          : initialProfile.subjects?.length
            ? initialProfile.subjects
            : ['MATH', 'PHYSICS', 'CHEMISTRY', 'CHINESE_SCI'],
      );
      setTargetScore(initialProfile.targetScore || 85);
      setWeeks(initialProfile.weeks || 4);
      setDailyMinutes(initialProfile.dailyMinutes || 90);
      setCurrentLevel(initialProfile.currentLevel || 'intermediate');
      setFocusNote(initialProfile.focusNote || '');
    } else if (scopedSubjectCode) {
      setSubjects([scopedSubjectCode]);
    }
  }, [open, initialProfile, scopedSubjectCode]);

  if (!open) return null;

  const handleTrackPick = (preset: (typeof TRACK_PRESETS)[number]) => {
    setTargetTrack(preset.id);
    setSubjects(preset.subjects);
  };

  const toggleSubject = (code: string) => {
    if (scopedSubjectCode) return;
    setTargetTrack('custom');
    setSubjects((prev) => {
      if (prev.includes(code)) {
        return prev.length > 1 ? prev.filter((item) => item !== code) : prev;
      }
      return [...prev, code];
    });
  };

  const handleConfirm = async (e: React.FormEvent) => {
    e.preventDefault();
    await onSubmit({
      subject: scopedSubjectCode || undefined,
      targetTrack: scopedSubjectCode ? 'custom' : targetTrack,
      subjects: scopedSubjectCode ? [scopedSubjectCode] : subjects,
      targetScore,
      weeks,
      dailyMinutes,
      currentLevel,
      focusNote: focusNote.trim() || undefined,
    });
  };

  return (
    <div
      className="fixed inset-0 z-[120] flex items-center justify-center bg-slate-950/60 p-3 backdrop-blur-sm sm:p-5"
      onClick={() => !generating && onClose()}
    >
      <div
        className="relative max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-3xl border border-slate-200 bg-white shadow-2xl dark:border-slate-800 dark:bg-slate-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-100 bg-white/95 px-6 py-4 backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/95">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-md shadow-blue-600/25">
              <FiSliders size={18} />
            </div>
            <div>
              <h2 className="text-lg font-black tracking-tight text-slate-900 dark:text-white">
                Thiết kế lộ trình AI cá nhân hóa
              </h2>
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Moly AI kết hợp mục tiêu của bạn với lịch sử làm đề thật để lập kế hoạch tối ưu
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={generating}
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-xl p-2 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40 dark:hover:bg-slate-800 dark:hover:text-slate-200"
          >
            <FiX size={20} />
          </button>
        </div>

        <form onSubmit={handleConfirm} className="space-y-6 p-6">
          {/* Subject / Track Selection */}
          {scopedSubjectCode ? (
            <div className="rounded-2xl border border-blue-200 bg-blue-50/70 px-4 py-3 text-sm font-bold text-blue-800 dark:border-blue-900/50 dark:bg-blue-950/30 dark:text-blue-300">
              Đang thiết kế lộ trình chuyên sâu cho môn: <span className="font-black">{scopedSubjectLabel || scopedSubjectCode}</span>
            </div>
          ) : (
            <div className="space-y-3">
              <label className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                <FiCompass className="text-blue-600" /> Chọn khối thi & môn mục tiêu
              </label>
              <div className="grid gap-2.5 sm:grid-cols-3">
                {TRACK_PRESETS.map((preset) => {
                  const active = targetTrack === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => handleTrackPick(preset)}
                      className={`rounded-2xl border p-3.5 text-left transition ${
                        active
                          ? 'border-blue-600 bg-blue-50/80 ring-2 ring-blue-600/20 dark:border-blue-500 dark:bg-blue-950/40'
                          : 'border-slate-200 bg-white hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950 dark:hover:border-slate-700'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-black text-slate-900 dark:text-white">{preset.label}</span>
                        {active && <FiCheck className="text-blue-600 dark:text-blue-400" size={16} />}
                      </div>
                      <p className="mt-1 text-xs font-medium text-slate-500 dark:text-slate-400">{preset.desc}</p>
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap gap-2 pt-1">
                {SUBJECT_CHOICES.map((sub) => {
                  const selected = subjects.includes(sub.code);
                  return (
                    <button
                      key={sub.code}
                      type="button"
                      onClick={() => toggleSubject(sub.code)}
                      className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition ${
                        selected
                          ? 'border-blue-600 bg-blue-600 text-white shadow-sm'
                          : 'border-slate-200 bg-slate-50 text-slate-600 hover:border-slate-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {selected && <FiCheck size={12} />}
                      {sub.label}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Target Score */}
          <div className="space-y-2.5">
            <label className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
              <FiTarget className="text-blue-600" /> Mục tiêu điểm số CSCA
            </label>
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
              {SCORE_PRESETS.map((preset) => {
                const active = targetScore === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => setTargetScore(preset.value)}
                    className={`rounded-2xl border p-3 text-left transition ${
                      active
                        ? 'border-blue-600 bg-blue-50/80 ring-2 ring-blue-600/20 dark:border-blue-500 dark:bg-blue-950/40'
                        : 'border-slate-200 bg-white hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950'
                    }`}
                  >
                    <div className="text-sm font-black text-slate-900 dark:text-white">{preset.label}</div>
                    <div className="mt-0.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">{preset.note}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Timeline & Daily Time */}
          <div className="grid gap-5 sm:grid-cols-2">
            <div className="space-y-2.5">
              <label className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                <FiClock className="text-blue-600" /> Thời gian ôn tập
              </label>
              <div className="grid grid-cols-2 gap-2">
                {WEEK_PRESETS.map((preset) => {
                  const active = weeks === preset.value;
                  return (
                    <button
                      key={preset.value}
                      type="button"
                      onClick={() => setWeeks(preset.value)}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? 'border-blue-600 bg-blue-50/80 dark:border-blue-500 dark:bg-blue-950/40'
                          : 'border-slate-200 bg-white hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950'
                      }`}
                    >
                      <div className="text-xs font-black text-slate-900 dark:text-white">{preset.label}</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{preset.note}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="space-y-2.5">
              <label className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                <FiZap className="text-blue-600" /> Thời lượng mỗi ngày
              </label>
              <div className="grid grid-cols-2 gap-2">
                {MINUTE_PRESETS.map((mins) => {
                  const active = dailyMinutes === mins;
                  return (
                    <button
                      key={mins}
                      type="button"
                      onClick={() => setDailyMinutes(mins)}
                      className={`rounded-xl border px-3 py-2.5 text-left transition ${
                        active
                          ? 'border-blue-600 bg-blue-50/80 dark:border-blue-500 dark:bg-blue-950/40'
                          : 'border-slate-200 bg-white hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950'
                      }`}
                    >
                      <div className="text-xs font-black text-slate-900 dark:text-white">{mins} phút/ngày</div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        ~{Math.round((mins * 7) / 60)} giờ/tuần
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* Current Level */}
          <div className="space-y-2.5">
            <label className="text-sm font-black text-slate-900 dark:text-white">Mức độ hiện tại của bạn</label>
            <div className="grid gap-2.5 sm:grid-cols-3">
              {LEVEL_PRESETS.map((lvl) => {
                const active = currentLevel === lvl.id;
                return (
                  <button
                    key={lvl.id}
                    type="button"
                    onClick={() => setCurrentLevel(lvl.id)}
                    className={`rounded-2xl border p-3 text-left transition ${
                      active
                        ? 'border-blue-600 bg-blue-50/80 ring-2 ring-blue-600/20 dark:border-blue-500 dark:bg-blue-950/40'
                        : 'border-slate-200 bg-white hover:border-blue-300 dark:border-slate-800 dark:bg-slate-950'
                    }`}
                  >
                    <div className="text-xs font-black text-slate-900 dark:text-white">{lvl.label}</div>
                    <div className="mt-1 text-[11px] leading-snug text-slate-500 dark:text-slate-400">{lvl.desc}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Optional Focus Note */}
          <div className="space-y-2">
            <label htmlFor="roadmap-focus-note" className="text-sm font-black text-slate-900 dark:text-white">
              Ghi chú riêng cho Moly AI <span className="font-medium text-slate-400">(Tùy chọn)</span>
            </label>
            <textarea
              id="roadmap-focus-note"
              rows={2}
              maxLength={240}
              value={focusNote}
              onChange={(e) => setFocusNote(e.target.value)}
              placeholder="Ví dụ: Em đang yếu phần tích phân và đọc hiểu tiếng Trung chuyên ngành, muốn tập trung chữa lỗi sai..."
              className="w-full resize-none rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-900 caret-blue-600 outline-none transition placeholder:text-slate-400 focus:border-blue-600 focus:bg-white focus:ring-4 focus:ring-blue-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white dark:caret-blue-400 dark:placeholder:text-slate-500"
            />
          </div>

          <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-4 sm:flex-row sm:items-center sm:justify-end dark:border-slate-800">
            <button
              type="button"
              disabled={generating}
              onClick={onClose}
              className="rounded-2xl border border-slate-200 px-5 py-3 text-sm font-bold text-slate-600 transition hover:bg-slate-50 disabled:opacity-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              Hủy
            </button>
            <button
              type="submit"
              disabled={generating}
              className="inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 px-6 py-3 text-sm font-black text-white shadow-lg shadow-blue-600/25 transition hover:from-blue-700 hover:to-indigo-700 disabled:cursor-not-allowed disabled:opacity-70"
            >
              {generating ? (
                <>
                  <span className="h-4 w-4 animate-spin rounded-full border-2 border-white/30 border-t-white" />
                  Moly AI đang thiết kế lộ trình…
                </>
              ) : (
                <>
                  <FiZap size={16} />
                  Tạo lộ trình AI cá nhân hóa
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
