import { createEffect, createSignal, on, onCleanup } from 'solid-js';
import { api } from '../api';

export type QualityMode = 'auto' | 'high' | 'low';
export type LowStatus = 'none' | 'preparing' | 'ready' | 'unavailable';
const key = 'moviedate-quality';

/** Auto mode switches to the data saver copy after repeated stalls within a minute. */
export function shouldDowngrade(stalls: number[], now: number, windowMs = 60000, threshold = 2) {
  return stalls.filter((time) => now - time <= windowMs).length >= threshold;
}

export function createQuality(mediaId: () => string | null | undefined) {
  const saved = localStorage.getItem(key);
  const [mode, setModeSignal] = createSignal<QualityMode>(
    saved === 'high' || saved === 'low' ? saved : 'auto',
  );
  const [status, setStatus] = createSignal<LowStatus>('none');
  const [autoLow, setAutoLow] = createSignal(false);
  let stalls: number[] = [];
  let poll: number | undefined;

  async function refresh(start = false) {
    const id = mediaId();
    if (!id) return;
    try {
      const result = await api<{ low: LowStatus }>(`/media/${id}/quality`, start ? 'POST' : 'GET');
      if (mediaId() !== id) return;
      setStatus(result.low);
      window.clearTimeout(poll);
      if (result.low === 'preparing') poll = window.setTimeout(() => void refresh(), 5000);
    } catch {
      setStatus('unavailable');
    }
  }
  createEffect(
    on(mediaId, () => {
      stalls = [];
      setAutoLow(false);
      setStatus('none');
      window.clearTimeout(poll);
      void refresh(mode() === 'low');
    }),
  );
  onCleanup(() => window.clearTimeout(poll));

  function setMode(value: QualityMode) {
    setModeSignal(value);
    localStorage.setItem(key, value);
    if (value !== 'auto') setAutoLow(false);
    if (value === 'low' && status() === 'none') void refresh(true);
  }
  function noteStall() {
    if (mode() !== 'auto' || autoLow()) return;
    const now = Date.now();
    stalls = [...stalls.filter((time) => now - time <= 60000), now];
    if (!shouldDowngrade(stalls, now)) return;
    setAutoLow(true);
    if (status() === 'none') void refresh(true);
  }
  const useLow = () => status() === 'ready' && (mode() === 'low' || (mode() === 'auto' && autoLow()));
  return { mode, setMode, status, useLow, noteStall, autoLow };
}
export type Quality = ReturnType<typeof createQuality>;
