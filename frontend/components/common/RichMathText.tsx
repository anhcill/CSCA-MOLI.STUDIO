'use client';

import ReactMarkdown from 'react-markdown';
import { memo, useMemo } from 'react';
import katex from 'katex';
import rehypeKatex from 'rehype-katex';
import rehypeSanitize from 'rehype-sanitize';
import remarkMath from 'remark-math';
import { isLikelyLooseMathLine, normalizeLatexMath, normalizeRichMathText } from '@/lib/math/normalizeMath';
import { isPlainTextMathValue, stripPlainTextMathMarker } from '@/lib/math/plainTextMathMode';

interface RichMathTextProps {
  value: string;
  className?: string;
  readableBreaks?: boolean;
}

function tidyReadableBreaks(value: string) {
  return value
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function applyReadableBreakRules(value: string) {
  return value
    .replace(/\s*((?:前\s*n\s*[项項]和公式|通[项項]公式|代入(?:数据|數據)?解不等式|验证|驗證|检验|檢驗|结论|結論|所以)\s*[:：])/g, '\n$1')
    .replace(/\s*((?:Công thức|Thay|Kiểm tra|Kết luận|Chọn|Vậy)\s*[:：])/gi, '\n$1')
    .replace(/\s*((?:考[虑慮]?|考虑|考慮)\s*[A-H]\s*[：:])/g, '\n$1')
    .replace(/\s*((?:垂直条件|垂直條件|计算|計算|方程组|方程組|由两西不等式|由两式不等式|由兩式不等式)\s*[:：])/g, '\n$1')
    .replace(/\s*((?:步骤|步驟|Bước)\s*\d+\s*(?:[（(][^）)]{1,24}[）)])?\s*[:：])/gi, '\n$1')
    .replace(/\s*(⇔|=>|⇒|\\Rightarrow)\s*/g, '\n$1 ')
    .replace(/([。.;；])\s*(?=(?:过点|過點|设直线|設直線|考虑|考慮|由|由于|因|当|比較|比较|代入|验证|驗證|因此|所以|故|选|答案|解析|得|Suy ra|Vậy|n\s*=))/g, '$1\n')
    .replace(/([，,])\s*(?=(?:n|x|m|k)\s*=\s*-?\d+\s*(?:时|時))/g, '$1\n')
    .replace(/[，,]\s*(?=(?:代入|值域|定义域|反函数|由于|因此|所以|故|选|答案|得))/g, '，\n')
    .replace(/([:：])\s*(?=(?:[A-Za-z0-9\\(√]|\\log|\\frac|\\sqrt))/g, '$1\n')
    .replace(/\s*(选\s*[A-H][.。]?)/gi, '\n$1')
    .replace(/\n\s*\n(?=(?:⇔|=>|⇒|\\Rightarrow))/g, '\n');
}

function restoreReadableBreaks(value: string) {
  const normalized = value
    .replace(/\\n/g, '\n')
    .replace(/\r\n?/g, '\n');

  return tidyReadableBreaks(applyReadableBreakRules(normalized));
}

function shouldRenderNaturalLanguagePlainText(value: string) {
  const text = value.trim();
  if (!text) return false;

  // Ignore fill-in-the-blank underscores (e.g. "______") and plain bracketed numbers ("[11]")
  // while keeping LaTeX subscripts, markdown emphasis/links, code, tables, and formulas on Markdown+KaTeX.
  const withoutBlanks = text.replace(/_{2,}/g, '');
  if (
    /[\\$^_{}*`~<>|=]/.test(withoutBlanks) ||
    /!\[|\[[^\]]*\]\([^)]*\)|\[[^\]]*\]:/.test(text) ||
    /[\u2200-\u22ff\u2190-\u21ff\u00b0-\u00b9\u00d7\u00f7\u0391-\u03c9\u2070-\u209f\u2100-\u214f\u20d0-\u20ff]/.test(text) ||
    /[\u{1D400}-\u{1D7FF}]/u.test(text)
  ) {
    return false;
  }

  // Markdown block structures (headings, bullet/numbered lists, blockquotes) or URLs
  if (/(^|\n)\s{0,3}(?:#{1,6}\s|[-+*]\s|\d+\.\s|>+\s)/.test(text) || /https?:\/\//i.test(text)) {
    return false;
  }

  // Pure CJK natural language (no LaTeX/markdown/math operators) can render directly
  // without running unified/remark/rehype-sanitize/katex per item.
  if (/[\u4e00-\u9fff]/.test(text)) {
    return !text.split('\n').some((line) => isLikelyLooseMathLine(line));
  }

  // Do not let the loose-math repair pass consume an entire natural-language sentence
  // unless a line actually looks like loose math.
  const words = text.match(/\b[A-Za-z]{2,}\b/g) || [];
  return words.length >= 4 && /[.!?:;]/.test(text) && !text.split('\n').some((line) => isLikelyLooseMathLine(line));
}

function canRenderLatex(formula: string, displayMode = false) {
  try {
    katex.renderToString(formula.trim(), {
      displayMode,
      throwOnError: true,
      strict: false,
      trust: false,
    });
    return true;
  } catch {
    return false;
  }
}

function stripMathPunctuation(formula: string) {
  const trimmed = formula.trim();
  const match = trimmed.match(/^([\s\S]*?)([.,;:，。；：]+)$/);
  if (!match) return { formula: trimmed, suffix: '' };
  return { formula: match[1].trim(), suffix: match[2] };
}

function escapeFailedMathText(value: string) {
  return value.replace(/\$/g, '\\$');
}

function normalizeRenderableLatex(formula: string, displayMode = false): { formula: string; suffix: string } | null {
  const raw = formula.trim();
  const stripped = stripMathPunctuation(raw);
  const candidates = [
    { formula: raw, suffix: '' },
    { formula: normalizeLatexMath(raw), suffix: '' },
    stripped,
    { formula: normalizeLatexMath(stripped.formula), suffix: stripped.suffix },
  ]
    .map(candidate => ({
      formula: candidate.formula
        .replace(/\\left\s+(?=[,.;:，。；：]|$)/g, '')
        .replace(/\\right\s+(?=[,.;:，。；：]|$)/g, '')
        .trim(),
      suffix: candidate.suffix,
    }))
    .filter(candidate => candidate.formula);

  for (const candidate of candidates) {
    if (canRenderLatex(candidate.formula, displayMode)) return candidate;
  }

  return null;
}

function sanitizeInlineMath(formula: string) {
  const renderable = normalizeRenderableLatex(formula, false);
  if (renderable) return `$${renderable.formula}$${renderable.suffix}`;
  return escapeFailedMathText(formula.trim());
}

function sanitizeDisplayMath(formula: string) {
  const renderable = normalizeRenderableLatex(formula, true);
  if (renderable) return `$$\n${renderable.formula}\n$$${renderable.suffix}`;
  return escapeFailedMathText(formula.trim());
}

function sanitizeKatexSegments(value: string) {
  return value
    .split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g)
    .map((part) => {
      if (part.startsWith('```') || part.startsWith('~~~')) return part;

      return part
        .split(/(`[^`\n]*`)/g)
        .map((inlinePart) => {
          if (inlinePart.startsWith('`')) return inlinePart;

          return inlinePart
            .replace(/\$\$([\s\S]*?)\$\$/g, (_, formula) => sanitizeDisplayMath(formula))
            .replace(/\$([^$\n]*?)\$/g, (_, formula) => sanitizeInlineMath(formula));
        })
        .join('');
    })
    .join('');
}

function normalizeMathDelimiters(value: string) {
  const normalizeText = (text: string) =>
    autoWrapLooseMathLines(
      normalizeRichMathText(text)
        .replace(/\\\[([\s\S]*?)\\\]/g, (_, formula) => `$$\n${normalizeLatexMath(formula)}\n$$`)
        .replace(/\\\(([\s\S]*?)\\\)/g, (_, formula) => `$${normalizeLatexMath(formula)}$`)
        .replace(/(^|\n)\$\$([^\n]+?)\$\$(?=\n|$)/g, (_, prefix, formula) => `${prefix}$$\n${normalizeLatexMath(formula)}\n$$`),
    );

  const normalized = value
    .replace(/\r\n?/g, '\n')
    .split(/(```[\s\S]*?```|~~~[\s\S]*?~~~)/g)
    .map((part) => {
      if (part.startsWith('```') || part.startsWith('~~~')) return part;

      return part
        .split(/(`[^`\n]*`)/g)
        .map((inlinePart) => (inlinePart.startsWith('`') ? inlinePart : normalizeText(inlinePart)))
        .join('');
    })
    .join('');

  return sanitizeKatexSegments(normalized);
}

function autoWrapLooseMathLines(text: string) {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  const out: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    if (line.includes('$') || !isLikelyLooseMathLine(line)) {
      out.push(line);
      continue;
    }

    const group = [line];
    while (i + 1 < lines.length && !lines[i + 1].includes('$') && isLikelyLooseMathLine(lines[i + 1])) {
      group.push(lines[i + 1]);
      i++;
    }

    out.push(`$${normalizeLatexMath(group.join('\n'))}$`);
  }

  return out.join('\n');
}

function RichMathText({ value, className = '', readableBreaks = false }: RichMathTextProps) {
  const isPlainText = isPlainTextMathValue(value);
  const cleanValue = stripPlainTextMathMarker(value);
  const preserveNaturalLanguage = shouldRenderNaturalLanguagePlainText(cleanValue);
  const source = useMemo(
    () => (readableBreaks ? restoreReadableBreaks(cleanValue) : cleanValue),
    [readableBreaks, cleanValue],
  );
  const markdown = useMemo(
    () => (preserveNaturalLanguage || !source ? '' : normalizeMathDelimiters(source)),
    [preserveNaturalLanguage, source],
  );

  if (!value) return null;

  if (isPlainText) {
    return (
      <div className={`rich-math-text whitespace-pre-wrap text-sm leading-relaxed [&_.katex]:text-current [&_.katex_*]:text-current ${className}`}>
        {source}
      </div>
    );
  }

  if (preserveNaturalLanguage) {
    return (
      <div className={`rich-math-text whitespace-pre-wrap text-sm leading-relaxed ${className}`}>
        {source}
      </div>
    );
  }

  return (
    <div className={`rich-math-text text-sm leading-relaxed [&_.katex]:text-current [&_.katex_*]:text-current ${className}`}>
      <ReactMarkdown
        remarkPlugins={[remarkMath]}
        rehypePlugins={[
          rehypeSanitize,
          [rehypeKatex, { throwOnError: false, strict: false, errorColor: 'currentColor' }],
        ]}
        components={{
          p: ({ children }) => <p className="mb-2 whitespace-pre-wrap last:mb-0">{children}</p>,
          ul: ({ children }) => <ul className="mb-2 list-disc pl-5 space-y-1">{children}</ul>,
          ol: ({ children }) => <ol className="mb-2 list-decimal pl-5 space-y-1">{children}</ol>,
          li: ({ children }) => <li>{children}</li>,
          strong: ({ children }) => <strong className="font-semibold">{children}</strong>,
          em: ({ children }) => <em className="italic">{children}</em>,
          code: ({ children }) => (
            <code className="rounded bg-black/5 px-1 py-0.5 font-mono text-[0.92em]">
              {children}
            </code>
          ),
          }}
        >
          {markdown}
        </ReactMarkdown>
    </div>
  );
}

export default memo(RichMathText);
