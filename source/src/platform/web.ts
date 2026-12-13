import { createMemoryStorage, type Platform, type SaveStorage } from './types';

/** 网页版：localStorage + 浏览器全屏 API。 */
class WebPlatform implements Platform {
  readonly kind = 'web' as const;
  readonly canQuit = false;
  readonly storage: SaveStorage;

  constructor() {
    this.storage = this.createStorage();
  }

  private createStorage(): SaveStorage {
    try {
      const probe = '__neon_probe__';
      localStorage.setItem(probe, '1');
      localStorage.removeItem(probe);
    } catch {
      return createMemoryStorage();
    }
    return {
      durable: true,
      read(key) {
        try {
          return localStorage.getItem(key);
        } catch {
          return null;
        }
      },
      write(key, value) {
        try {
          localStorage.setItem(key, value);
        } catch (err) {
          console.warn('写入本地存档失败', err);
        }
      },
      remove(key) {
        try {
          localStorage.removeItem(key);
        } catch {
          /* ignore */
        }
      },
    };
  }

  isFullscreen(): boolean {
    return Boolean(document.fullscreenElement);
  }

  setFullscreen(on: boolean): void {
    try {
      if (on && !document.fullscreenElement) {
        void document.documentElement.requestFullscreen?.();
      } else if (!on && document.fullscreenElement) {
        void document.exitFullscreen?.();
      }
    } catch (err) {
      console.warn('切换全屏失败', err);
    }
  }

  unlock(): void {
    /* 网页版没有成就系统 */
  }

  quit(): void {
    window.close();
  }
}

export function createWebPlatform(): Platform {
  return new WebPlatform();
}
