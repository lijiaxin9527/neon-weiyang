import type { Platform } from './types';
import { createWebPlatform } from './web';
import { createSteamPlatform } from './steam';

/**
 * 选择平台实现：
 * - 在 Electron 外壳里（preload 注入了 window.neonBridge）→ SteamPlatform
 * - 在浏览器里 → WebPlatform
 * 只在这一个地方做判断，业务代码永远只看到 Platform 接口。
 */
export function createPlatform(): Platform {
  if (typeof window !== 'undefined' && window.neonBridge) {
    return createSteamPlatform();
  }
  return createWebPlatform();
}

export type { Platform, SaveStorage, PlatformKind } from './types';
export { createMemoryStorage } from './types';
