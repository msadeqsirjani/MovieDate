import { createSignal, on, createEffect, onCleanup } from 'solid-js';

export const STORYBOARD_COLUMNS = 10;
export const STORYBOARD_TILES = 100;

/** Background position for the storyboard tile at a given time. */
export function tileFor(
  positionMs: number,
  durationMs: number,
  tiles = STORYBOARD_TILES,
  columns = STORYBOARD_COLUMNS,
) {
  const ratio = durationMs > 0 ? Math.min(1, Math.max(0, positionMs / durationMs)) : 0;
  const index = Math.min(tiles - 1, Math.floor(ratio * tiles));
  const rows = Math.ceil(tiles / columns);
  const column = index % columns;
  const row = Math.floor(index / columns);
  return {
    index,
    x: columns > 1 ? (column / (columns - 1)) * 100 : 0,
    y: rows > 1 ? (row / (rows - 1)) * 100 : 0,
  };
}

/** Lazily loads the storyboard sprite; the server prepares it on first request. */
export function createStoryboard(mediaId: () => string | null | undefined) {
  const [url, setUrl] = createSignal<string>();
  let requested = false;
  let attempts = 0;
  let retry: number | undefined;
  createEffect(
    on(mediaId, () => {
      requested = false;
      attempts = 0;
      setUrl(undefined);
      window.clearTimeout(retry);
    }),
  );
  onCleanup(() => window.clearTimeout(retry));
  async function load() {
    const id = mediaId();
    if (!id) return;
    try {
      const response = await fetch(`/api/v1/media/${id}/storyboard`, { credentials: 'same-origin' });
      if (mediaId() !== id) return;
      if (response.status === 200) {
        setUrl(URL.createObjectURL(await response.blob()));
      } else if (response.status === 202 && ++attempts < 40) {
        retry = window.setTimeout(load, 6000);
      }
    } catch {
      /* Previews are optional. */
    }
  }
  function request() {
    if (requested || !mediaId()) return;
    requested = true;
    void load();
  }
  return { url, request };
}
