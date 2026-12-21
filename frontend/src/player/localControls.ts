import { createEffect, createSignal, onCleanup } from 'solid-js';
import { createFullscreen } from './fullscreen';

export function createLocalControls(
  videoElement: () => HTMLVideoElement,
  frameElement: () => HTMLDivElement,
  onError: (message: string) => void,
  alternateAudio: () => boolean,
) {
  const [volume, setVolume] = createSignal(Number(localStorage.getItem('moviedate-volume') ?? '.8'));
  const [volumeAdjustable, setVolumeAdjustable] = createSignal(true);
  const [muted, setMuted] = createSignal(false);
  const [captions, setCaptions] = createSignal(false);
  const fullscreen = createFullscreen(frameElement, onError);
  createEffect(() => {
    const video = videoElement();
    if (video) {
      const target = Math.min(1, Math.max(0, volume()));
      try {
        video.volume = target;
        setVolumeAdjustable(Math.abs(video.volume - target) < 0.01);
      } catch {
        setVolumeAdjustable(false);
      }
      video.muted = muted() || alternateAudio();
    }
  });
  createEffect(() => {
    const enabled = captions();
    const video = videoElement();
    if (video?.textTracks.length) video.textTracks[0].mode = enabled ? 'showing' : 'disabled';
  });
  function changeVolume(value: number) {
    setVolume(value);
    setMuted(false);
    localStorage.setItem('moviedate-volume', String(value));
  }
  function applyCaptions() {
    const video = videoElement();
    if (video.textTracks.length) video.textTracks[0].mode = captions() ? 'showing' : 'disabled';
  }
  return {
    volume,
    volumeAdjustable,
    muted,
    setMuted,
    captions,
    setCaptions,
    ...fullscreen,
    changeVolume,
    applyCaptions,
  };
}

export function registerKeyboard(
  source: () => string | undefined,
  toggle: () => void,
  seek: (delta: number) => void,
  mute: () => void,
  fullscreen: () => Promise<void>,
) {
  const keyboard = (event: KeyboardEvent) => {
    if (
      !source() ||
      !!document.querySelector('[aria-modal="true"]') ||
      event.target instanceof HTMLInputElement ||
      event.target instanceof HTMLTextAreaElement ||
      event.target instanceof HTMLSelectElement ||
      event.target instanceof HTMLButtonElement ||
      event.ctrlKey ||
      event.metaKey
    )
      return;
    if (event.key === ' ') {
      event.preventDefault();
      toggle();
    } else if (event.key === 'ArrowLeft') {
      event.preventDefault();
      if (!event.repeat) seek(-10000);
    } else if (event.key === 'ArrowRight') {
      event.preventDefault();
      if (!event.repeat) seek(10000);
    } else if (event.key.toLowerCase() === 'm') mute();
    else if (event.key.toLowerCase() === 'f') void fullscreen();
  };
  window.addEventListener('keydown', keyboard);
  onCleanup(() => window.removeEventListener('keydown', keyboard));
}
