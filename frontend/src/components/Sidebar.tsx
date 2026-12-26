import React from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import {
  Clapperboard,
  Flame,
  HardDrive,
  Home,
  Search,
  Settings,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { FoxLogo } from './FoxLogo';

interface Props {
  connectedRemotes: number;
  mockMode: boolean;
}

const NAV_ITEMS = [
  { to: '/search', label: 'Поиск и пульт', icon: Search },
  { to: '/', label: 'Главная', icon: Home },
  { to: '/turkish', label: 'Турецкие сериалы', icon: Sparkles },
  { to: '/movies', label: 'Фильмы', icon: Clapperboard },
  { to: '/horror', label: 'Хорроры', icon: Flame },
  { to: '/local', label: 'На компьютере', icon: HardDrive },
];

export const Sidebar: React.FC<Props> = ({ connectedRemotes, mockMode }) => {
  const navigate = useNavigate();
  const location = useLocation();

  const isRouteActive = (to: string) => {
    if (to === '/') return location.pathname === '/';
    return location.pathname.startsWith(to);
  };

  return (
    <aside className="relative flex w-full shrink-0 flex-col justify-between overflow-hidden border-b border-purple-500/25 bg-[#210340] lg:sticky lg:top-0 lg:h-screen lg:w-72 lg:border-b-0 lg:border-r">
      {/* Верхний блок: логотип и кнопки меню (точные цвета ночного неба #210340) */}
      <div className="relative z-10 shrink-0 bg-gradient-to-b from-[#1A0235] via-[#210340] to-[#210340] p-4 lg:px-5 lg:pb-2 lg:pt-5">
        <div className="mb-5 flex items-center justify-between gap-2 px-1 pt-1">
          <FoxLogo />
          <button
            type="button"
            onClick={() => navigate('/settings')}
            aria-label="Настройки"
            className={`flex h-11 w-11 items-center justify-center rounded-2xl border transition lg:hidden ${
              isRouteActive('/settings')
                ? 'border-orange-400 bg-orange-500 text-slate-950'
                : 'border-purple-400/20 bg-[#15042A]/75 text-purple-100 hover:border-orange-400'
            }`}
          >
            <Settings className="h-5 w-5" />
          </button>
        </div>

        <nav className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:flex lg:flex-col lg:gap-2.5">
          {NAV_ITEMS.map(({ to, label, icon: Icon }) => {
            const active = isRouteActive(to);
            return (
              <button
                key={to}
                type="button"
                data-focusable="true"
                onClick={() => navigate(to)}
                className={[
                  'group flex w-full items-center gap-3.5 rounded-2xl px-4 py-3.5 text-left text-base font-bold transition-all',
                  active
                    ? 'bg-gradient-to-r from-amber-400 via-orange-500 to-rose-500 text-slate-950 shadow-[0_0_26px_rgba(249,115,22,0.45)]'
                    : 'border border-purple-400/15 bg-[#15042A]/75 text-purple-50 backdrop-blur-sm hover:border-orange-400/50 hover:bg-[#2E0B55]/90 hover:text-white',
                ].join(' ')}
              >
                <Icon className="h-6 w-6 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            );
          })}
        </nav>
      </div>

      {/* Сцена ночного неба со звёздочками и лисичкой на бесшовной земле (#210340 -> #3A1067) */}
      <div
        aria-hidden="true"
        className="pointer-events-none relative hidden min-h-0 flex-1 flex-col justify-end overflow-hidden bg-[#210340] lg:flex"
      >
        {/* Звёздное небо над головой лисички */}
        <svg
          viewBox="0 0 288 120"
          className="absolute inset-x-0 top-0 z-10 w-full select-none"
          fill="none"
        >
          <defs>
            <filter id="starGlow" x="-50%" y="-50%" width="200%" height="200%">
              <feGaussianBlur stdDeviation="1.6" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {/* Крупные 4-лучевые звёздочки */}
          <path
            d="M44 26 L46.5 33.5 L54 36 L46.5 38.5 L44 46 L41.5 38.5 L34 36 L41.5 33.5 Z"
            fill="#FDE68A"
            filter="url(#starGlow)"
          />
          <path
            d="M236 18 L238 24 L244 26 L238 28 L236 34 L234 28 L228 26 L234 24 Z"
            fill="#FDBA74"
            filter="url(#starGlow)"
          />
          <path
            d="M150 12 L151.6 16.4 L156 18 L151.6 19.6 L150 24 L148.4 19.6 L144 18 L148.4 16.4 Z"
            fill="#FEF3C7"
            filter="url(#starGlow)"
          />
          <path
            d="M196 42 L197.4 45.6 L201 47 L197.4 48.4 L196 52 L194.6 48.4 L191 47 L194.6 45.6 Z"
            fill="#FCD34D"
            filter="url(#starGlow)"
          />
          <path
            d="M94 46 L95.3 49.7 L99 51 L95.3 52.3 L94 56 L92.7 52.3 L89 51 L92.7 49.7 Z"
            fill="#FDE68A"
            opacity="0.9"
          />
          {/* Маленькие звёздочки-точки */}
          <circle cx="24" cy="54" r="1.8" fill="#FEF3C7" opacity="0.85" />
          <circle cx="72" cy="18" r="1.6" fill="#FDBA74" opacity="0.8" />
          <circle cx="118" cy="28" r="2.1" fill="#FDE68A" opacity="0.9" />
          <circle cx="176" cy="24" r="1.5" fill="#FFFFFF" opacity="0.75" />
          <circle cx="256" cy="50" r="2" fill="#FDBA74" opacity="0.85" />
          <circle cx="218" cy="64" r="1.4" fill="#FEF3C7" opacity="0.75" />
          <circle cx="58" cy="68" r="1.5" fill="#FCD34D" opacity="0.7" />
          <circle cx="136" cy="54" r="1.3" fill="#FFFFFF" opacity="0.65" />
        </svg>

        {/* Сама лисичка во всю ширину панели, развёрнута вправо — небо #210340 и земля #3A1067 совпадают 1-в-1 */}
        <img
          src="/sidebar-fox.png"
          alt=""
          className="relative z-0 block w-full -scale-x-100 select-none object-contain object-bottom"
        />
      </div>

      {/* Продолжающаяся земля (#3A1067) прямо от лапок лисички до самого низа панели */}
      <div className="relative z-10 hidden shrink-0 space-y-2.5 bg-gradient-to-b from-[#3A1067] via-[#320D5A] to-[#240744] px-5 pb-5 pt-3 lg:block">
        <div
          className={`flex items-center gap-3 rounded-2xl border px-4 py-3 text-sm backdrop-blur-md ${
            connectedRemotes > 0
              ? 'border-orange-400/60 bg-[#230840]/85 text-orange-100 shadow-foxGlow'
              : 'border-purple-200/20 bg-[#1B0533]/65 text-purple-100/85'
          }`}
        >
          <Smartphone className="h-5 w-5 shrink-0 text-amber-400" />
          <div>
            <div className="font-semibold text-white">
              {connectedRemotes > 0
                ? `Телефон на связи (${connectedRemotes})`
                : 'Пульт с телефона'}
            </div>
            <div className="text-xs text-purple-200/80">
              {connectedRemotes > 0
                ? 'Можно выбирать кино с дивана'
                : 'QR-код в разделе «Поиск»'}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 rounded-2xl border border-purple-200/15 bg-[#19042E]/65 px-3.5 py-2 text-xs text-purple-200/80 backdrop-blur-md">
          <span className="truncate">
            {mockMode
              ? 'Демо-каталог • готов к тесту'
              : 'Каталог TMDB • русский язык'}
          </span>
          <button
            type="button"
            data-focusable="true"
            onClick={() => navigate('/settings')}
            title="Настройки, размер шрифта и резервная копия"
            aria-label="Открыть настройки"
            className={`inline-flex shrink-0 items-center gap-1 rounded-xl px-2.5 py-1.5 font-bold transition ${
              isRouteActive('/settings')
                ? 'bg-orange-500 text-slate-950'
                : 'bg-white/10 text-purple-100 hover:bg-orange-500 hover:text-slate-950'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span>Настройки</span>
          </button>
        </div>
      </div>
    </aside>
  );
};
