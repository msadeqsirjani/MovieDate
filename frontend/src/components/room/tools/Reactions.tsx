import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { SmilePlus } from 'lucide-solid';
import { Session } from '../../../sync';
import { RoomActivity } from '../../../api';

const emojis = ['❤️', '😍', '😂', '😮', '😢', '🎉', '👏', '👍', '🤔', '👎'];
export function ReactionPicker(props: { session: Session; class?: string }) {
  const [open, setOpen] = createSignal(false);
  const [last, setLast] = createSignal('');
  let picker!: HTMLDivElement;
  let pulse: number | undefined;
  const dismiss = (event: PointerEvent) => {
    if (!picker?.contains(event.target as Node)) setOpen(false);
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') setOpen(false);
  };
  window.addEventListener('pointerdown', dismiss);
  window.addEventListener('keydown', escape);
  onCleanup(() => {
    window.removeEventListener('pointerdown', dismiss);
    window.removeEventListener('keydown', escape);
    window.clearTimeout(pulse);
  });
  function send(emoji: string) {
    props.session.react(emoji);
    setLast(emoji);
    window.clearTimeout(pulse);
    pulse = window.setTimeout(() => setLast(''), 420);
  }
  return (
    <div class="reaction-picker" ref={picker!}>
      <button
        class={`call-button reaction-button ${props.class ?? ''}`}
        classList={{ selected: open() }}
        aria-label="React"
        title="Send a reaction"
        aria-expanded={open()}
        disabled={!props.session.connected()}
        onClick={() => setOpen(!open())}
      >
        <SmilePlus size={22} />
      </button>
      <Show when={open()}>
        <div class="reaction-menu" role="group" aria-label="Send a reaction">
          <For each={emojis}>
            {(emoji) => (
              <button
                aria-label={`React ${emoji}`}
                title={`React ${emoji}`}
                classList={{ popped: last() === emoji }}
                onClick={() => send(emoji)}
              >
                {emoji}
              </button>
            )}
          </For>
        </div>
      </Show>
    </div>
  );
}

type FlyingReaction = Extract<RoomActivity, { kind: 'reaction' }> & {
  id: number;
  lane: number;
  drift: number;
  own: boolean;
};
export function ReactionStream(props: { session: Session; userId: string }) {
  const [reactions, setReactions] = createSignal<FlyingReaction[]>([]);
  let sequence = 0;
  const timers = new Set<number>();
  createEffect(() => {
    const event = props.session.activity();
    if (event?.kind !== 'reaction') return;
    const id = ++sequence;
    const flight: FlyingReaction = {
      ...event,
      id,
      lane: Math.floor(Math.random() * 5),
      drift: Math.round(Math.random() * 40 - 20),
      own: event.user_id === props.userId,
    };
    setReactions((current) => [...current.slice(-11), flight]);
    const timer = window.setTimeout(() => {
      setReactions((current) => current.filter((item) => item.id !== id));
      timers.delete(timer);
    }, 3600);
    timers.add(timer);
  });
  onCleanup(() => timers.forEach((timer) => window.clearTimeout(timer)));
  return (
    <div class="reaction-stream" aria-live="polite">
      <For each={reactions()}>
        {(event) => (
          <div
            class="reaction-flight"
            classList={{ own: event.own }}
            role="status"
            aria-label={`${event.name} reacted ${event.emoji}`}
            style={{ '--lane': event.lane, '--drift': `${event.drift}px` }}
          >
            <span class="reaction-emoji">{event.emoji}</span>
            <small>{event.own ? 'You' : event.name}</small>
          </div>
        )}
      </For>
    </div>
  );
}
