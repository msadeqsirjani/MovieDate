import { createEffect, createSignal, on, onCleanup } from 'solid-js';

export function createAlternateAudio(
  source: () => string | undefined,
  video: () => HTMLVideoElement,
  volume: () => number,
  muted: () => boolean,
) {
  let audio: HTMLAudioElement | undefined;
  let playing = false;
  let priming = false;
  let loadStarted = performance.now();
  const [blocked, setBlocked] = createSignal(false);
  const [loading, setLoading] = createSignal(false);
  const [activationNeeded, setActivationNeeded] = createSignal(false);
  function ready() {
    return !source() || (!!audio && (atEnd() || (audio.readyState >= 3 && !audio.seeking && !blocked())));
  }
  function atEnd() {
    const movie = video();
    return !!audio && !!movie && Number.isFinite(audio.duration) && movie.currentTime >= audio.duration;
  }
  function sync() {
    const movie = video();
    if (!audio || !movie || !source()) {
      audio?.pause();
      setLoading(false);
      setActivationNeeded(false);
      return;
    }
    audio.muted = muted();
    try {
      audio.volume = volume();
    } catch {
      /* Device buttons set system volume on mobile. */
    }
    if (atEnd()) {
      audio.pause();
      setLoading(false);
      setActivationNeeded(false);
      return;
    }
    setLoading(audio.readyState < 3);
    setActivationNeeded(!priming && audio.readyState < 3 && performance.now() - loadStarted > 1800);
    if (audio.readyState >= 1 && !audio.seeking && Math.abs(audio.currentTime - movie.currentTime) > 0.18)
      audio.currentTime = Math.min(
        movie.currentTime,
        Number.isFinite(audio.duration) ? audio.duration : movie.currentTime,
      );
    if (audio.playbackRate !== movie.playbackRate) audio.playbackRate = movie.playbackRate;
    if (movie.paused || movie.seeking || movie.readyState < 3 || blocked()) {
      if (!priming) audio.pause();
      return;
    }
    if (audio.readyState >= 2 && audio.paused && !playing) {
      playing = true;
      audio
        .play()
        .catch((error) => {
          if (error.name === 'NotAllowedError') setBlocked(true);
        })
        .finally(() => {
          playing = false;
        });
    }
  }
  function unlock() {
    if (!audio || priming) return;
    const selected = source();
    priming = true;
    setActivationNeeded(false);
    void audio
      .play()
      .then(() => {
        if (source() !== selected) return;
        priming = false;
        setBlocked(false);
        sync();
      })
      .catch(() => {
        if (source() !== selected) return;
        priming = false;
        setBlocked(true);
      });
  }
  createEffect(
    on(source, () => {
      setBlocked(false);
      setActivationNeeded(false);
      loadStarted = performance.now();
      priming = false;
      sync();
    }),
  );
  onCleanup(() => audio?.pause());
  return {
    audioRef: (element: HTMLAudioElement) => {
      audio = element;
    },
    ready,
    loading,
    blocked,
    activationNeeded,
    unlock,
    sync,
  };
}
