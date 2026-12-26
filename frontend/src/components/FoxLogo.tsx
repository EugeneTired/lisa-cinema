import React from 'react';

interface Props {
  compact?: boolean;
}

export const FoxLogo: React.FC<Props> = ({ compact = false }) => {
  return (
    <div className="flex items-center gap-3.5 select-none">
      <div className="relative h-14 w-14 shrink-0 overflow-hidden rounded-2xl bg-[#1C0936] ring-2 ring-orange-400/60 shadow-[0_0_24px_rgba(249,115,22,0.38)]">
        <img
          src="/fox-avatar.png"
          alt="Лисий Кинозал"
          className="h-full w-full object-cover"
        />
      </div>
      {!compact && (
        <div className="leading-tight">
          <div className="text-xl font-extrabold tracking-tight text-white">
            Лисий{' '}
            <span className="bg-gradient-to-r from-amber-300 via-orange-400 to-rose-400 bg-clip-text text-transparent">
              Кинозал
            </span>
          </div>
          <div className="text-xs font-medium text-purple-200/75">
            Уютный домашний ТВ
          </div>
        </div>
      )}
    </div>
  );
};
