import { Router } from 'express';
import { PORT, getLocalLanIp, isMockMode, isPrivateLanAddress } from '../config';
import { HostControlAction, triggerHostAction } from '../services/hostControl';
import { remoteHub } from '../services/remoteHub';
import { RemoteCommand } from '../types';

export const remoteRouter = Router();

remoteRouter.get('/remote/info', (_req, res) => {
  const ip = getLocalLanIp();
  const counts = remoteHub.getCounts();
  res.json({
    ip,
    port: PORT,
    remoteUrl: `http://${ip}:${PORT}/remote`,
    tvUrl: `http://${ip}:${PORT}/`,
    mockMode: isMockMode(),
    ...counts,
  });
});

// Запасной HTTP-канал для команд пульта (если WebSocket на телефоне просыпается после блокировки экрана)
remoteRouter.post('/remote/command', (req, res) => {
  const cmd = req.body as RemoteCommand | undefined;
  if (!cmd || typeof cmd !== 'object' || typeof cmd.type !== 'string') {
    res.status(400).json({ ok: false, error: 'Некорректная команда пульта' });
    return;
  }

  if (
    cmd.type !== 'OPEN_MEDIA' &&
    cmd.type !== 'SEARCH' &&
    cmd.type !== 'NAVIGATE' &&
    cmd.type !== 'PLAYER_CONTROL'
  ) {
    res.status(400).json({ ok: false, error: 'Неподдерживаемый тип команды' });
    return;
  }

  remoteHub.dispatchToTvs(cmd);
  res.json({ ok: true, ...remoteHub.getCounts() });
});

const ALLOWED_HOST_ACTIONS: ReadonlySet<string> = new Set([
  'mediaPlayPause',
  'toggleBrowserFullscreen',
  'volumeUp',
  'volumeDown',
  'volumeMute',
  'turnOffDisplay',
]);

// Локальные хост-действия на ПК-экране (медиа-клавиша Play/Pause, системная громкость и F11 для окна браузера)
remoteRouter.post('/remote/host-action', async (req, res) => {
  const clientIp = req.socket.remoteAddress || req.ip;
  if (!isPrivateLanAddress(clientIp)) {
    res.status(403).json({ ok: false, error: 'Доступно только из локальной сети' });
    return;
  }

  const action = (req.body as { action?: string } | undefined)?.action;
  if (!action || !ALLOWED_HOST_ACTIONS.has(action)) {
    res.status(400).json({ ok: false, error: 'Неизвестное действие' });
    return;
  }

  const triggered = await triggerHostAction(action as HostControlAction);
  res.json({ ok: triggered });
});
