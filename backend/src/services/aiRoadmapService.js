const { callMoliMessages, parseAIMaybeJSON } = require("./moliPetAIService");

const SUBJECT_CATALOG = {
  MATH: {
    code: "MATH",
    name: "Toán học CSCA",
    shortName: "Toán học",
    slug: "toan",
    examHref: "/toan/de-mo-phong",
    topics: ["Hàm số & Đạo hàm", "Tích phân & Nguyên hàm", "Hình học không gian & Tọa độ", "Xác suất & Tổ hợp", "Dãy số & Bất đẳng thức"],
  },
  PHYSICS: {
    code: "PHYSICS",
    name: "Vật lý CSCA",
    shortName: "Vật lý",
    slug: "vat-ly",
    examHref: "/vat-ly",
    topics: ["Cơ học & Động lực học", "Điện trường & Mạch điện", "Từ trường & Cảm ứng điện từ", "Dao động & Sóng cơ", "Quang học & Vật lý hiện đại"],
  },
  CHEMISTRY: {
    code: "CHEMISTRY",
    name: "Hóa học CSCA",
    shortName: "Hóa học",
    slug: "hoa-hoc",
    examHref: "/hoa",
    topics: ["Cấu tạo nguyên tử & Liên kết", "Tốc độ phản ứng & Cân bằng hóa học", "Dung dịch & Điện ly", "Hóa học vô cơ trọng tâm", "Hóa học hữu cơ & Este - Polime"],
  },
  CHINESE_SOC: {
    code: "CHINESE_SOC",
    name: "Tiếng Trung Xã hội",
    shortName: "Tiếng Trung XH",
    slug: "tieng-trung-xh",
    examHref: "/tiengtrung-xahoi",
    topics: ["Từ vựng học thuật xã hội", "Ngữ pháp & Cấu trúc câu chuẩn", "Đọc hiểu văn bản xã hội - kinh tế", "Điền từ theo ngữ cảnh", "Suy luận ý chính & thái độ tác giả"],
  },
  CHINESE_SCI: {
    code: "CHINESE_SCI",
    name: "Tiếng Trung Tự nhiên",
    shortName: "Tiếng Trung TN",
    slug: "tieng-trung-tn",
    examHref: "/tiengtrung-tunhien",
    topics: ["Thuật ngữ khoa học tự nhiên Hán ngữ", "Đọc hiểu đề Toán - Lý - Hóa bằng tiếng Trung", "Cấu trúc mô tả định lý & thí nghiệm", "Phân tích biểu đồ & dữ liệu tiếng Trung", "Chiến thuật đọc lướt thuật ngữ chuyên ngành"],
  },
};

const TRACK_SUBJECTS = {
  all: ["MATH", "CHINESE_SOC", "CHINESE_SCI", "PHYSICS", "CHEMISTRY"],
  natural: ["MATH", "PHYSICS", "CHEMISTRY", "CHINESE_SCI"],
  social: ["MATH", "CHINESE_SOC"],
};

const ALLOWED_ACTION_PREFIXES = [
  "/exam/",
  "/exam-room",
  "/luyen-chu-de",
  "/tailieu",
  "/tu-vung",
  "/ly-thuyet",
  "/cong-thuc",
  "/toan",
  "/vat-ly",
  "/hoa",
  "/tiengtrung-xahoi",
  "/tiengtrung-tunhien",
  "/khoa-hoc",
];

function clampInt(value, min, max, fallback) {
  const num = Number.parseInt(value, 10);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function normalizeSubjectCode(code) {
  const raw = String(code || "").trim().toUpperCase();
  if (!raw) return null;
  if (raw === "TOAN" || raw === "MATH") return "MATH";
  if (raw === "VAT-LY" || raw === "VATLY" || raw === "PHYSICS") return "PHYSICS";
  if (raw === "HOA" || raw === "HOA-HOC" || raw === "HOAHOC" || raw === "CHEMISTRY") return "CHEMISTRY";
  if (raw === "TIENG-TRUNG-XH" || raw === "TIENGTRUNG-XAHOI" || raw === "CHINESE_SOC" || raw === "CHINESE") return "CHINESE_SOC";
  if (raw === "TIENG-TRUNG-TN" || raw === "TIENGTRUNG-TUNHIEN" || raw === "CHINESE_SCI") return "CHINESE_SCI";
  return SUBJECT_CATALOG[raw] ? raw : null;
}

function normalizeGoalProfile(options = {}, scopedSubjectCode = null, overview = null) {
  const normalizedScoped = normalizeSubjectCode(scopedSubjectCode);
  const rawTrack = String(options.targetTrack || "").trim().toLowerCase();
  const targetTrack = normalizedScoped
    ? "single"
    : ["all", "natural", "social", "custom"].includes(rawTrack)
      ? rawTrack
      : "natural";

  let subjects = [];
  if (normalizedScoped) {
    subjects = [normalizedScoped];
  } else if (Array.isArray(options.subjects) && options.subjects.length > 0) {
    subjects = [...new Set(options.subjects.map(normalizeSubjectCode).filter(Boolean))];
  }

  if (subjects.length === 0) {
    subjects = TRACK_SUBJECTS[targetTrack] || TRACK_SUBJECTS.natural;
  }

  const avgScore = Number(overview?.avgScore || 0);
  const inferredLevel = avgScore >= 78 ? "advanced" : avgScore >= 52 ? "intermediate" : "beginner";
  const rawLevel = String(options.currentLevel || "").trim().toLowerCase();
  const currentLevel = ["beginner", "intermediate", "advanced"].includes(rawLevel)
    ? rawLevel
    : inferredLevel;

  const targetScore = clampInt(options.targetScore, 55, 100, 85);
  const weeks = clampInt(options.weeks, 1, 24, 4);
  const dailyMinutes = clampInt(options.dailyMinutes, 30, 240, 90);
  const focusNote = String(options.focusNote || "").trim().slice(0, 240);

  return {
    targetTrack,
    subjects,
    targetScore,
    weeks,
    dailyMinutes,
    currentLevel,
    focusNote,
  };
}

function sanitizeHref(href, fallbackHref = "/exam-room", validExamIds = new Set()) {
  const value = String(href || "").trim();
  if (!value.startsWith("/")) return fallbackHref;
  if (value.startsWith("/exam/")) {
    const id = Number.parseInt(value.slice(6), 10);
    if (Number.isFinite(id) && validExamIds.has(id)) {
      return `/exam/${id}`;
    }
    return fallbackHref;
  }
  if (ALLOWED_ACTION_PREFIXES.some((prefix) => value === prefix || value.startsWith(`${prefix}/`) || value.startsWith(`${prefix}?`))) {
    return value;
  }
  return fallbackHref;
}

function getActionForCategory(category, subjectCode, targetExam) {
  const meta = SUBJECT_CATALOG[subjectCode] || SUBJECT_CATALOG.MATH;
  const scoped = (base) => (subjectCode ? `${base}?subject=${meta.slug}` : base);

  if (category === "exam") {
    if (targetExam?.id) return { href: `/exam/${targetExam.id}`, label: "Làm đề ngay" };
    return { href: meta.examHref || "/exam-room", label: "Vào phòng luyện đề" };
  }
  if (category === "vocab") {
    return { href: scoped("/tu-vung"), label: "Học từ vựng" };
  }
  if (category === "theory") {
    return { href: scoped("/ly-thuyet"), label: "Xem lý thuyết" };
  }
  if (category === "practice") {
    return { href: scoped("/luyen-chu-de"), label: "Luyện chuyên đề" };
  }
  return { href: scoped("/tailieu"), label: "Mở tài liệu" };
}

function buildDateList(daysCount = 7) {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const dates = [];
  for (let i = 0; i < daysCount; i += 1) {
    const d = new Date(today);
    d.setDate(d.getDate() + i);
    dates.push(d.toISOString().split("T")[0]);
  }
  return dates;
}

function buildFallbackRoadmap(context) {
  const { goalProfile, overview, weakTopics, strengthTopics, availableExams } = context;
  const dates = buildDateList(7);
  const subjects = goalProfile.subjects;
  const subjectNames = subjects.map((c) => SUBJECT_CATALOG[c]?.shortName || c);
  const trackLabel =
    goalProfile.targetTrack === "single"
      ? SUBJECT_CATALOG[subjects[0]]?.name || subjects[0]
      : goalProfile.targetTrack === "natural"
        ? "Khối Tự nhiên CSCA"
        : goalProfile.targetTrack === "social"
          ? "Khối Xã hội CSCA"
          : subjectNames.join(" · ");

  const completedExams = Number(overview?.completedExams || 0);
  const avgScore = Math.round(Number(overview?.avgScore || 0));
  const baseReadiness = completedExams > 0
    ? Math.max(25, Math.min(95, Math.round((avgScore / Math.max(goalProfile.targetScore, 1)) * 100)))
    : goalProfile.currentLevel === "advanced"
      ? 72
      : goalProfile.currentLevel === "intermediate"
        ? 54
        : 34;

  const estimatedDelta = Math.max(6, Math.min(30, goalProfile.targetScore - (avgScore || 55)));
  const topWeak = weakTopics.slice(0, 4);
  const topStrong = strengthTopics.slice(0, 3);

  const weeklyMinutesTotal = goalProfile.dailyMinutes * 7;
  const weightSum = subjects.reduce((acc, code) => {
    const hasWeak = topWeak.some((w) => normalizeSubjectCode(w.subjectCode) === code);
    return acc + (hasWeak ? 1.35 : 1);
  }, 0);

  let remainingPct = 100;
  const weeklyAllocation = subjects.map((code, index) => {
    const meta = SUBJECT_CATALOG[code] || SUBJECT_CATALOG.MATH;
    const subjectWeak = topWeak.filter((w) => normalizeSubjectCode(w.subjectCode) === code);
    const weight = subjectWeak.length ? 1.35 : 1;
    const percent = index === subjects.length - 1
      ? Math.max(10, remainingPct)
      : Math.max(10, Math.round((weight / weightSum) * 100));
    remainingPct -= percent;
    return {
      subjectCode: code,
      subjectName: meta.name,
      percent,
      minutesPerWeek: Math.round((weeklyMinutesTotal * percent) / 100),
      focus: subjectWeak.length
        ? `Ưu tiên vá lỗ hổng: ${subjectWeak.map((w) => w.topicName).join(", ")}`
        : meta.topics.slice(0, 2).join(" & "),
    };
  });

  const weeks = goalProfile.weeks;
  const phase1End = Math.max(1, Math.ceil(weeks * 0.35));
  const phase2End = Math.max(phase1End + 1, Math.ceil(weeks * 0.72));
  const phases = [
    {
      phase: 1,
      weekRange: phase1End === 1 ? "Tuần 1" : `Tuần 1 – Tuần ${phase1End}`,
      title: "Chẩn đoán & vá lỗ hổng cốt lõi",
      objective: `Củng cố chắc nền tảng và xử lý các chuyên đề dễ mất điểm nhất trong ${trackLabel}.`,
      kpis: [
        "Hoàn thành sổ tay công thức & từ vựng học thuật trọng tâm",
        "Đạt độ chính xác >= 75% khi luyện các chuyên đề yếu",
        `Duy trì đều tối thiểu ${goalProfile.dailyMinutes} phút/ngày`,
      ],
      keyTopics: topWeak.length
        ? topWeak.map((w) => w.topicName)
        : subjects.slice(0, 3).map((c) => SUBJECT_CATALOG[c].topics[0]),
      recommendedAction: {
        label: "Luyện chuyên đề trọng tâm",
        href: subjects.length === 1 ? `/luyen-chu-de?subject=${SUBJECT_CATALOG[subjects[0]].slug}` : "/luyen-chu-de",
      },
    },
    {
      phase: 2,
      weekRange:
        weeks <= 2
          ? "Tuần 2"
          : phase2End <= phase1End
            ? `Tuần ${phase1End + 1}`
            : `Tuần ${phase1End + 1} – Tuần ${Math.min(phase2End, weeks)}`,
      title: "Tăng tốc luyện dạng & nâng tốc độ xử lý",
      objective: "Nâng độ chính xác ở nhóm câu vận dụng và tối ưu tốc độ phân bổ thời gian làm bài.",
      kpis: [
        "Giải ít nhất 2–3 đề mô phỏng mỗi tuần đúng thời gian quy định",
        "Chữa 100% câu sai và ghi lại nguyên nhân mất điểm",
        `Đưa điểm trung bình tiệm cận mốc ${Math.max(65, goalProfile.targetScore - 8)}/100`,
      ],
      keyTopics: subjects.slice(0, 3).map((c) => SUBJECT_CATALOG[c].topics[1] || SUBJECT_CATALOG[c].topics[0]),
      recommendedAction: {
        label: "Vào phòng luyện đề",
        href: subjects.length === 1 ? SUBJECT_CATALOG[subjects[0]].examHref : "/exam-room",
      },
    },
    {
      phase: 3,
      weekRange: weeks <= 2 ? "3 ngày cuối" : `Tuần ${Math.min(phase2End + 1, weeks)} – Tuần ${weeks}`,
      title: "Thi thử áp lực thật & chốt điểm mục tiêu",
      objective: `Ổn định tâm lý phòng thi, giữ phong độ đều trên mốc ${goalProfile.targetScore}+ điểm.`,
      kpis: [
        `Đạt ổn định >= ${goalProfile.targetScore} điểm trong 2 đề thi thử liên tiếp`,
        "Không bỏ sót câu dễ, giảm tối đa lỗi đọc nhầm đề",
        "Tổng ôn 1 lượt sổ tay lỗi sai trước ngày thi 48 giờ",
      ],
      keyTopics: ["Full đề bấm giờ chuẩn CSCA", "Ôn bẫy đề & lỗi sai cá nhân", "Chiến thuật khoanh nhanh câu khó"],
      recommendedAction: {
        label: "Thi thử chuẩn áp lực",
        href: "/exam-room",
      },
    },
  ];

  const dayPatterns = [
    { type: "theory", label: "Hệ thống kiến thức & công thức nền" },
    { type: "practice", label: "Luyện chuyên đề xử lý lỗ hổng" },
    { type: "exam", label: "Thi thử mô phỏng bấm giờ" },
    { type: "theory", label: "Nâng cấp từ vựng & dạng bài trọng tâm" },
    { type: "practice", label: "Luyện tập cường độ cao & tăng tốc" },
    { type: "review", label: "Tổng ôn sổ tay lỗi sai tuần" },
    { type: "exam", label: "Đánh giá bứt phá cuối tuần" },
  ];

  const days = dates.map((dateStr, idx) => {
    const pattern = dayPatterns[idx];
    const subjCode = subjects[idx % subjects.length];
    const meta = SUBJECT_CATALOG[subjCode] || SUBJECT_CATALOG.MATH;
    const weakForDay = topWeak[idx % Math.max(topWeak.length, 1)];
    const focusTopic =
      weakForDay && (subjects.includes(normalizeSubjectCode(weakForDay.subjectCode)) || subjects.length > 1)
        ? weakForDay.topicName
        : meta.topics[idx % meta.topics.length];

    const examForDay =
      pattern.type === "exam"
        ? availableExams.find((e) => normalizeSubjectCode(e.subject_code) === subjCode) ||
          availableExams[idx === 2 ? 0 : 1] ||
          availableExams[0] ||
          null
        : null;

    const m1 = Math.max(15, Math.round(goalProfile.dailyMinutes * 0.35));
    const m2 = Math.max(15, Math.round(goalProfile.dailyMinutes * 0.4));
    const m3 = Math.max(10, goalProfile.dailyMinutes - m1 - m2);

    const a1 = getActionForCategory(pattern.type === "exam" ? "exam" : pattern.type === "review" ? "review" : "theory", subjCode, examForDay);
    const a2 = getActionForCategory(pattern.type === "exam" ? "review" : "practice", subjCode, examForDay);
    const a3 = getActionForCategory(subjCode.startsWith("CHINESE") ? "vocab" : "review", subjCode, examForDay);

    const taskItems =
      pattern.type === "exam"
        ? [
            {
              id: `d${idx + 1}-t1`,
              title: examForDay ? `Làm trọn vẹn đề "${examForDay.title}" đúng giờ` : `Làm 1 đề mô phỏng ${meta.shortName} chuẩn áp lực thời gian`,
              detail: "Bấm giờ nghiêm túc, không tra tài liệu giữa chừng để đo năng lực thực tế.",
              minutes: m1 + m2 - 15,
              category: "exam",
              actionHref: a1.href,
              actionLabel: a1.label,
            },
            {
              id: `d${idx + 1}-t2`,
              title: "Chấm chữa chi tiết toàn bộ câu sai & câu đoán may rủi",
              detail: "Phân loại rõ: sai do thiếu kiến thức, sai công thức hay đọc vội đề.",
              minutes: 20,
              category: "review",
              actionHref: "/luyen-chu-de",
              actionLabel: "Luyện lại câu sai",
            },
            {
              id: `d${idx + 1}-t3`,
              title: `Ghi 3 điểm cần rút kinh nghiệm cho ${meta.shortName}`,
              detail: "Tổng hợp vào sổ tay lỗi sai để xem lại trước kỳ thi.",
              minutes: Math.max(10, m3),
              category: "review",
              actionHref: a3.href,
              actionLabel: a3.label,
            },
          ]
        : [
            {
              id: `d${idx + 1}-t1`,
              title: `${pattern.type === "review" ? "Tổng rà soát lỗi sai" : "Ôn chắc trọng tâm"}: ${focusTopic}`,
              detail: `Tóm tắt ngắn gọn công thức/mẫu câu cốt lõi và 3 dạng bẫy hay xuất hiện nhất.`,
              minutes: m1,
              category: pattern.type === "review" ? "review" : "theory",
              actionHref: a1.href,
              actionLabel: a1.label,
            },
            {
              id: `d${idx + 1}-t2`,
              title: `Thực hành 15–20 câu chuyên đề ${focusTopic}`,
              detail: "Tự giới hạn thời gian mỗi câu và đối chiếu lời giải từng bước sau khi nộp.",
              minutes: m2,
              category: "practice",
              actionHref: a2.href,
              actionLabel: a2.label,
            },
            {
              id: `d${idx + 1}-t3`,
              title: subjCode.startsWith("CHINESE")
                ? "Ôn nhanh 15 từ vựng học thuật CSCA & đặt ví dụ"
                : "Ôn lại 5 câu sai gần nhất để khóa chặt kiến thức",
              detail: "Lặp lại ngắt quãng cuối buổi giúp tăng khả năng nhớ dài hạn.",
              minutes: m3,
              category: subjCode.startsWith("CHINESE") ? "vocab" : "review",
              actionHref: a3.href,
              actionLabel: a3.label,
            },
          ];

    return {
      day: idx + 1,
      date: dateStr,
      type: pattern.type,
      subjectCode: subjCode,
      subjectName: meta.shortName,
      title: `${pattern.label}: ${focusTopic}`,
      description:
        pattern.type === "exam"
          ? `Kiểm tra sức bền phòng thi và kiểm chứng tiến bộ của ${meta.shortName}.`
          : `Tập trung xử lý dứt điểm mảng ${focusTopic} để tăng độ chính xác rõ rệt.`,
      estimatedMinutes: goalProfile.dailyMinutes,
      focusTopics: [focusTopic],
      taskItems,
      tasks: taskItems.map((item) => item.title),
      targetExam: examForDay
        ? {
            id: examForDay.id,
            title: examForDay.title,
            code: examForDay.code || "",
            subject_name: examForDay.subject_name || meta.shortName,
          }
        : null,
      proTip:
        pattern.type === "exam"
          ? "Nếu gặp câu vượt quá 90 giây chưa ra hướng giải, đánh dấu cờ và đi tiếp để ăn trọn điểm các câu chắc chắn trước."
          : `Học theo nhịp Pomodoro 25 phút tập trung – 5 phút nghỉ, cuối buổi tự nhẩm lại 3 ý chính của "${focusTopic}" không nhìn vở.`,
    };
  });

  return {
    planTitle: `Lộ trình ${weeks} tuần chinh phục ${goalProfile.targetScore}+ điểm ${trackLabel}`,
    tagline: `Kế hoạch cá nhân hóa ${goalProfile.dailyMinutes} phút/ngày, ưu tiên vá lỗ hổng thực tế rồi tăng tốc luyện đề chuẩn CSCA.`,
    profile: goalProfile,
    diagnostic: {
      currentReadiness: baseReadiness,
      targetScore: goalProfile.targetScore,
      estimatedGain: `+${Math.max(4, estimatedDelta - 4)} đến +${estimatedDelta} điểm`,
      summary:
        completedExams > 0
          ? `Dựa trên ${completedExams} đề đã hoàn thành (điểm trung bình ${avgScore}/100), bạn cần ưu tiên xử lý dứt điểm nhóm chủ đề có tỷ lệ sai cao trước khi nâng tần suất thi thử full đề. Với quỹ thời gian ${goalProfile.dailyMinutes} phút/ngày trong ${weeks} tuần, mục tiêu ${goalProfile.targetScore}+ hoàn toàn khả thi nếu duy trì kỷ luật chữa đề sau mỗi lượt làm.`
          : `Bạn chưa có nhiều dữ liệu bài thi trên hệ thống, nên lộ trình ${weeks} tuần này được thiết kế theo nhịp chuẩn từ củng cố nền tảng → luyện chuyên đề → thi thử bấm giờ. Hãy làm ngay 1 đề đánh giá đầu vào trong 3 ngày đầu để Moly AI tự động tinh chỉnh sâu hơn theo điểm mạnh/yếu thật của bạn.`,
      keyGaps: topWeak.length
        ? topWeak.map((w) => `${w.topicName} (${w.subjectName || ""}) — tỷ lệ sai ${Math.round(w.errorRate || 0)}%`)
        : [
            "Cần thiết lập điểm mốc đầu vào bằng 1 đề thi thử chuẩn thời gian",
            "Hệ thống hóa bộ công thức & thuật ngữ chuyên ngành dễ nhầm lẫn",
            "Rèn thói quen phân bổ thời gian làm bài để tránh hụt giờ cuối đề",
          ],
      strengthsToLeverage: topStrong.length
        ? topStrong.map((s) => `${s.topicName} — độ chính xác ${Math.round(s.accuracy || 0)}%, giữ nhịp ôn nhẹ để ăn điểm chắc`)
        : [
            `Có mục tiêu rõ ràng (${goalProfile.targetScore}+ điểm trong ${weeks} tuần)`,
            `Quỹ thời gian ${goalProfile.dailyMinutes} phút/ngày đủ để vừa học sâu vừa luyện đề`,
          ],
    },
    weeklyAllocation,
    phases,
    days,
    examStrategy: {
      timeSplit: "Dành 60% thời gian ăn trọn câu cơ bản – trung bình, 25% xử lý câu vận dụng, và luôn giữ 15% cuối để soát lại đáp án & câu đánh dấu cờ.",
      avoidMistakes: [
        "Sa lầy quá 2 phút vào một câu khó ngay đầu đề gây mất nhịp tâm lý",
        "Đọc lướt điều kiện ràng buộc (dấu <=, đơn vị vật lý, câu hỏi phủ định trong tiếng Trung)",
        "Làm nhiều đề liên tiếp nhưng bỏ qua bước chữa câu sai và ghi chú nguyên nhân",
      ],
      reviewRule: "Áp dụng quy tắc ôn lặp 1 – 3 – 7: xem lại các câu vừa sai sau 1 ngày, 3 ngày và 7 ngày cho đến khi làm lại đúng 100%.",
    },
    completedTaskIds: [],
    sourceModel: "rule-fallback",
    generatedAt: new Date().toISOString(),
  };
}

function buildAIRoadmapPrompt(context) {
  const { goalProfile, overview, weakTopics, strengthTopics, timeManagement, trend, availableExams } = context;

  const subjectLabels = goalProfile.subjects.map((code) => `${code} (${SUBJECT_CATALOG[code]?.name || code})`).join(", ");
  const levelMap = {
    beginner: "Mới bắt đầu / cần dựng lại nền tảng",
    intermediate: "Đã có nền tảng cơ bản, cần nâng độ chính xác",
    advanced: "Khá vững nền tảng, tập trung luyện đề nước rút & câu vận dụng cao",
  };

  const weakSummary = weakTopics.length
    ? weakTopics
        .slice(0, 6)
        .map((t, i) => `${i + 1}. [${t.subjectCode || "CSCA"}] ${t.topicName}: sai ${Math.round(t.errorRate || 0)}% (${t.incorrectAnswers || 0}/${t.totalQuestions || 0} câu)`)
        .join("\n")
    : "(Chưa có đủ dữ liệu chủ đề yếu — hãy dựa theo khung kiến thức chuẩn CSCA của các môn đã chọn)";

  const strongSummary = strengthTopics.length
    ? strengthTopics
        .slice(0, 4)
        .map((t, i) => `${i + 1}. [${t.subjectCode || "CSCA"}] ${t.topicName}: đúng ${Math.round(t.accuracy || 0)}%`)
        .join("\n")
    : "(Chưa có dữ liệu điểm mạnh)";

  const examList = availableExams.length
    ? availableExams
        .slice(0, 8)
        .map((e) => `- ID=${e.id} | Môn=${e.subject_code || e.subject_name} | Độ khó=${e.difficulty_level || "medium"} | Tiêu đề="${e.title}"`)
        .join("\n")
    : "(Không có sẵn ID đề cụ thể — hãy đặt targetExamId = null)";

  const dates = buildDateList(7);

  return `Bạn là Chuyên gia Cố vấn Lộ trình Ôn thi CSCA & Học bổng Du học Trung Quốc (CSC) của nền tảng Moly CSCA.
Hãy thiết kế một LỘ TRÌNH HỌC TẬP CÁ NHÂN HÓA thật chuẩn xác, thực chiến, chi tiết và truyền cảm hứng cho học viên dưới đây.

=== 1. MỤC TIÊU HỌC VIÊN CHỌN ===
- Môn ôn tập mục tiêu: ${subjectLabels}
- Điểm mục tiêu: ${goalProfile.targetScore}/100
- Tổng thời gian ôn tập: ${goalProfile.weeks} tuần
- Quỹ thời gian mỗi ngày: ${goalProfile.dailyMinutes} phút/ngày
- Trình độ tự đánh giá: ${levelMap[goalProfile.currentLevel]}
- Ghi chú riêng của học viên: ${goalProfile.focusNote || "(Không có)"}

=== 2. DỮ LIỆU HỌC TẬP THỰC TẾ TRÊN HỆ THỐNG ===
- Tổng đề đã hoàn thành: ${overview?.completedExams || 0} đề
- Điểm trung bình hiện tại: ${overview?.avgScore || 0}/100 (Cao nhất: ${overview?.highestScore || 0})
- Chuỗi học liên tiếp (streak): ${overview?.currentStreak || 0} ngày
- Xu hướng gần đây: ${trend?.trend || "chưa đủ dữ liệu"} (thay đổi: ${trend?.change || 0})
- Tốc độ làm bài: trung bình ${timeManagement?.overallAvgSeconds || 0} giây/câu (đánh giá: ${timeManagement?.timeManagementRating || "chưa rõ"})

Chủ đề đang yếu (cần ưu tiên vá trước):
${weakSummary}

Chủ đề đang mạnh:
${strongSummary}

=== 3. ĐỀ THI THẬT CÓ SẴN TRÊN HỆ THỐNG ===
${examList}

=== 4. QUY TẮC BẮT BUỘC ===
1. Viết 100% bằng tiếng Việt có đầy đủ dấu, chuyên nghiệp, cụ thể từng kiến thức CSCA (KHÔNG viết chung chung kiểu "đọc lại lý thuyết 30 phút").
2. Tổng phần trăm của "weeklyAllocation" phải bằng ĐÚNG 100 và chỉ gồm các môn trong danh sách mục tiêu: ${goalProfile.subjects.join(", ")}.
3. "phases": tạo đúng 3 hoặc 4 chặng tiến triển phủ trọn ${goalProfile.weeks} tuần, mỗi chặng có mục tiêu đo lường được và KPI rõ ràng.
4. "days": tạo ĐÚNG 7 ngày đầu tiên tương ứng các ngày: ${dates.join(", ")}. Mỗi ngày có 3–4 nhiệm vụ cụ thể ("taskItems") có tổng số phút xấp xỉ ${goalProfile.dailyMinutes} phút, xen kẽ hợp lý giữa theory / practice / exam / review.
5. "targetExamId": chỉ chọn số ID có trong mục 3 ở trên (hoặc null nếu ngày đó không thi thử). KHÔNG BAO GIỜ tự bịa ID đề.
6. "actionHref": chỉ dùng các đường dẫn nội bộ hợp lệ: "/exam-room", "/luyen-chu-de", "/tailieu", "/tu-vung", "/ly-thuyet", "/cong-thuc", "/toan/de-mo-phong", "/vat-ly", "/hoa", "/tiengtrung-xahoi", "/tiengtrung-tunhien" hoặc "/exam/{ID}" với ID có thật ở mục 3.
7. CHỈ TRẢ VỀ DUY NHẤT 1 JSON OBJECT HỢP LỆ (không markdown fence, không giải thích ngoài JSON) theo đúng cấu trúc sau:

{
  "planTitle": "Tiêu đề lộ trình súc tích, chuyên nghiệp (tối đa 85 ký tự)",
  "tagline": "1 câu mô tả chiến lược cốt lõi của lộ trình",
  "diagnostic": {
    "currentReadiness": 58,
    "targetScore": ${goalProfile.targetScore},
    "estimatedGain": "+15 đến +20 điểm",
    "summary": "Nhận xét cá nhân hóa 3-4 câu dựa trên dữ liệu thực tế và mục tiêu của học viên",
    "keyGaps": ["Lỗ hổng 1 cụ thể", "Lỗ hổng 2 cụ thể", "Lỗ hổng 3 cụ thể"],
    "strengthsToLeverage": ["Điểm mạnh 1", "Điểm mạnh 2"]
  },
  "weeklyAllocation": [
    {
      "subjectCode": "${goalProfile.subjects[0]}",
      "subjectName": "${SUBJECT_CATALOG[goalProfile.subjects[0]]?.name || goalProfile.subjects[0]}",
      "percent": 100,
      "minutesPerWeek": ${goalProfile.dailyMinutes * 7},
      "focus": "Trọng tâm cụ thể cho môn này trong tuần"
    }
  ],
  "phases": [
    {
      "phase": 1,
      "weekRange": "Tuần 1",
      "title": "Tên chặng ngắn gọn",
      "objective": "Mục tiêu đầu ra rõ ràng",
      "kpis": ["KPI 1 có con số", "KPI 2 có con số"],
      "keyTopics": ["Chuyên đề 1", "Chuyên đề 2"],
      "recommendedAction": { "label": "Tên nút hành động", "href": "/luyen-chu-de" }
    }
  ],
  "days": [
    {
      "day": 1,
      "date": "${dates[0]}",
      "type": "theory",
      "subjectCode": "${goalProfile.subjects[0]}",
      "subjectName": "${SUBJECT_CATALOG[goalProfile.subjects[0]]?.shortName || goalProfile.subjects[0]}",
      "title": "Tiêu đề buổi học cụ thể",
      "description": "Mục tiêu 1 câu của buổi học",
      "estimatedMinutes": ${goalProfile.dailyMinutes},
      "focusTopics": ["Tên chuyên đề cụ thể"],
      "targetExamId": null,
      "proTip": "1 mẹo học/làm bài thực chiến cho ngày này",
      "taskItems": [
        {
          "id": "d1-t1",
          "title": "Nhiệm vụ cụ thể 1",
          "detail": "Hướng dẫn thực hiện 1 câu ngắn rõ ràng",
          "minutes": 30,
          "category": "theory",
          "actionHref": "/ly-thuyet",
          "actionLabel": "Xem lý thuyết"
        }
      ]
    }
  ],
  "examStrategy": {
    "timeSplit": "Cách phân bổ thời gian làm đề chuẩn CSCA",
    "avoidMistakes": ["Lỗi cần tránh 1", "Lỗi cần tránh 2", "Lỗi cần tránh 3"],
    "reviewRule": "Nguyên tắc ôn lỗi sai hiệu quả nhất"
  }
}`;
}

function normalizeAIRoadmap(parsed, context) {
  const fallback = buildFallbackRoadmap(context);
  if (!parsed || typeof parsed !== "object") return fallback;

  const { goalProfile, availableExams } = context;
  const examMap = new Map((availableExams || []).map((exam) => [Number(exam.id), exam]));
  const validExamIds = new Set(examMap.keys());
  const dates = buildDateList(7);
  const str = (val, fb = "") => {
    const out = String(val || "").trim();
    return out || fb;
  };
  const strArr = (arr, fb = [], limit = 5) => {
    if (!Array.isArray(arr)) return fb;
    const cleaned = arr.map((x) => String(x || "").trim()).filter(Boolean).slice(0, limit);
    return cleaned.length ? cleaned : fb;
  };

  // Normalize diagnostic
  const rawDiag = parsed.diagnostic && typeof parsed.diagnostic === "object" ? parsed.diagnostic : {};
  const diagnostic = {
    currentReadiness: clampInt(rawDiag.currentReadiness, 10, 99, fallback.diagnostic.currentReadiness),
    targetScore: goalProfile.targetScore,
    estimatedGain: str(rawDiag.estimatedGain, fallback.diagnostic.estimatedGain).slice(0, 60),
    summary: str(rawDiag.summary, fallback.diagnostic.summary).slice(0, 900),
    keyGaps: strArr(rawDiag.keyGaps, fallback.diagnostic.keyGaps, 4),
    strengthsToLeverage: strArr(rawDiag.strengthsToLeverage, fallback.diagnostic.strengthsToLeverage, 3),
  };

  // Normalize weeklyAllocation
  let weeklyAllocation = [];
  if (Array.isArray(parsed.weeklyAllocation) && parsed.weeklyAllocation.length > 0) {
    const seen = new Set();
    for (const item of parsed.weeklyAllocation) {
      const code = normalizeSubjectCode(item?.subjectCode);
      if (!code || !goalProfile.subjects.includes(code) || seen.has(code)) continue;
      seen.add(code);
      const meta = SUBJECT_CATALOG[code];
      weeklyAllocation.push({
        subjectCode: code,
        subjectName: str(item.subjectName, meta.name),
        percent: clampInt(item.percent, 5, 100, Math.round(100 / goalProfile.subjects.length)),
        minutesPerWeek: clampInt(item.minutesPerWeek, 30, 1680, Math.round((goalProfile.dailyMinutes * 7) / goalProfile.subjects.length)),
        focus: str(item.focus, meta.topics.slice(0, 2).join(" & ")).slice(0, 180),
      });
    }
  }
  if (weeklyAllocation.length === 0) {
    weeklyAllocation = fallback.weeklyAllocation;
  } else {
    // Re-balance percents to sum cleanly to 100
    const totalPct = weeklyAllocation.reduce((sum, item) => sum + item.percent, 0) || 100;
    let allocated = 0;
    weeklyAllocation = weeklyAllocation.map((item, idx) => {
      const pct = idx === weeklyAllocation.length - 1
        ? Math.max(5, 100 - allocated)
        : Math.max(5, Math.round((item.percent / totalPct) * 100));
      allocated += pct;
      return {
        ...item,
        percent: pct,
        minutesPerWeek: Math.round((goalProfile.dailyMinutes * 7 * pct) / 100),
      };
    });
  }

  // Normalize phases
  const phases = Array.isArray(parsed.phases) && parsed.phases.length >= 2
    ? parsed.phases.slice(0, 4).map((p, idx) => {
        const fbPhase = fallback.phases[idx] || fallback.phases[fallback.phases.length - 1];
        return {
          phase: idx + 1,
          weekRange: str(p?.weekRange, fbPhase.weekRange).slice(0, 40),
          title: str(p?.title, fbPhase.title).slice(0, 120),
          objective: str(p?.objective, fbPhase.objective).slice(0, 260),
          kpis: strArr(p?.kpis, fbPhase.kpis, 4),
          keyTopics: strArr(p?.keyTopics, fbPhase.keyTopics, 5),
          recommendedAction: {
            label: str(p?.recommendedAction?.label, fbPhase.recommendedAction.label).slice(0, 50),
            href: sanitizeHref(p?.recommendedAction?.href, fbPhase.recommendedAction.href, validExamIds),
          },
        };
      })
    : fallback.phases;

  // Normalize 7 days
  const rawDays = Array.isArray(parsed.days) ? parsed.days : [];
  const days = dates.map((dateStr, idx) => {
    const raw = rawDays[idx] && typeof rawDays[idx] === "object" ? rawDays[idx] : null;
    const fbDay = fallback.days[idx];
    if (!raw) return fbDay;

    const rawType = String(raw.type || "").trim().toLowerCase();
    const type = ["theory", "practice", "exam", "review"].includes(rawType) ? rawType : fbDay.type;
    const subjCode = normalizeSubjectCode(raw.subjectCode) || fbDay.subjectCode;
    const meta = SUBJECT_CATALOG[subjCode] || SUBJECT_CATALOG.MATH;

    const examIdNum = Number.parseInt(raw.targetExamId ?? raw.targetExam?.id, 10);
    const matchedExam = Number.isFinite(examIdNum) && examMap.has(examIdNum) ? examMap.get(examIdNum) : null;
    const targetExam = matchedExam
      ? {
          id: matchedExam.id,
          title: matchedExam.title,
          code: matchedExam.code || "",
          subject_name: matchedExam.subject_name || meta.shortName,
        }
      : type === "exam"
        ? fbDay.targetExam
        : null;

    const rawItems = Array.isArray(raw.taskItems) && raw.taskItems.length > 0 ? raw.taskItems : null;
    const taskItems = rawItems
      ? rawItems.slice(0, 5).map((item, tIdx) => {
          const catRaw = String(item?.category || "").trim().toLowerCase();
          const category = ["theory", "practice", "exam", "vocab", "review"].includes(catRaw) ? catRaw : type;
          const defaultAction = getActionForCategory(category, subjCode, targetExam);
          return {
            id: `d${idx + 1}-t${tIdx + 1}`,
            title: str(item?.title, `Nhiệm vụ ${tIdx + 1}`).slice(0, 160),
            detail: str(item?.detail, "").slice(0, 260),
            minutes: clampInt(item?.minutes, 5, 180, Math.round(goalProfile.dailyMinutes / rawItems.length)),
            category,
            actionHref: sanitizeHref(item?.actionHref, defaultAction.href, validExamIds),
            actionLabel: str(item?.actionLabel, defaultAction.label).slice(0, 40),
          };
        })
      : fbDay.taskItems;

    const totalTaskMinutes = taskItems.reduce((sum, item) => sum + item.minutes, 0);

    return {
      day: idx + 1,
      date: dateStr,
      type,
      subjectCode: subjCode,
      subjectName: str(raw.subjectName, meta.shortName).slice(0, 40),
      title: str(raw.title, fbDay.title).slice(0, 140),
      description: str(raw.description, fbDay.description).slice(0, 260),
      estimatedMinutes: clampInt(raw.estimatedMinutes, 20, 240, totalTaskMinutes || goalProfile.dailyMinutes),
      focusTopics: strArr(raw.focusTopics, fbDay.focusTopics, 4),
      taskItems,
      tasks: taskItems.map((item) => item.title),
      targetExam,
      proTip: str(raw.proTip, fbDay.proTip).slice(0, 260),
    };
  });

  // Normalize examStrategy
  const rawStrat = parsed.examStrategy && typeof parsed.examStrategy === "object" ? parsed.examStrategy : {};
  const examStrategy = {
    timeSplit: str(rawStrat.timeSplit, fallback.examStrategy.timeSplit).slice(0, 320),
    avoidMistakes: strArr(rawStrat.avoidMistakes, fallback.examStrategy.avoidMistakes, 4),
    reviewRule: str(rawStrat.reviewRule, fallback.examStrategy.reviewRule).slice(0, 280),
  };

  return {
    planTitle: str(parsed.planTitle, fallback.planTitle).slice(0, 120),
    tagline: str(parsed.tagline, fallback.tagline).slice(0, 240),
    profile: goalProfile,
    diagnostic,
    weeklyAllocation,
    phases,
    days,
    examStrategy,
    completedTaskIds: [],
    generatedAt: new Date().toISOString(),
  };
}

async function generatePersonalizedRoadmap(context = {}) {
  const goalProfile = normalizeGoalProfile(context.options, context.subjectCode, context.overview);
  const fullContext = {
    ...context,
    goalProfile,
  };

  const prompt = buildAIRoadmapPrompt(fullContext);

  try {
    const result = await callMoliMessages(
      [
        {
          role: "system",
          content:
            "Bạn là chuyên gia thiết kế lộ trình luyện thi CSCA & học bổng du học Trung Quốc của Moly CSCA. Luôn trả về duy nhất 1 JSON object hợp lệ bằng tiếng Việt có dấu đầy đủ, không bọc markdown.",
        },
        { role: "user", content: prompt },
      ],
      {
        feature: "ai_roadmap",
        maxTokens: 5500,
        temperature: 0.4,
        timeout: 60000,
      },
    );

    const parsed = parseAIMaybeJSON(result.text);
    const normalized = normalizeAIRoadmap(parsed, fullContext);
    return {
      ...normalized,
      sourceModel: parsed ? result.model : "rule-fallback",
      aiPowered: Boolean(parsed),
    };
  } catch (error) {
    console.warn("[AI Roadmap] Chat Pet model fallback:", error.message || error);
    const fallback = buildFallbackRoadmap(fullContext);
    return {
      ...fallback,
      aiPowered: false,
      fallbackReason: error.message || "AI_UNAVAILABLE",
    };
  }
}

module.exports = {
  SUBJECT_CATALOG,
  normalizeSubjectCode,
  normalizeGoalProfile,
  generatePersonalizedRoadmap,
  buildFallbackRoadmap,
};
