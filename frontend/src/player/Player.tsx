import { Show, createSignal, onCleanup } from 'solid-js';
import { Film, Play } from 'lucide-solid';
import { createPlayback, PlaybackProps } from './playback';
import { Controls } from './Controls';

export function Player(props: PlaybackProps) {
  const {
    videoRef,
    frameRef,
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
  } = createPlayback(props);
  const waitingFor = () =>
    state()
      .participants.filter((participant) => !participant.ready)
      .map((participant) => participant.name)
      .join(' and ');
  const [controlsVisible, setControlsVisible] = createSignal(true);
  let hideTimer: number | undefined;
  function revealControls() {
    setControlsVisible(true);
    window.clearTimeout(hideTimer);
    hideTimer = window.setTimeout(() => setControlsVisible(false), 3000);
  }
  onCleanup(() => window.clearTimeout(hideTimer));
  revealControls();
  return (
    <div
      class="player-shell"
      ref={frameRef}
      data-orientation={immersive() ? orientation() : undefined}
      classList={{
        'is-playing': state().phase === 'playing',
        'controls-visible': controlsVisible(),
        immersive: immersive(),
      }}
      onPointerMove={revealControls}
      onPointerDown={revealControls}
      onFocusIn={revealControls}
    >
      <div class="screen" classList={{ 'has-video': !!source() }}>
        <video
          ref={videoRef}
          src={source()}
          preload="auto"
          playsinline
          onClick={() => {
            revealControls();
            if (matchMedia('(hover: hover)').matches && source() && !blocked()) toggle();
          }}
          onLoadedMetadata={loaded}
          onCanPlay={() => {
            clearStall();
            loaded();
            report();
          }}
          onSeeked={seeked}
          onWaiting={waiting}
          onStalled={waiting}
          onSeeking={waiting}
          onError={() => {
            if (source()) {
              props.session.ready(false);
              props.onError('This video could not be loaded.');
            }
          }}
          onEnded={() => {
            /* The authoritative clock ends the screening. */
          }}
        >
          <Show when={tracks.subtitleSource()} keyed>
            {(src) => (
              <track
                kind="subtitles"
                label={tracks.selectedSubtitle()?.label || 'Subtitles'}
                srclang={tracks.selectedSubtitle()?.language || 'und'}
                src={src}
                ref={(element) => {
                  element.track.mode = captions() ? 'showing' : 'disabled';
                }}
              />
            )}
          </Show>
        </video>
        <audio
          ref={alternate.audioRef}
          src={tracks.audioSource()}
          preload="auto"
          onCanPlay={() => {
            alternate.sync();
            report();
          }}
          onWaiting={report}
          onError={() => {
            if (tracks.audioSource()) {
              tracks.setAudioId('');
              props.onError('The selected audio track could not be loaded.');
            }
          }}
        />
        <Show when={!source()}>
          <div class="empty-screen">
            <h2>Choose a movie</h2>
            <p class="muted">Pick something from the library. Playback starts in sync for both of you.</p>
            <button
              class="button primary adaptive-icon"
              aria-label="Choose a movie"
              title="Open library"
              onClick={props.choose}
            >
              <Film size={22} /> <span class="action-label">Open library</span>
            </button>
          </div>
        </Show>
        <Show when={source() && (blocked() || activationNeeded())}>
          <div class="player-notice">
            <p>
              {blocked()
                ? 'Tap to allow playback on this device.'
                : 'Tap to prepare playback on this device.'}
            </p>
            <button class="button primary" onClick={unlock}>
              <Play size={17} /> Enable playback
            </button>
          </div>
        </Show>
        <Show
          when={
            source() &&
            (alternate.blocked() || alternate.activationNeeded()) &&
            !blocked() &&
            !activationNeeded()
          }
        >
          <div class="player-notice">
            <p>Enable selected audio</p>
            <button class="button primary" onClick={alternate.unlock}>
              Enable audio
            </button>
          </div>
        </Show>
        <Show when={source() && !blocked() && countdown() > 0}>
          <div class="countdown">
            <span>{countdown()}</span>
            <small>Starting together</small>
          </div>
        </Show>
        <Show
          when={
            source() &&
            !blocked() &&
            !activationNeeded() &&
            countdown() === 0 &&
            !alternate.blocked() &&
            (!props.session.connected() ||
              alternate.loading() ||
              state().phase === 'buffering' ||
              state().phase === 'loading')
          }
        >
          <div class="screen-status">
            <span class="pulse-dot" />
            {!props.session.connected()
              ? 'Reconnecting…'
              : alternate.loading()
                ? 'Preparing audio…'
                : state().phase === 'loading' &&
                    !state().participants.some((participant) => participant.ready)
                  ? 'Preparing playback…'
                  : state().participants.length < 2
                    ? 'Waiting for your partner'
                    : waitingFor()
                      ? `Waiting for ${waitingFor()} to buffer…`
                      : 'Buffering together…'}
            <Show
              when={
                props.session.connected() &&
                (state().phase === 'loading' || state().phase === 'buffering') &&
                state().pause_on_buffer &&
                state().participants.length < 2
              }
            >
              <button
                class="text-button"
                onClick={() => {
                  props.session.command({ action: 'buffer_policy', pause: false });
                  if (!state().intent) props.session.command({ action: 'play' });
                }}
              >
                Play alone
              </button>
            </Show>
          </div>
        </Show>
        <Show when={source() && state().phase === 'ended'}>
          <div class="screen-status">Screening ended · Progress saved</div>
        </Show>
      </div>
      {props.overlay}
      <Show when={source()}>
        <Controls
          extra={full() ? props.fullscreenActions : undefined}
          quality={quality}
          session={props.session}
          source={source}
          position={position}
          scrub={scrub}
          setScrub={setScrub}
          seek={seek}
          toggle={toggle}
          volume={volume}
          volumeAdjustable={volumeAdjustable}
          muted={muted}
          setMuted={setMuted}
          changeVolume={changeVolume}
          captions={captions}
          setCaptions={setCaptions}
          tracks={tracks}
          full={full}
          immersive={immersive}
          orientation={orientation}
          toggleOrientation={toggleOrientation}
          fullscreen={fullscreen}
        />
      </Show>
    </div>
  );
}
