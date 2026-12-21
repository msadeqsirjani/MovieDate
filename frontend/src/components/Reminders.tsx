import { createSignal, onCleanup, Show } from 'solid-js';
import { CalendarClock, X } from 'lucide-solid';
import { Room } from '../api';
import { dueReminder, ReminderStage } from '../lib/calendar';
import { chime } from '../state/chime';
import { systemNotify } from './settings/NotificationPreference';

type Due = { room: Room; stage: ReminderStage };

export function Reminders(props: {
  rooms: () => Room[];
  current?: () => string | undefined;
  open: (id: string) => void;
}) {
  const [due, setDue] = createSignal<Due>();
  function check() {
    const now = Date.now();
    for (const room of props.rooms()) {
      if (!room.scheduled_at || room.id === props.current?.()) continue;
      const stage = dueReminder(room.scheduled_at, now);
      if (!stage) continue;
      const key = `moviedate-reminded:${room.id}:${room.scheduled_at}:${stage}`;
      if (localStorage.getItem(key)) continue;
      localStorage.setItem(key, '1');
      setDue({ room, stage });
      chime('join');
      systemNotify(
        stage === 'now' ? `${room.title} is starting now.` : `${room.title} starts in 15 minutes.`,
        true,
      );
      return;
    }
  }
  check();
  const timer = window.setInterval(check, 20000);
  onCleanup(() => window.clearInterval(timer));
  return (
    <Show when={due()}>
      {(item) => (
        <div class="reminder-banner" role="status">
          <CalendarClock size={19} />
          <span>
            <strong>{item().room.title}</strong>
            <small>
              {item().stage === 'now' ? 'Your movie night is starting' : 'Starts in about 15 minutes'}
            </small>
          </span>
          <button
            class="tonal-button"
            onClick={() => {
              props.open(item().room.id);
              setDue(undefined);
            }}
          >
            Join now
          </button>
          <button class="row-icon" aria-label="Dismiss reminder" onClick={() => setDue(undefined)}>
            <X size={16} />
          </button>
        </div>
      )}
    </Show>
  );
}
