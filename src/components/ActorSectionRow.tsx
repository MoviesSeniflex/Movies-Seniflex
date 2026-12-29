import React, { useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Actor } from '../types/movie';
import { ActorCard } from './ActorCard';

interface ActorSectionRowProps {
  title: string;
  actors: Actor[];
  onSelectActor: (actor: Actor) => void;
  onViewAll: () => void;
}

export const ActorSectionRow: React.FC<ActorSectionRowProps> = ({
  title,
  actors,
  onSelectActor,
  onViewAll,
}) => {
  const railRef = useRef<HTMLDivElement>(null);

  const scrollRail = (dir: 'left' | 'right') => {
    if (!railRef.current) return;
    const distance = Math.max(railRef.current.clientWidth * 0.78, 360);
    railRef.current.scrollBy({
      left: dir === 'left' ? -distance : distance,
      behavior: 'smooth',
    });
  };

  if (actors.length === 0) return null;

  return (
    <section
      className="relative [content-visibility:auto] [contain-intrinsic-size:0_220px]"
      aria-label={title}
    >
      <div className="flex items-end justify-between gap-2 sm:gap-4 mb-1.5 sm:mb-2.5">
        <div className="border-l-[2.5px] sm:border-l-[3px] border-[#14b8a6] pl-2 sm:pl-2.5">
          <h2 className="font-display text-[14.5px] sm:text-[21px] font-bold text-[#f8fafc] leading-tight">
            {title}
          </h2>
        </div>

        <button
          type="button"
          onClick={onViewAll}
          className="inline-flex items-center gap-0.5 text-[11px] sm:text-[13px] font-medium text-[#e2e8f0] hover:text-[#14b8a6] transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#14b8a6] rounded px-1"
        >
          <span>View All</span>
          <ChevronRight className="w-3.5 h-3.5 sm:w-4 sm:h-4" aria-hidden="true" />
        </button>
      </div>

      <div className="relative group/rail">
        <button
          type="button"
          onClick={() => scrollRail('left')}
          aria-label={`Scroll ${title} left`}
          className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-lg absolute left-2 top-1/2 -translate-y-1/2 z-30 opacity-0 group-hover/rail:opacity-100 focus-visible:opacity-100 transition-all cursor-pointer"
        >
          <ChevronLeft className="w-6 h-6" aria-hidden="true" />
        </button>

        <div
          ref={railRef}
          className="flex gap-2 sm:gap-2.5 overflow-x-auto no-scrollbar pb-1 scroll-smooth"
        >
          {actors.map((actor) => (
            <ActorCard
              key={actor.id}
              actor={actor}
              onSelect={onSelectActor}
            />
          ))}
        </div>

        <button
          type="button"
          onClick={() => scrollRail('right')}
          aria-label={`Scroll ${title} right`}
          className="hidden sm:flex items-center justify-center w-10 h-10 rounded-full bg-black/60 hover:bg-black/80 text-white shadow-lg absolute right-2 top-1/2 -translate-y-1/2 z-30 opacity-95 hover:opacity-100 transition-all cursor-pointer"
        >
          <ChevronRight className="w-6 h-6" aria-hidden="true" />
        </button>
      </div>
    </section>
  );
};
