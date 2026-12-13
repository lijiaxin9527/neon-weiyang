import type { Platform, SaveStorage } from './types';

/**
 * Steam（Electron）版：所有能力由 preload 通过 contextBridge 注入。
 * 存档写在应用用户目录（Steam Cloud 可同步该目录），不再用 localStorage。
 */
class SteamPlatform implements Platform {
  readonly kind = 'steam' as const;
  readonly canQuit = true;
  readonly storage: SaveStorage;

  constructor() {
    const bridge = window.neonBridge!;
    this.storage = {
      durable: true,
      read: (key) => {
        try {
          return bridge.storage.read(key);
        } catch {
          return null;
        }
      },
      write: (key, value) => {
        try {
          bridge.storage.write(key, value);
        } catch (err) {
          console.warn('写入存档失败', err);
        }
      },
      remove: (key) => {
        try {
          bridge.storage.remove(key);
        } catch {
          /* ignore */
        }
      },
    };
  }

  isFullscreen(): boolean {
    return window.neonBridge?.isFullscreen() ?? false;
  }

  setFullscreen(on: boolean): void {
    window.neonBridge?.setFullscreen(on);
  }

  unlock(achievementId: string): void {
    window.neonBridge?.unlock(achievementId);
  }

  quit(): void {
    window.neonBridge?.quit();
  }
}

export function createSteamPlatform(): Platform {
  return new SteamPlatform();
}
