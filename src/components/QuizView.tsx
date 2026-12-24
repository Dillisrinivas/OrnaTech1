import { Check, CheckCircle2, Copy, RotateCcw, XCircle } from 'lucide-react';
import { useState } from 'react';
import type { Coupon, QuizQuestion } from '../shared/types.ts';
import { copyToClipboard, formatInr, formatShortDate } from '../utils/format.ts';

interface QuizResultItem {
  id: string;
  selectedIndex: number;
  correctIndex: number;
  isCorrect: boolean;
  explanation: string;
}

interface QuizSubmissionResponse {
  score: number;
  total: number;
  results: QuizResultItem[];
  coupon: Coupon | null;
  message: string;
}

interface QuizViewProps {
  questions: QuizQuestion[];
  coupons: Coupon[];
  onCouponEarned: (coupon: Coupon) => void;
  onRefreshNotifications: () => void;
  onOpenBag: () => void;
  onShowToast: (msg: string, kind?: 'success' | 'error') => void;
}

export function QuizView({
  questions,
  coupons,
  onCouponEarned,
  onRefreshNotifications,
  onOpenBag,
  onShowToast,
}: QuizViewProps) {
  const [answers, setAnswers] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<QuizSubmissionResponse | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const answeredCount = Object.keys(answers).length;
  const allAnswered = questions.length > 0 && answeredCount === questions.length;

  const handleSubmit = async () => {
    if (!allAnswered || submitting) return;
    setSubmitting(true);
    try {
      const res = await fetch('/api/quiz/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ answers }),
      });
      const data = await res.json();
      if (!res.ok) {
        onShowToast(data.error || 'Could not submit quiz.', 'error');
        return;
      }
      setResult(data as QuizSubmissionResponse);
      if (data.coupon) {
        onCouponEarned(data.coupon as Coupon);
        onRefreshNotifications();
        onShowToast(`Unlocked ${data.coupon.discountPercent}% coupon: ${data.coupon.code}`);
      }
    } catch {
      onShowToast('Network error while grading quiz.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleCopy = async (code: string) => {
    const ok = await copyToClipboard(code);
    if (ok) {
      setCopiedCode(code);
      onShowToast(`Copied ${code} to clipboard.`);
      setTimeout(() => setCopiedCode((prev) => (prev === code ? null : prev)), 2000);
    }
  };

  const handleRetake = () => {
    setAnswers({});
    setResult(null);
  };

  return (
    <section className="mx-auto max-w-[1200px] px-6 py-14 md:py-20">
      <div className="grid grid-cols-1 gap-10 lg:grid-cols-12">
        {/* Left: Quiz */}
        <div className="lg:col-span-8">
          <p className="text-xs font-medium tracking-wider text-[#9A742B]">Bridal Knowledge Reward</p>
          <h2 className="mt-2 font-serif text-4xl font-semibold text-[#1F1814] md:text-5xl">
            South Indian Heritage Quiz
          </h2>
          <p className="mt-3 max-w-2xl text-base leading-relaxed text-[#5C5148]">
            Answer five curated questions about traditional temple gold craft to unlock an instant checkout coupon saved straight to your account. Score 2/5 for 5%, 3/5 for 10%, 4/5 for 15%, or 5/5 for 20% off.
          </p>

          {result && (
            <div className="mt-8 border border-[#D4CBB9] bg-[#F1ECE3] p-6">
              <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
                <div>
                  <p className="font-mono text-xs text-[#9A742B]">Result Summary</p>
                  <h3 className="mt-1 font-serif text-3xl font-semibold text-[#1F1814]">
                    {result.score} out of {result.total} correct
                  </h3>
                  <p className="mt-1 text-sm text-[#5C5148]">{result.message}</p>
                </div>
                <div className="flex flex-wrap gap-3">
                  {result.coupon && (
                    <button
                      type="button"
                      onClick={() => handleCopy(result.coupon!.code)}
                      className="inline-flex h-10 items-center gap-2 bg-[#7A1C24] px-4 font-mono text-xs font-medium text-[#FAF8F4] transition-colors hover:bg-[#60141B]"
                    >
                      {copiedCode === result.coupon.code ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{result.coupon.code}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={handleRetake}
                    className="inline-flex h-10 items-center gap-1.5 border border-[#1F1814] px-4 text-xs font-medium text-[#1F1814] transition-colors hover:bg-[#1F1814] hover:text-[#FAF8F4]"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Retake Quiz</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="mt-8 divide-y divide-[#E4DDD2] border-y border-[#E4DDD2]">
            {questions.map((q, qIdx) => {
              const graded = result?.results.find((r) => r.id === q.id);
              return (
                <div key={q.id} className="py-7">
                  <p className="text-xs text-[#9A742B]">
                    Question {qIdx + 1} of {questions.length} <span aria-hidden="true">·</span> {q.motifTag}
                  </p>
                  <h3 className="mt-1.5 font-serif text-2xl font-medium text-[#1F1814]">{q.question}</h3>

                  <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    {q.options.map((option, optIdx) => {
                      const selected = answers[q.id] === optIdx;
                      const isCorrectOpt = graded?.correctIndex === optIdx;
                      const isWrongSelected = graded && selected && !graded.isCorrect;

                      let btnStyle = 'border-[#D4CBB9] bg-white text-[#1F1814] hover:border-[#7A1C24]';
                      if (graded) {
                        if (isCorrectOpt) {
                          btnStyle = 'border-[#244F3B] bg-[#F1F6F3] text-[#1D3F30]';
                        } else if (isWrongSelected) {
                          btnStyle = 'border-[#7A1C24] bg-[#FAF0F1] text-[#7A1C24]';
                        } else {
                          btnStyle = 'border-[#E4DDD2] bg-[#FAF8F4] text-[#5C5148]';
                        }
                      } else if (selected) {
                        btnStyle = 'border-[#7A1C24] bg-[#7A1C24] text-[#FAF8F4]';
                      }

                      return (
                        <button
                          key={option}
                          type="button"
                          disabled={Boolean(result)}
                          onClick={() => setAnswers((prev) => ({ ...prev, [q.id]: optIdx }))}
                          className={`flex min-h-[44px] items-center justify-between gap-2 border px-4 py-2.5 text-left text-sm transition-colors ${btnStyle}`}
                        >
                          <span>{option}</span>
                          {graded && isCorrectOpt && <CheckCircle2 className="h-4 w-4 shrink-0 text-[#244F3B]" />}
                          {graded && isWrongSelected && <XCircle className="h-4 w-4 shrink-0 text-[#7A1C24]" />}
                        </button>
                      );
                    })}
                  </div>

                  {graded && (
                    <p className="mt-3 text-sm leading-relaxed text-[#5C5148]">{graded.explanation}</p>
                  )}
                </div>
              );
            })}
          </div>

          {!result && (
            <div className="mt-8 flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
              <p className="text-sm text-[#5C5148] tabular-nums">
                {answeredCount} of {questions.length} questions answered
              </p>
              <button
                type="button"
                disabled={!allAnswered || submitting}
                onClick={handleSubmit}
                className="h-11 bg-[#7A1C24] px-8 text-sm font-medium text-[#FAF8F4] transition-colors hover:bg-[#60141B] disabled:cursor-not-allowed disabled:opacity-45"
              >
                {submitting ? 'Checking Answers…' : 'Submit & Unlock Coupon'}
              </button>
            </div>
          )}
        </div>

        {/* Right: Earned Coupons Ledger */}
        <aside className="lg:col-span-4">
          <div className="bg-[#F1ECE3] p-6">
            <h3 className="font-serif text-2xl font-semibold text-[#1F1814]">Your Coupon Vault</h3>
            <p className="mt-1 text-sm text-[#5C5148]">
              Apply any active coupon directly inside your shopping bag during checkout.
            </p>

            {coupons.length === 0 ? (
              <p className="mt-6 text-sm text-[#5C5148]">No coupons earned yet. Complete the quiz to unlock your first reward.</p>
            ) : (
              <ul className="mt-5 space-y-3">
                {coupons.map((c) => (
                  <li key={c.code} className="border border-[#D8CCB6] bg-white p-4">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-sm font-medium text-[#1F1814]">{c.code}</span>
                      <span className={`text-xs font-medium ${c.used ? 'text-[#5C5148]' : 'text-[#244F3B]'}`}>
                        {c.used ? 'Redeemed' : `${c.discountPercent}% Off`}
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-[#5C5148]">
                      {c.source} · Min {formatInr(c.minOrderInr)} · Cap {formatInr(c.maxDiscountInr)}
                    </p>
                    <div className="mt-3 flex items-center justify-between">
                      <span className="text-[11px] text-[#5C5148]">
                        {c.used ? `Used on ${c.usedOnOrderId}` : `Valid till ${formatShortDate(c.expiresAt)}`}
                      </span>
                      {!c.used && (
                        <button
                          type="button"
                          onClick={() => handleCopy(c.code)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-[#7A1C24] hover:text-[#60141B]"
                        >
                          {copiedCode === c.code ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          <span>{copiedCode === c.code ? 'Copied' : 'Copy'}</span>
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}

            <button
              type="button"
              onClick={onOpenBag}
              className="mt-6 h-10 w-full border border-[#1F1814] text-xs font-medium text-[#1F1814] transition-colors hover:bg-[#1F1814] hover:text-[#FAF8F4]"
            >
              Open Bag to Apply Coupon
            </button>
          </div>
        </aside>
      </div>
    </section>
  );
}
