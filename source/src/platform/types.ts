/**
 * 平台层：游戏核心只依赖这些接口，不直接碰 localStorage / 浏览器 API。
 * 网页版与 Steam（Electron）版各自实现一份，核心代码零改动。
 */

export type PlatformKind = 'web' | 'steam';

/** 键值存储。网页版是 localStorage，Steam 版是用户目录里的 JSON 文件。 */
export interface SaveStorage {
  /** 该后端是否真的能持久化（false 表示只是内存兜底，刷新即丢） */
  readonly durable: boolean;
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
}

export interface Platform {
  readonly kind: PlatformKind;
  readonly storage: SaveStorage;
  /** 桌面外壳才有的能力 */
  isFullscreen(): boolean;
  setFullscreen(on: boolean): void;
  /** Steam 成就；网页版空实现 */
  unlock(achievementId: string): void;
  /** 退出游戏；网页版尝试关标签页 */
  quit(): void;
  /** 是否提供“退出游戏”入口（Steam 版才有意义） */
  readonly canQuit: boolean;
}

/** Electron preload 通过 contextBridge 暴露的桥。网页版没有这个对象。 */
export interface NeonBridge {
  kind: 'steam' | 'desktop';
  storage: {
    read(key: string): string | null;
    write(key: string, value: string): void;
    remove(key: string): void;
  };
  isFullscreen(): boolean;
  setFullscreen(on: boolean): void;
  quit(): void;
  unlock(achievementId: string): void;
}

declare global {
  interface Window {
    neonBridge?: NeonBridge;
  }
}

/** 内存兜底：存储不可用时保证游戏仍能运行，只是关掉就丢。 */
export function createMemoryStorage(): SaveStorage {
  const map = new Map<string, string>();
  return {
    durable: false,
    read: (key) => map.get(key) ?? null,
    write: (key, value) => void map.set(key, value),
    remove: (key) => void map.delete(key),
  };
}
