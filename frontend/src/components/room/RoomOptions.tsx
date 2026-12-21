import { createSignal, onCleanup, Show } from 'solid-js';
import {
  Pencil,
  Ellipsis,
  Film,
  Play,
  CircleStop,
  Settings,
  CalendarDays,
  Bookmark,
  Users,
} from 'lucide-solid';
import { Session } from '../../sync';

export function RoomOptions(props: {
  session: Session;
  remove: () => void;
  rename: () => void;
  end: () => void;
  settings: () => void;
  tools: () => void;
  history: () => void;
  people: () => void;
}) {
  const [open, setOpen] = createSignal(false);
  let menu!: HTMLDivElement;
  function dismiss(event: PointerEvent) {
    if (!menu?.contains(event.target as Node)) setOpen(false);
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape') setOpen(false);
  }
  window.addEventListener('pointerdown', dismiss);
  window.addEventListener('keydown', escape);
  onCleanup(() => {
    window.removeEventListener('pointerdown', dismiss);
    window.removeEventListener('keydown', escape);
  });
  const state = props.session.state;
  function run(action: () => void) {
    setOpen(false);
    action();
  }
  return (
    <div class="room-options" ref={menu!}>
      <button
        class="call-button"
        classList={{ selected: open() }}
        title="Screening options"
        aria-label="Screening options"
        aria-expanded={open()}
        onClick={() => setOpen(!open())}
      >
        <Ellipsis size={24} />
      </button>
      <Show when={open()}>
        <div class="options-menu" role="menu">
          <button onClick={() => run(props.tools)}>
            <CalendarDays size={18} /> Date tools
          </button>
          <button onClick={() => run(props.history)}>
            <Bookmark size={17} /> Continue watching
          </button>
          <button class="menu-compact-only" onClick={() => run(props.people)}>
            <Users size={17} /> People
          </button>
          <span class="menu-divider" />
          <button
            disabled={
              !state().media_id ||
              !props.session.connected() ||
              state().participants.filter((p) => p.ready).length < (state().pause_on_buffer ? 2 : 1) ||
              state().intent
            }
            onClick={() => run(() => props.session.command({ action: 'countdown' }))}
          >
            <Play size={16} /> Start countdown
          </button>
          <button onClick={() => run(props.rename)}>
            <Pencil size={16} /> Rename date
          </button>
          <button disabled={!state().media_id} onClick={() => run(props.remove)}>
            <Film size={16} /> Remove movie
          </button>
          <button onClick={() => run(props.settings)}>
            <Settings size={16} /> Screening settings
          </button>
          <span class="menu-divider" />
          <button
            class="danger-action"
            disabled={!state().media_id || !props.session.connected()}
            onClick={() => run(props.end)}
          >
            <CircleStop size={16} /> End screening
          </button>
        </div>
      </Show>
    </div>
  );
}
