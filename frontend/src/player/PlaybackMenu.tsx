import { createSignal, For, onCleanup, Show } from 'solid-js';
import { Check, ChevronLeft, ChevronRight, Gauge, MonitorPlay, Settings2 } from 'lucide-solid';
import { Quality, QualityMode } from './quality';

const speeds = [0.5, 0.75, 1, 1.25, 1.5, 2];
type View = 'main' | 'speed' | 'quality';

export function PlaybackMenu(props: {
  rate: number;
  setRate: (rate: number) => void;
  quality: Quality;
  disabled?: boolean;
}) {
  const [open, setOpen] = createSignal(false);
  const [view, setView] = createSignal<View>('main');
  let root!: HTMLDivElement;
  const close = () => {
    setOpen(false);
    setView('main');
  };
  const dismiss = (event: PointerEvent) => {
    if (!root?.contains(event.target as Node)) close();
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open()) return;
    if (view() === 'main') close();
    else setView('main');
  };
  window.addEventListener('pointerdown', dismiss);
  window.addEventListener('keydown', escape);
  onCleanup(() => {
    window.removeEventListener('pointerdown', dismiss);
    window.removeEventListener('keydown', escape);
  });
  const speedLabel = (speed: number) => (speed === 1 ? 'Normal' : `${speed}×`);
  const qualities = (): { value: QualityMode; label: string; hint?: string; disabled?: boolean }[] => [
    {
      value: 'auto',
      label: 'Auto',
      hint: props.quality.useLow() ? 'Using data saver now' : undefined,
    },
    { value: 'high', label: 'High' },
    {
      value: 'low',
      label: 'Data saver · 480p',
      hint:
        props.quality.status() === 'preparing'
          ? 'Preparing…'
          : props.quality.status() === 'unavailable'
            ? 'Not needed for this movie'
            : undefined,
      disabled: props.quality.status() === 'unavailable',
    },
  ];
  const qualityLabel = () =>
    qualities().find((option) => option.value === props.quality.mode())?.label ?? 'Auto';

  return (
    <div class="playback-menu" ref={root}>
      <button
        class="icon-button"
        classList={{ selected: open() }}
        aria-label="Playback settings"
        title="Speed and quality"
        aria-haspopup="menu"
        aria-expanded={open()}
        disabled={props.disabled}
        onClick={() => (open() ? close() : setOpen(true))}
      >
        <Settings2 size={20} />
        <Show when={props.rate !== 1}>
          <span class="rate-badge">{props.rate}×</span>
        </Show>
      </button>
      <Show when={open()}>
        <div class="playback-popover" role="menu" aria-label="Playback settings">
          <Show when={view() === 'main'}>
            <button
              class="menu-row"
              role="menuitem"
              aria-label="Playback speed"
              onClick={() => setView('speed')}
            >
              <Gauge size={18} />
              <span class="menu-row-label">Playback speed</span>
              <span class="menu-row-value">{speedLabel(props.rate)}</span>
              <ChevronRight size={16} />
            </button>
            <button
              class="menu-row"
              role="menuitem"
              aria-label="Video quality"
              onClick={() => setView('quality')}
            >
              <MonitorPlay size={18} />
              <span class="menu-row-label">Quality</span>
              <span class="menu-row-value">{qualityLabel()}</span>
              <ChevronRight size={16} />
            </button>
          </Show>
          <Show when={view() !== 'main'}>
            <button class="menu-back" aria-label="Back" onClick={() => setView('main')}>
              <ChevronLeft size={18} />
              <span>{view() === 'speed' ? 'Playback speed' : 'Quality'}</span>
            </button>
            <p class="menu-note">
              {view() === 'speed' ? 'Changes speed for both of you' : 'Only changes your own video'}
            </p>
          </Show>
          <Show when={view() === 'speed'}>
            <For each={speeds}>
              {(speed) => (
                <button
                  class="menu-option"
                  role="menuitemradio"
                  aria-checked={props.rate === speed}
                  aria-label={`${speed}×`}
                  onClick={() => {
                    props.setRate(speed);
                    close();
                  }}
                >
                  <span class="menu-check">
                    <Show when={props.rate === speed}>
                      <Check size={16} />
                    </Show>
                  </span>
                  {speedLabel(speed)}
                </button>
              )}
            </For>
          </Show>
          <Show when={view() === 'quality'}>
            <For each={qualities()}>
              {(option) => (
                <button
                  class="menu-option"
                  role="menuitemradio"
                  aria-checked={props.quality.mode() === option.value}
                  disabled={option.disabled}
                  onClick={() => {
                    props.quality.setMode(option.value);
                    close();
                  }}
                >
                  <span class="menu-check">
                    <Show when={props.quality.mode() === option.value}>
                      <Check size={16} />
                    </Show>
                  </span>
                  <span class="menu-option-text">
                    {option.label}
                    <Show when={option.hint}>
                      <small>{option.hint}</small>
                    </Show>
                  </span>
                </button>
              )}
            </For>
          </Show>
        </div>
      </Show>
    </div>
  );
}
