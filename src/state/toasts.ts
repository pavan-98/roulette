import { createStore } from './store';

export interface Toast {
  id: number;
  kind: 'info' | 'success' | 'error';
  text: string;
}

export const toasts = createStore<Toast[]>([]);
let nextId = 1;

export function toast(text: string, kind: Toast['kind'] = 'info', ms = 2800) {
  const id = nextId++;
  // collapse duplicates that arrive together
  if (toasts.get().some((t) => t.text === text)) return;
  toasts.set([...toasts.get().slice(-3), { id, kind, text }]);
  setTimeout(() => toasts.set(toasts.get().filter((t) => t.id !== id)), ms);
}
