import { createSignal, JSX, Show } from 'solid-js';
import {
  Maximize,
  Minimize,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  Smartphone,
  Volume2,
  VolumeX,
} from 'lucide-solid';
import { time } from '../api';
import { Session } from '../sync';
import { TrackPicker } from './TrackPicker';
import { Quality } from './quality';
import { PlaybackMenu } from './PlaybackMenu';
import { createStoryboard, tileFor } from './storyboard';
import { createTracks } from './tracks';

export function Controls(props: {
  session: Session;
  source: () => string | undefined;
  position: () => number;
  scrub: () => number | undefined;
  setScrub: (v: number | undefined) => void;
  seek: (delta: number) => void;
  toggle: () => void;
  volume: () => number;
  volumeAdjustable: () => boolean;
  muted: () => boolean;
  setMuted: (v: boolean) => void;
  changeVolume: (value: number) => void;
  captions: () => boolean;
  setCaptions: (v: boolean) => void;
  tracks: ReturnType<typeof createTracks>;
  full: () => boolean;
  immersive: () => boolean;
  orientation: () => 'landscape' | 'portrait';
  toggleOrientation: () => void;
  fullscreen: () => Promise<void>;
  extra?: JSX.Element;
  quality: Quality;
}) {
  const storyboard = createStoryboard(() => props.session.state().media_id);
  const [hover, setHover] = createSignal<{ x: number; ms: number }>();
  function preview(event: PointerEvent, element: HTMLInputElement) {
    const rect = element.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / Math.max(1, rect.width)));
    storyboard.request();
    setHover({
      x: Math.min(rect.width - 80, Math.max(80, event.clientX - rect.left)),
      ms: ratio * props.session.state().duration_ms,
    });
  }
  const shown = () => {
    const scrub = props.scrub();
    if (scrub !== undefined) {
      const track = document.querySelector<HTMLInputElement>('.timeline input[type=range]');
      const width = track?.getBoundingClientRect().width ?? 0;
      const ratio = scrub / Math.max(1, props.session.state().duration_ms);
      return { x: Math.min(width - 80, Math.max(80, ratio * width)), ms: scrub };
    }
    return hover();
  };
  return (
    <div class="player-controls">
      <div class="timeline">
        <span class="clock">{time(props.scrub() ?? props.position())}</span>
        <div class="seek-wrap">
          <Show when={props.source() ? shown() : undefined}>
            {(point) => (
              <div class="seek-preview" style={{ left: `${point().x}px` }} aria-hidden="true">
                <Show when={storyboard.url()}>
                  {(url) => {
                    const tile = () => tileFor(point().ms, props.session.state().duration_ms);
                    return (
                      <span
                        class="seek-thumb"
                        style={{
                          'background-image': `url(${url()})`,
                          'background-position': `${tile().x}% ${tile().y}%`,
                        }}
                      />
                    );
                  }}
                </Show>
                <span class="seek-time">{time(point().ms)}</span>
              </div>
            )}
          </Show>
          <input
            aria-label="Seek"
            type="range"
            min="0"
            max={Math.max(1, props.session.state().duration_ms)}
            step="100"
            value={props.scrub() ?? props.position()}
            disabled={!props.source()}
            style={{
              '--fill': `${((props.scrub() ?? props.position()) / Math.max(1, props.session.state().duration_ms)) * 100}%`,
            }}
            onPointerMove={(event) => preview(event, event.currentTarget)}
            onPointerEnter={(event) => preview(event, event.currentTarget)}
            onPointerLeave={() => setHover(undefined)}
            onInput={(event) => {
              storyboard.request();
              props.setScrub(event.currentTarget.valueAsNumber);
            }}
            onChange={(event) => {
              props.session.command({ action: 'seek', position_ms: event.currentTarget.valueAsNumber });
              props.setScrub(undefined);
              setHover(undefined);
            }}
          />
        </div>
        <span class="clock">{time(props.session.state().duration_ms)}</span>
      </div>
      <div class="controls-row">
        <div class="control-group">
          <button
            class="icon-button skip-button"
            title="Back 10 seconds"
            aria-label="Back 10 seconds"
            disabled={!props.source()}
            onClick={() => props.seek(-10000)}
          >
            <RotateCcw size={27} strokeWidth={1.8} />
            <span class="skip-seconds" aria-hidden="true">
              10
            </span>
          </button>
          <button
            class="play-button"
            aria-label={props.session.state().intent ? 'Pause together' : 'Play together'}
            title={props.session.state().intent ? 'Pause together' : 'Play together'}
            disabled={!props.source() || !props.session.connected()}
            onClick={props.toggle}
          >
            <Show when={props.session.state().intent} fallback={<Play size={23} fill="currentColor" />}>
              <Pause size={23} fill="currentColor" />
            </Show>
          </button>
          <button
            class="icon-button skip-button"
            title="Forward 10 seconds"
            aria-label="Forward 10 seconds"
            disabled={!props.source()}
            onClick={() => props.seek(10000)}
          >
            <RotateCw size={27} strokeWidth={1.8} />
            <span class="skip-seconds" aria-hidden="true">
              10
            </span>
          </button>
        </div>
        <Show when={props.extra}>
          <div class="control-group fullscreen-extra">{props.extra}</div>
        </Show>
        <div class="control-group personal">
          <span class="pending-text">{props.session.pending() ? 'Syncing…' : ''}</span>
          <PlaybackMenu
            rate={props.session.state().rate}
            setRate={(rate) => props.session.command({ action: 'rate', rate })}
            quality={props.quality}
            disabled={!props.source()}
          />
          <button
            class="icon-button"
            title={
              props.volumeAdjustable()
                ? 'Mute your audio'
                : 'Mute your audio. Adjust volume with your device buttons.'
            }
            aria-label={props.muted() ? 'Unmute' : 'Mute'}
            onClick={() => props.setMuted(!props.muted())}
          >
            <Show when={!props.muted() && props.volume() > 0} fallback={<VolumeX size={20} />}>
              <Volume2 size={20} />
            </Show>
          </button>
          <Show when={props.volumeAdjustable()}>
            <input
              class="volume-slider"
              type="range"
              min="0"
              max="1"
              step=".01"
              aria-label="Your volume"
              value={props.muted() ? 0 : props.volume()}
              style={{ '--fill': `${(props.muted() ? 0 : props.volume()) * 100}%` }}
              onInput={(event) => props.changeVolume(event.currentTarget.valueAsNumber)}
            />
          </Show>
          <TrackPicker
            kind="subtitles"
            tracks={props.tracks.subtitles()}
            selected={props.tracks.selectedSubtitle()?.id}
            enabled={props.captions()}
            refresh={() => void props.tracks.refresh()}
            choose={(id) => {
              props.tracks.setSubtitleId(id);
              props.setCaptions(!!id);
            }}
          />
          <Show when={props.tracks.audioTracks().length}>
            <TrackPicker
              kind="audio"
              tracks={props.tracks.audioTracks()}
              selected={props.tracks.selectedAudio()?.id}
              enabled={!!props.tracks.selectedAudio()}
              refresh={() => void props.tracks.refresh()}
              choose={props.tracks.setAudioId}
            />
          </Show>
          <Show when={props.immersive()}>
            <button
              class="icon-button orientation-control"
              aria-label={props.orientation() === 'landscape' ? 'Switch to portrait' : 'Switch to landscape'}
              title={props.orientation() === 'landscape' ? 'Switch to portrait' : 'Switch to landscape'}
              onClick={props.toggleOrientation}
            >
              <Smartphone size={23} classList={{ 'landscape-icon': props.orientation() === 'portrait' }} />
            </button>
          </Show>
          <button
            class="icon-button"
            aria-label={props.full() ? 'Exit fullscreen' : 'Fullscreen'}
            title="Fullscreen"
            onClick={props.fullscreen}
          >
            <Show when={props.full()} fallback={<Maximize size={19} />}>
              <Minimize size={19} />
            </Show>
          </button>
        </div>
      </div>
    </div>
  );
}
