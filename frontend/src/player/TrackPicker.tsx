import { createSignal, For, onCleanup, Show } from 'solid-js';
import { AudioLines, Captions, Check } from 'lucide-solid';
import { MediaTrack } from '../api';
import { trackLabel } from './tracks';

export function TrackPicker(props: {
  kind: 'audio' | 'subtitles';
  tracks: MediaTrack[];
  selected?: string;
  enabled: boolean;
  choose: (id: string) => void;
  refresh: () => void;
}) {
  const [open, setOpen] = createSignal(false);
  let element!: HTMLDivElement;
  const close = (event: PointerEvent) => {
    if (!element?.contains(event.target as Node)) setOpen(false);
  };
  window.addEventListener('pointerdown', close);
  onCleanup(() => window.removeEventListener('pointerdown', close));
  const caption = () => props.kind === 'subtitles';
  const label = () => (caption() ? 'Captions' : 'Audio tracks');
  function click() {
    props.refresh();
    if (caption() && props.tracks.length === 1) props.choose(props.enabled ? '' : props.tracks[0].id);
    else setOpen(!open());
  }
  function select(id: string) {
    props.choose(id);
    setOpen(false);
  }
  return (
    <div ref={element!} class="track-picker">
      <button
        class="icon-button"
        classList={{ selected: props.enabled }}
        aria-label={label()}
        title={label()}
        aria-pressed={props.enabled}
        aria-expanded={props.tracks.length > 1 || !caption() ? open() : undefined}
        disabled={!props.tracks.length}
        onClick={click}
      >
        <Show when={caption()} fallback={<AudioLines size={21} />}>
          <Captions size={21} />
        </Show>
      </button>
      <Show when={open()}>
        <div class="track-menu" role="group" aria-label={label()}>
          <button onClick={() => select('')}>
            {caption() ? 'Off' : 'Original audio'}
            <Show when={!props.enabled}>
              <Check size={16} />
            </Show>
          </button>
          <For each={props.tracks}>
            {(track) => (
              <button onClick={() => select(track.id)}>
                {trackLabel(track)}
                <Show when={props.enabled && props.selected === track.id}>
                  <Check size={16} />
                </Show>
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}
