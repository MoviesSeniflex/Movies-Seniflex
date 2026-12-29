import React, { useState } from 'react';
import { Actor } from '../types/movie';
import { createActorAvatarUri } from '../utils/artwork';

interface ActorCardProps {
  actor: Actor;
  onSelect: (actor: Actor) => void;
  compact?: boolean;
}

export const ActorCard: React.FC<ActorCardProps> = ({
  actor,
  onSelect,
  compact = false,
}) => {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const imgSrc =
    failedUrl === actor.avatarUrl
      ? createActorAvatarUri(actor.name, actor.industry)
      : actor.avatarUrl;

  return (
    <button
      type="button"
      onClick={() => onSelect(actor)}
      className={`group flex flex-col items-center justify-start text-center bg-[#1d283a] hover:bg-[#233146] border border-white/[0.06] rounded-lg px-3 py-4 sm:px-3.5 sm:py-5 transition-all duration-200 hover:-translate-y-0.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#f5b915] ${
        compact ? 'w-full' : 'w-[148px] sm:w-[162px] shrink-0'
      }`}
      aria-label={`View movies by ${actor.name}`}
    >
      <div className="w-24 h-24 sm:w-[104px] sm:h-[104px] rounded-full overflow-hidden ring-1 ring-white/25 group-hover:ring-2 group-hover:ring-[#f5b915] transition-all duration-200 bg-[#131a29] shrink-0">
        <img
          src={imgSrc}
          alt={actor.name}
          width={104}
          height={104}
          loading="lazy"
          decoding="async"
          referrerPolicy="no-referrer"
          onError={() => setFailedUrl(actor.avatarUrl)}
          className="w-full h-full object-cover object-top transition-transform duration-200 group-hover:scale-105"
        />
      </div>
      <span className="mt-3.5 text-xs sm:text-[13px] font-medium text-[#f8fafc] group-hover:text-[#f5b915] transition-colors line-clamp-2 leading-snug">
        {actor.name}
      </span>
    </button>
  );
};
