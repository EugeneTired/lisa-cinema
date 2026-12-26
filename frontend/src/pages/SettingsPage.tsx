import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  HardDrive,
  Loader2,
  Moon,
  RefreshCw,
  Settings,
  Trash2,
  Type,
  Upload,
  XCircle,
} from 'lucide-react';
import { api } from '../api/client';
import { SystemDiagnostics, UiScale, UserDataState, UserSettings } from '../types';

interface Props {
  userState: UserDataState;
  onUpdateSettings: (patch: Partial<UserSettings>) => void;
  onImportState: (state: UserDataState) => void;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 Б';
  if (bytes < 1024) return `${bytes} Б`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} КБ`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} МБ`;
}

const SCALE_OPTIONS: Array<{ id: UiScale; label: string; hint: string }> = [
  { id: 'normal', label: 'Обычный', hint: 'Стандартный 10-foot размер' },
  { id: 'large', label: 'Крупный', hint: 'Удобнее читать с дивана' },
  { id: 'xlarge', label: 'Очень крупный', hint: 'Максимально крупный текст' },
];

export const SettingsPage: React.FC<Props> = ({
  userState,
  onUpdateSettings,
  onImportState,
}) => {
  const [diag, setDiag] = useState<SystemDiagnostics | null>(null);
  const [loading, setLoading] = useState(true);
  const [pinging, setPinging] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const uiScale: UiScale = userState.settings?.uiScale || 'normal';
  const sleepTurnOffDisplay = Boolean(userState.settings?.sleepTurnOffDisplay);

  const loadDiag = useCallback((withPing = false) => {
    if (withPing) setPinging(true);
    else setLoading(true);

    api
      .getSystemDiagnostics(withPing)
      .then(setDiag)
      .catch(() => setStatusMsg('Не удалось получить диагностику сервера'))
      .finally(() => {
        setLoading(false);
        setPinging(false);
      });
  }, []);

  useEffect(() => {
    loadDiag(false);
  }, [loadDiag]);

  const handleClearCache = () => {
    if (clearing) return;
    setClearing(true);
    setStatusMsg(null);
    api
      .clearSystemCache()
      .then((res) => {
        setStatusMsg(
          `Кэш очищен: удалено файлов ${res.removedFiles}, освобождено ${formatBytes(res.freedBytes)}.`
        );
        loadDiag(false);
      })
      .catch(() => setStatusMsg('Ошибка при очистке кэша'))
      .finally(() => setClearing(false));
  };

  const handleImportFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Partial<UserDataState>;
      const res = await api.importUserState(parsed);
      onImportState(res.state);
      setStatusMsg('Резервная копия успешно восстановлена! Избранное и история обновлены.');
      loadDiag(false);
    } catch (err) {
      setStatusMsg(`Не удалось загрузить файл: ${(err as Error).message}`);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-2">
        <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/20 px-4 py-1.5 text-sm font-bold text-orange-300">
          <Settings className="h-4 w-4" />
          Настройки и диагностика
        </div>
        <h1 className="text-3xl font-extrabold text-white lg:text-4xl">
          Удобство экрана, кэш и резервная копия
        </h1>
      </div>

      {statusMsg && (
        <div className="rounded-2xl border border-orange-400/50 bg-orange-500/15 px-5 py-4 text-base font-bold text-orange-100">
          🦊 {statusMsg}
        </div>
      )}

      {/* Размер текста и таймер сна */}
      <section className="space-y-5 rounded-3xl border border-cinema-border bg-cinema-surface p-6">
        <div className="flex items-center gap-3">
          <Type className="h-6 w-6 text-orange-400" />
          <h2 className="text-2xl font-extrabold text-white">Размер шрифта для телевизора</h2>
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          {SCALE_OPTIONS.map((opt) => {
            const active = uiScale === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                data-focusable="true"
                onClick={() => onUpdateSettings({ uiScale: opt.id })}
                className={`rounded-2xl border p-4 text-left transition ${
                  active
                    ? 'border-orange-400 bg-orange-500 text-slate-950 shadow-foxGlow'
                    : 'border-cinema-border bg-cinema-card text-slate-200 hover:border-orange-400/60 hover:bg-cinema-hover'
                }`}
              >
                <div className="text-lg font-extrabold">{opt.label}</div>
                <div
                  className={`mt-1 text-xs font-semibold ${
                    active ? 'text-slate-900/80' : 'text-slate-400'
                  }`}
                >
                  {opt.hint}
                </div>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-cinema-border bg-cinema-card/70 p-4">
          <div className="flex items-start gap-3">
            <Moon className="mt-0.5 h-6 w-6 shrink-0 text-indigo-300" />
            <div>
              <div className="text-base font-extrabold text-white">
                Гасить экран ТВ, когда срабатывает таймер сна
              </div>
              <div className="text-sm text-slate-400">
                Компьютер останется включённым, погаснет только монитор/экран (проснётся от движения мышки)
              </div>
            </div>
          </div>
          <button
            type="button"
            data-focusable="true"
            onClick={() => onUpdateSettings({ sleepTurnOffDisplay: !sleepTurnOffDisplay })}
            className={`rounded-2xl px-5 py-3 text-sm font-extrabold transition ${
              sleepTurnOffDisplay
                ? 'bg-indigo-500 text-white shadow-lg'
                : 'border border-cinema-border bg-cinema-bg text-slate-300 hover:bg-cinema-hover'
            }`}
          >
            {sleepTurnOffDisplay ? 'Включено' : 'Выключено'}
          </button>
        </div>
      </section>

      {/* Резервная копия Избранного и Истории */}
      <section className="space-y-4 rounded-3xl border border-cinema-border bg-cinema-surface p-6">
        <h2 className="text-2xl font-extrabold text-white">
          Резервная копия Избранного и Истории
        </h2>
        <p className="text-base text-slate-300">
          Сейчас сохранено: <b>{userState.favorites.length}</b> в избранном,{' '}
          <b>{userState.watchLater.length}</b> отложено, <b>{userState.history.length}</b> в истории,{' '}
          <b>{userState.recommendations?.length || 0}</b> в «Советую посмотреть».
        </p>

        <div className="flex flex-wrap gap-3">
          <a
            href="/api/user/export"
            download
            data-focusable="true"
            className="inline-flex items-center gap-2.5 rounded-2xl bg-orange-500 px-6 py-3.5 text-base font-extrabold text-slate-950 shadow-foxGlow transition hover:bg-orange-400"
          >
            <Download className="h-5 w-5" />
            Скачать резервную копию (.json)
          </a>

          <button
            type="button"
            data-focusable="true"
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-2.5 rounded-2xl border border-cinema-border bg-cinema-card px-6 py-3.5 text-base font-bold text-white transition hover:border-orange-400 hover:bg-cinema-hover"
          >
            <Upload className="h-5 w-5 text-orange-400" />
            Восстановить из файла
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            onChange={handleImportFile}
            className="hidden"
          />
        </div>
      </section>

      {/* Статус источников и кэш */}
      <section className="space-y-5 rounded-3xl border border-cinema-border bg-cinema-surface p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Activity className="h-6 w-6 text-orange-400" />
            <h2 className="text-2xl font-extrabold text-white">Состояние источников и кэш</h2>
          </div>

          <button
            type="button"
            data-focusable="true"
            disabled={pinging}
            onClick={() => loadDiag(true)}
            className="inline-flex items-center gap-2 rounded-2xl border border-orange-500/40 bg-orange-500/15 px-5 py-2.5 text-sm font-extrabold text-orange-200 transition hover:bg-orange-500 hover:text-slate-950 disabled:opacity-60"
          >
            {pinging ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            Проверить связь сейчас
          </button>
        </div>

        {loading || !diag ? (
          <div className="h-32 animate-pulse rounded-2xl bg-cinema-card" />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-2xl border border-cinema-border bg-cinema-card p-4">
                <div className="text-xs font-bold uppercase text-slate-400">TMDB каталог</div>
                <div className="mt-1.5 flex items-center gap-2 text-base font-extrabold text-white">
                  {diag.keys.tmdb ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                  ) : (
                    <XCircle className="h-5 w-5 text-amber-400" />
                  )}
                  {diag.keys.tmdb ? 'Ключ задан' : 'Демо-режим'}
                </div>
                {diag.checks?.tmdb && (
                  <div className="mt-1 text-xs text-slate-400">
                    {diag.checks.tmdb.ok
                      ? `Отвечает (${diag.checks.tmdb.latencyMs} мс)`
                      : 'Не отвечает'}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-cinema-border bg-cinema-card p-4">
                <div className="text-xs font-bold uppercase text-slate-400">Кинопоиск API</div>
                <div className="mt-1.5 flex items-center gap-2 text-base font-extrabold text-white">
                  {diag.keys.kinopoisk ? (
                    <CheckCircle2 className="h-5 w-5 text-emerald-400" />
                  ) : (
                    <XCircle className="h-5 w-5 text-slate-500" />
                  )}
                  {diag.keys.kinopoisk ? 'Подключён' : 'Не задан'}
                </div>
                {diag.checks?.kinobox && (
                  <div className="mt-1 text-xs text-slate-400">
                    Kinobox: {diag.checks.kinobox.ok ? `OK (${diag.checks.kinobox.latencyMs} мс)` : 'недоступен'}
                  </div>
                )}
              </div>

              <div className="rounded-2xl border border-cinema-border bg-cinema-card p-4">
                <div className="text-xs font-bold uppercase text-slate-400">Сеть и пульт</div>
                <div className="mt-1.5 font-mono text-sm font-bold text-orange-300">
                  {diag.network.lanIp}:{diag.network.port}
                </div>
                <div className="mt-1 text-xs text-slate-400">
                  ТВ: {diag.network.connectedTvs} • Пультов: {diag.network.connectedRemotes}
                </div>
              </div>

              <div className="rounded-2xl border border-cinema-border bg-cinema-card p-4">
                <div className="text-xs font-bold uppercase text-slate-400">Домашняя папка</div>
                <div className="mt-1.5 flex items-center gap-2 text-base font-extrabold text-white">
                  <HardDrive className="h-5 w-5 text-emerald-400" />
                  Файлов: {diag.localLibrary.itemsCount}
                </div>
                <div className="mt-1 truncate text-xs text-slate-400" title={diag.localLibrary.dir}>
                  {diag.localLibrary.dir}
                </div>
              </div>
            </div>

            {diag.parsers.length > 0 && (
              <div className="rounded-2xl border border-cinema-border bg-cinema-card/70 p-4">
                <div className="mb-2 text-xs font-bold uppercase text-slate-400">
                  Включённые сайты-парсеры ({diag.parsers.length})
                </div>
                <div className="flex flex-wrap gap-2">
                  {diag.parsers.map((p) => {
                    const ping = diag.checks?.parsers?.find((c) => c.id === p.id);
                    return (
                      <span
                        key={p.id}
                        className="inline-flex items-center gap-2 rounded-xl border border-cinema-border bg-cinema-bg px-3 py-1.5 text-sm font-semibold text-slate-200"
                      >
                        {ping ? (
                          ping.ok ? (
                            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
                          ) : (
                            <XCircle className="h-4 w-4 text-rose-400" />
                          )
                        ) : null}
                        {p.name}
                        {ping && ping.ok ? (
                          <span className="text-xs text-slate-400">{ping.latencyMs} мс</span>
                        ) : null}
                      </span>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-cinema-border bg-cinema-card/70 p-4">
              <div>
                <div className="text-base font-extrabold text-white">
                  Кэш постеров и каталога: {formatBytes(diag.cache.totalBytes)}
                </div>
                <div className="text-xs text-slate-400">
                  Постеров: {diag.cache.imageFiles} ({formatBytes(diag.cache.imageBytes)}) • API-ответов:{' '}
                  {diag.cache.apiFiles} ({formatBytes(diag.cache.apiBytes)})
                </div>
              </div>

              <button
                type="button"
                data-focusable="true"
                disabled={clearing}
                onClick={handleClearCache}
                className="inline-flex items-center gap-2 rounded-2xl border border-rose-500/40 bg-rose-500/15 px-5 py-3 text-sm font-extrabold text-rose-200 transition hover:bg-rose-500 hover:text-white disabled:opacity-60"
              >
                {clearing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                Очистить кэш
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
};
