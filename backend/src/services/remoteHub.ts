import { Server as HttpServer } from 'http';
import { WebSocket, WebSocketServer } from 'ws';
import { RemoteCommand, RemotePlayerState, UserDataState } from '../types';

type ClientRole = 'tv' | 'remote';

interface ClientMeta {
  ws: WebSocket;
  role: ClientRole;
  deviceName?: string;
  isAlive: boolean;
}

const EMPTY_PLAYER_STATE: RemotePlayerState = {
  active: false,
  isPlaying: false,
  isFullscreen: false,
  currentTime: 0,
  duration: 0,
  canSeek: false,
  qualities: [],
  sources: [],
};

class RemoteHub {
  private wss: WebSocketServer | null = null;
  private heartbeatTimer: NodeJS.Timeout | null = null;
  private clients = new Map<WebSocket, ClientMeta>();
  private lastTvState: { path: string; title?: string } = { path: '/' };
  private lastPlayerState: RemotePlayerState = { ...EMPTY_PLAYER_STATE };

  attach(server: HttpServer): void {
    this.wss = new WebSocketServer({ server, path: '/ws' });

    // Периодическая проверка живых соединений, чтобы заснувшие телефоны не висели «призраками»
    this.heartbeatTimer = setInterval(() => {
      for (const [ws, meta] of this.clients.entries()) {
        if (!meta.isAlive) {
          this.clients.delete(ws);
          ws.terminate();
          continue;
        }
        meta.isAlive = false;
        if (ws.readyState === WebSocket.OPEN) {
          ws.ping();
        }
      }
      this.broadcastPresence();
    }, 25_000);
    this.heartbeatTimer.unref();

    this.wss.on('close', () => {
      if (this.heartbeatTimer) {
        clearInterval(this.heartbeatTimer);
        this.heartbeatTimer = null;
      }
    });

    this.wss.on('connection', (ws) => {
      const meta: ClientMeta = { ws, role: 'tv', isAlive: true };
      this.clients.set(ws, meta);

      ws.on('pong', () => {
        meta.isAlive = true;
      });

      ws.on('message', (raw) => {
        meta.isAlive = true;
        try {
          const msg = JSON.parse(raw.toString()) as
            | { type: 'REGISTER'; role: ClientRole; deviceName?: string }
            | RemoteCommand;

          if (msg.type === 'REGISTER') {
            meta.role = msg.role === 'remote' ? 'remote' : 'tv';
            meta.deviceName = msg.deviceName;
            this.broadcastPresence();
            if (meta.role === 'remote') {
              this.sendJson(ws, { type: 'TV_STATE', ...this.lastTvState });
              this.sendJson(ws, { type: 'PLAYER_STATE', state: this.lastPlayerState });
            }
            return;
          }

          if (msg.type === 'TV_STATE') {
            this.lastTvState = { path: msg.path, title: msg.title };
            this.broadcastToRole('remote', msg);
            return;
          }

          if (msg.type === 'PLAYER_STATE') {
            this.lastPlayerState = msg.state;
            this.broadcastToRole('remote', msg);
            return;
          }

          // Команды от мобильного пульта доставляются на все экраны ТВ
          if (
            msg.type === 'OPEN_MEDIA' ||
            msg.type === 'SEARCH' ||
            msg.type === 'NAVIGATE' ||
            msg.type === 'PLAYER_CONTROL'
          ) {
            this.broadcastToRole('tv', msg);
          }
        } catch {
          // Игнорируем некорректный JSON от клиента
        }
      });

      ws.on('close', () => {
        this.clients.delete(ws);
        if (
          this.getCounts().connectedTvs === 0 &&
          (this.lastPlayerState.active || this.lastPlayerState.onDetailsPage)
        ) {
          this.lastPlayerState = { ...EMPTY_PLAYER_STATE };
          this.broadcastToRole('remote', { type: 'PLAYER_STATE', state: this.lastPlayerState });
        }
        this.broadcastPresence();
      });

      this.broadcastPresence();
    });
  }

  private sendJson(ws: WebSocket, payload: unknown): void {
    if (ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(payload));
    }
  }

  dispatchToTvs(payload: RemoteCommand): void {
    this.broadcastToRole('tv', payload);
  }

  broadcastUserState(state: UserDataState): void {
    const msg: RemoteCommand = { type: 'USER_STATE_UPDATED', state };
    for (const client of this.clients.values()) {
      this.sendJson(client.ws, msg);
    }
  }

  close(): void {
    if (this.heartbeatTimer) {
      clearInterval(this.heartbeatTimer);
      this.heartbeatTimer = null;
    }
    for (const client of this.clients.values()) {
      try {
        client.ws.terminate();
      } catch {
        // Игнорируем ошибку закрытия
      }
    }
    this.clients.clear();
    this.wss?.close();
    this.wss = null;
  }

  private broadcastToRole(role: ClientRole, payload: unknown): void {
    for (const client of this.clients.values()) {
      if (client.role === role) {
        this.sendJson(client.ws, payload);
      }
    }
  }

  private broadcastPresence(): void {
    const counts = this.getCounts();
    const msg = { type: 'PRESENCE', ...counts };
    for (const client of this.clients.values()) {
      this.sendJson(client.ws, msg);
    }
  }

  getCounts(): { connectedTvs: number; connectedRemotes: number } {
    let connectedTvs = 0;
    let connectedRemotes = 0;
    for (const client of this.clients.values()) {
      if (client.ws.readyState !== WebSocket.OPEN) continue;
      if (client.role === 'remote') connectedRemotes += 1;
      else connectedTvs += 1;
    }
    return { connectedTvs, connectedRemotes };
  }
}

export const remoteHub = new RemoteHub();
