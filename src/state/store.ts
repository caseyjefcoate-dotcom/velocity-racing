import { useSyncExternalStore } from 'react';

/** Tiny observable store usable from both React and the game engine. */
export class Store<T extends object> {
  private listeners = new Set<() => void>();
  constructor(private state: T, private persistKey?: string) {
    if (persistKey) {
      try {
        const raw = localStorage.getItem(persistKey);
        if (raw) this.state = { ...state, ...JSON.parse(raw) };
      } catch {
        /* storage unavailable: run with defaults */
      }
    }
  }
  get = (): T => this.state;
  set = (patch: Partial<T> | ((s: T) => Partial<T>)) => {
    const p = typeof patch === 'function' ? patch(this.state) : patch;
    this.state = { ...this.state, ...p };
    if (this.persistKey) {
      try {
        localStorage.setItem(this.persistKey, JSON.stringify(this.state));
      } catch {
        /* ignore */
      }
    }
    this.listeners.forEach((l) => l());
  };
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  };
}

export function useStore<T extends object>(store: Store<T>): T {
  return useSyncExternalStore(store.subscribe, store.get, store.get);
}
