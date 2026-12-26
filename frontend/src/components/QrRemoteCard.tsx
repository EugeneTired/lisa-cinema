import React, { useEffect, useState } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import { Smartphone, Wifi } from 'lucide-react';
import { api } from '../api/client';
import { RemoteInfo } from '../types';

interface Props {
  connectedRemotes: number;
}

export const QrRemoteCard: React.FC<Props> = ({ connectedRemotes }) => {
  const [info, setInfo] = useState<RemoteInfo | null>(null);

  useEffect(() => {
    api
      .getRemoteInfo()
      .then(setInfo)
      .catch(() => {
        setInfo({
          ip: window.location.hostname,
          port: Number(window.location.port || 3456),
          remoteUrl: `${window.location.origin}/remote`,
          tvUrl: window.location.origin,
          mockMode: true,
          connectedTvs: 1,
          connectedRemotes: 0,
        });
      });
  }, []);

  const remoteUrl = info?.remoteUrl || `${window.location.origin}/remote`;

  return (
    <div className="rounded-3xl border border-orange-500/35 bg-gradient-to-br from-cinema-card via-cinema-surface to-orange-950/20 p-5 shadow-lg">
      <div className="flex flex-col items-center gap-5 sm:flex-row lg:flex-col xl:flex-row">
        <div className="shrink-0 rounded-2xl border-4 border-orange-400/80 bg-white p-3 shadow-foxGlow">
          <QRCodeSVG value={remoteUrl} size={148} level="M" />
        </div>

        <div className="space-y-2.5 text-center sm:text-left lg:text-center xl:text-left">
          <div className="inline-flex items-center gap-2 rounded-full bg-orange-500/20 px-3 py-1 text-xs font-bold text-orange-300">
            <Smartphone className="h-4 w-4" />
            Пульт и поиск с телефона
          </div>
          <h3 className="text-xl font-extrabold text-white">
            Набирайте название с телефона
          </h3>
          <p className="text-sm leading-relaxed text-slate-300">
            Наведите камеру телефона на QR-код в домашнем Wi-Fi — и фильм сразу откроется на экране ТВ!
          </p>

          <div className="rounded-xl bg-black/40 px-3 py-2 font-mono text-xs text-orange-300 break-all">
            {remoteUrl}
          </div>

          <div className="flex items-center justify-center gap-2 text-xs font-semibold text-slate-300 sm:justify-start lg:justify-center xl:justify-start">
            <Wifi
              className={`h-4 w-4 ${
                connectedRemotes > 0 ? 'text-emerald-400' : 'text-slate-500'
              }`}
            />
            <span>
              {connectedRemotes > 0
                ? `Подключено телефонов: ${connectedRemotes}`
                : 'Ожидает подключения телефона'}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
};
