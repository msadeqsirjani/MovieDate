import { createEffect, createMemo, createSignal, onCleanup } from 'solid-js';
import { api, MediaTrack } from '../api';

export function trackLabel(track: MediaTrack) {
  if (!track.language || track.language === 'und') return track.label;
  try {
    const language = new Intl.DisplayNames(['en'], { type: 'language' }).of(track.language);
    return language && language !== track.label ? `${track.label} · ${language}` : track.label;
  } catch {
    return `${track.label} · ${track.language}`;
  }
}
export function createTracks(mediaId: () => string | null, hasLegacy: () => boolean) {
  const [tracks, setTracks] = createSignal<MediaTrack[]>([]);
  const [subtitleId, setSubtitleId] = createSignal('');
  const [audioId, setAudioId] = createSignal('');
  let current: string | null = null;
  let refreshing = false;
  let disposed = false;
  async function refresh() {
    const id = mediaId();
    if (!id || refreshing || disposed) return;
    refreshing = true;
    try {
      const list = await api<MediaTrack[]>(`/media/${id}/tracks`);
      if (current === id) setTracks(list);
    } catch {
      /* Primary audio and legacy subtitles remain available. */
    } finally {
      refreshing = false;
      if (!disposed && mediaId() && current !== id) void refresh();
    }
  }
  createEffect(() => {
    const id = mediaId();
    if (id !== current) {
      current = id;
      setTracks([]);
      setSubtitleId('');
      setAudioId('');
      void refresh();
    }
  });
  const subtitles = createMemo(() => {
    const list = tracks().filter((track) => track.kind === 'subtitles');
    if (!list.length && hasLegacy() && mediaId())
      return [
        {
          id: 'original-subtitles',
          kind: 'subtitles',
          label: 'Original subtitles',
          language: 'und',
          src: `/api/v1/media/${mediaId()}/captions`,
          uploaded: false,
        } as MediaTrack,
      ];
    return list;
  });
  const audioTracks = createMemo(() => tracks().filter((track) => track.kind === 'audio'));
  const selectedSubtitle = createMemo(
    () => subtitles().find((track) => track.id === subtitleId()) || subtitles()[0],
  );
  const selectedAudio = createMemo(() => audioTracks().find((track) => track.id === audioId()));
  const subtitleSource = createMemo(() => selectedSubtitle()?.src);
  const audioSource = createMemo(() => selectedAudio()?.src);
  const updated = () => void refresh();
  window.addEventListener('moviedate-tracks', updated);
  const timer = window.setInterval(refresh, 10000);
  onCleanup(() => {
    disposed = true;
    window.removeEventListener('moviedate-tracks', updated);
    window.clearInterval(timer);
    current = null;
  });
  return {
    subtitles,
    audioTracks,
    selectedSubtitle,
    selectedAudio,
    subtitleSource,
    audioSource,
    setSubtitleId,
    setAudioId,
    refresh,
  };
}
