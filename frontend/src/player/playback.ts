import { createEffect, createMemo, createSignal, JSX, onCleanup } from 'solid-js';
import { Media } from '../api';
import { Session } from '../sync';
import { createLocalControls, registerKeyboard } from './localControls';
import { createReadiness } from './readiness';
import { createTracks } from './tracks';
import { createAlternateAudio } from './alternateAudio';
import { createQuality } from './quality';

export interface PlaybackProps {
  session: Session;
  media?: Media;
  choose: () => void;
  onError: (message: string) => void;
  overlay?: JSX.Element;
  fullscreenActions?: JSX.Element;
}

export function createPlayback(props: PlaybackProps) {
  let video!: HTMLVideoElement;
  let frame!: HTMLDivElement;
  const state = () => props.session.state();
  const tracks = createTracks(
    () => state().media_id,
    () => !!props.media?.has_captions,
  );
  const {
    volume,
    volumeAdjustable,
    muted,
    setMuted,
    captions,
    setCaptions,
    full,
    immersive,
    orientation,
    toggleOrientation,
    fullscreen,
    changeVolume,
    applyCaptions,
  } = createLocalControls(
    () => video,
    () => frame,
    props.onError,
    () => !!tracks.audioSource(),
  );
  const alternate = createAlternateAudio(tracks.audioSource, () => video, volume, muted);
  const [position, setPosition] = createSignal(0);
  const [scrub, setScrub] = createSignal<number>();
  const [blocked, setBlocked] = createSignal(false);
  const [activationNeeded, setActivationNeeded] = createSignal(false);
  let loadStarted = performance.now();
  const [countdown, setCountdown] = createSignal(0);
  let loadedMedia: string | null = null;
  let playInFlight = false;
  let hasBeenReady = false;
  let lastEpoch = -1;
  let rateCorrection = false;

  const quality = createQuality(() => state().media_id);
  // Keep the media element's src stable when snapshots update presence or time.
  const source = createMemo(() =>
    state().media_id
      ? '/api/v1/media/' + state().media_id + (quality.useLow() ? '/low' : '/content')
      : undefined,
  );
  const toggle = () => props.session.command({ action: state().intent ? 'pause' : 'play' });
  const { report, clearStall, stalling } = createReadiness(
    props.session,
    () => video,
    source,
    blocked,
    alternate.ready,
  );
  function waiting() {
    report();
  }
  let wasStalling = false;
  function checkStall() {
    const now = stalling();
    if (now && !wasStalling) quality.noteStall();
    wasStalling = now;
  }
  function tryPlay() {
    if (!video.paused || video.ended || playInFlight || blocked()) return;
    playInFlight = true;
    video
      .play()
      .then(() => {
        playInFlight = false;
        if (state().phase !== 'playing' || !props.session.connected()) video.pause();
        report();
      })
      .catch((error) => {
        playInFlight = false;
        if (error.name === 'NotAllowedError') {
          setBlocked(true);
          props.session.ready(false);
        } else if (error.name !== 'AbortError')
          props.onError('Playback could not start. Check the video and try again.');
      });
  }
  function sync() {
    const snapshot = state();
    if (!video) return;
    if (video.readyState >= 3 && !video.seeking) hasBeenReady = true;
    setActivationNeeded(
      !!source() &&
        !hasBeenReady &&
        video.readyState < 3 &&
        !video.seeking &&
        performance.now() - loadStarted > 1800,
    );
    if (!props.session.connected() || !source()) {
      video.pause();
      return;
    }
    if (video.readyState < 1) {
      report();
      return;
    }
    if (loadedMedia !== snapshot.media_id) return;
    const serverNow = props.session.now();
    if (snapshot.phase === 'playing' && serverNow === undefined) {
      video.pause();
      report();
      return;
    }
    const target = props.session.position() / 1000;
    const difference = target - video.currentTime;
    const playing = snapshot.phase === 'playing';
    const delay = playing && serverNow !== undefined ? snapshot.anchor_server_ms - serverNow : 0;
    setCountdown(Math.max(0, delay > 500 ? Math.ceil(delay / 1000) : 0));

    if (!playing || serverNow === undefined || delay > 0 || blocked()) {
      if (!video.paused) video.pause();
      if (!video.seeking && Math.abs(difference) > 0.08) {
        video.currentTime = target;
        report();
      }
      if (video.playbackRate !== snapshot.rate) video.playbackRate = snapshot.rate;
      rateCorrection = false;
    } else if (!video.seeking && !stalling()) {
      if (Math.abs(difference) > 0.5) {
        video.currentTime = target;
      } else {
        if (Math.abs(difference) > 0.08 || (rateCorrection && Math.abs(difference) > 0.04)) {
          rateCorrection = true;
          video.playbackRate = snapshot.rate * Math.min(1.03, Math.max(0.97, 1 + 0.12 * difference));
        } else {
          rateCorrection = false;
          video.playbackRate = snapshot.rate;
        }
        tryPlay();
      }
    }
    report();
    setPosition(props.session.position());
  }
  createEffect(() => {
    const snapshot = state();
    source();
    props.session.connected();
    if (snapshot.epoch !== lastEpoch) {
      lastEpoch = snapshot.epoch;
      loadStarted = performance.now();
      hasBeenReady = false;
      setActivationNeeded(false);
      clearStall();
      setBlocked(false);
      loadedMedia = null;
      setCaptions(false);
      setScrub(undefined);
      setPosition(snapshot.anchor_ms);
      if (video) {
        video.pause();
        // Source selection, including reselecting the same movie, starts a fresh media load.
        video.load();
      }
    }
    sync();
  });
  const timer = window.setInterval(() => {
    sync();
    alternate.sync();
    checkStall();
  }, 150);
  function loaded() {
    loadedMedia = state().media_id;
    applyCaptions();
    sync();
  }
  function seeked() {
    clearStall();
    report();
    sync();
  }
  function unlock() {
    video
      .play()
      .then(() => {
        setBlocked(false);
        setActivationNeeded(false);
        if (state().phase !== 'playing') video.pause();
        clearStall();
        report();
        sync();
      })
      .catch(() => props.onError('Tap play again after the movie loads.'));
  }
  function seek(delta: number) {
    props.session.command({
      action: 'seek',
      position_ms: Math.min(state().duration_ms, Math.max(0, props.session.position() + delta)),
    });
  }
  const visibility = () => {
    if (!document.hidden) {
      clearStall();
      sync();
    }
  };
  registerKeyboard(source, toggle, seek, () => setMuted(!muted()), fullscreen);
  document.addEventListener('visibilitychange', visibility);
  onCleanup(() => {
    window.clearInterval(timer);
    document.removeEventListener('visibilitychange', visibility);
  });

  return {
    videoRef: (element: HTMLVideoElement) => {
      video = element;
    },
    frameRef: (element: HTMLDivElement) => {
      frame = element;
    },
    state,
    source,
    position,
    scrub,
    setScrub,
    volume,
    volumeAdjustable,
    muted,
    setMuted,
    captions,
    setCaptions,
    blocked,
    activationNeeded,
    full,
    immersive,
    orientation,
    toggleOrientation,
    countdown,
    toggle,
    clearStall,
    sync,
    report,
    waiting,
    loaded,
    seeked,
    unlock,
    seek,
    changeVolume,
    fullscreen,
    tracks,
    alternate,
    quality,
  };
}
