import { ArrowRight } from 'lucide-react';
import type { HeritageChapter, ProductCategory } from '../shared/types.ts';

interface HeritageViewProps {
  chapters: HeritageChapter[];
  onBrowseCategory: (cat: ProductCategory) => void;
  onStartQuiz: () => void;
}

export function HeritageView({ chapters, onBrowseCategory, onStartQuiz }: HeritageViewProps) {
  return (
    <section className="mx-auto max-w-[1200px] px-6 py-14 md:py-20">
      <div className="flex flex-col justify-between gap-6 border-b border-[#E4DDD2] pb-10 md:flex-row md:items-end">
        <div className="max-w-2xl">
          <p className="text-xs font-medium tracking-wider text-[#9A742B]">South Indian Craft Archive</p>
          <h2 className="mt-2 font-serif text-4xl font-semibold leading-tight text-[#1F1814] md:text-5xl">
            Traditional Motifs &amp; Bridal Lineage
          </h2>
          <p className="mt-3 text-base leading-relaxed text-[#5C5148]">
            Before choosing heirloom gold for your Muhurtham, discover the regional workshops, temple iconography, and pairing rules behind every silhouette.
          </p>
        </div>
        <button
          type="button"
          onClick={onStartQuiz}
          className="inline-flex h-11 shrink-0 items-center justify-center gap-2 bg-[#7A1C24] px-6 text-sm font-medium text-[#FAF8F4] transition-colors hover:bg-[#60141B] whitespace-nowrap"
        >
          <span>Earn Quiz Coupon</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      <div className="divide-y divide-[#E4DDD2]">
        {chapters.map((chapter) => (
          <article key={chapter.id} className="grid grid-cols-1 gap-6 py-10 md:grid-cols-12 md:gap-10">
            <div className="md:col-span-4">
              <p className="font-mono text-xs text-[#9A742B]">
                {chapter.indexLabel}. {chapter.region}
              </p>
              <h3 className="mt-2 font-serif text-3xl font-semibold text-[#1F1814]">{chapter.title}</h3>
              <p className="mt-1 text-sm text-[#5C5148]">{chapter.motifName}</p>
            </div>

            <div className="space-y-4 md:col-span-8">
              <p className="text-base leading-relaxed text-[#1F1814]/90">{chapter.summary}</p>
              <div className="grid grid-cols-1 gap-4 pt-2 sm:grid-cols-2">
                <div className="bg-[#F1ECE3] p-4">
                  <p className="text-xs font-semibold text-[#7A1C24]">Cultural Significance</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5C5148]">{chapter.significance}</p>
                </div>
                <div className="bg-[#F1ECE3] p-4">
                  <p className="text-xs font-semibold text-[#9A742B]">Bridal Styling Note</p>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#5C5148]">{chapter.pairingTip}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onBrowseCategory(chapter.relatedCategory)}
                className="inline-flex items-center gap-1.5 pt-1 text-sm font-medium text-[#7A1C24] underline underline-offset-4 hover:text-[#60141B]"
              >
                <span>View {chapter.relatedCategory}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
