import { createSignal, For, Show } from 'solid-js';
import { CalendarCheck, CalendarPlus, Heart, Plus, X } from 'lucide-solid';
import { RoomExtras } from '../../../api';
import { downloadIcs, movieNightIcs } from '../../../lib/calendar';
import { Mutate } from './DateToolsDrawer';
import { DatePicker, TimePicker } from '../../DatePicker';

const slotValue = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
function relative(seconds: number) {
  const diff = seconds * 1000 - Date.now();
  if (diff < 0) return 'Started';
  const hours = Math.round(diff / 3600000);
  if (hours < 1) return 'Starting soon';
  if (hours < 24) return `In ${hours} h`;
  const days = Math.round(hours / 24);
  return days === 1 ? 'Tomorrow' : `In ${days} days`;
}

export function PlanPanel(props: {
  data: RoomExtras;
  mutate: Mutate;
  roomId: string;
  roomTitle: string;
  userId: string;
  expiresAt?: number;
}) {
  const [editing, setEditing] = createSignal(false);
  const tomorrowEvening = () => {
    const date = new Date();
    date.setDate(date.getDate() + (date.getHours() >= 19 ? 1 : 0));
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
  };
  const [day, setDay] = createSignal(tomorrowEvening());
  const [slot, setSlot] = createSignal('20:00');
  const draftDate = () => {
    const [hours, minutes] = slot().split(':').map(Number);
    return new Date(day().getFullYear(), day().getMonth(), day().getDate(), hours, minutes);
  };
  function setDraftFrom(date: Date) {
    setDay(new Date(date.getFullYear(), date.getMonth(), date.getDate()));
    const rounded = Math.min(date.getHours() * 60 + Math.round(date.getMinutes() / 5) * 5, 23 * 60 + 55);
    setSlot(slotValue(rounded));
  }
  const [title, setTitle] = createSignal('');
  const schedule = (date: Date) =>
    props.mutate('/schedule', 'PUT', { scheduled_at: Math.floor(date.getTime() / 1000) }).then((ok) => {
      if (ok) setEditing(false);
    });
  const formatted = (seconds: number) =>
    new Date(seconds * 1000).toLocaleString(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

  return (
    <section class="tools-panel plan-panel">
      <p class="panel-label">Next movie night</p>
      <Show
        when={props.data.scheduled_at && !editing()}
        fallback={
          <div class="schedule-editor">
            <form
              class="schedule-form"
              onSubmit={(event) => {
                event.preventDefault();
                void schedule(draftDate());
              }}
            >
              <DatePicker
                label="Date"
                value={day()}
                onChange={setDay}
                min={new Date()}
                max={props.expiresAt ? new Date(props.expiresAt * 1000) : undefined}
              />
              <TimePicker label="Time" value={slot()} onChange={setSlot} />
              <div class="schedule-buttons">
                <Show when={props.data.scheduled_at}>
                  <button type="button" class="link-button muted" onClick={() => setEditing(false)}>
                    Cancel
                  </button>
                </Show>
                <button
                  class="tonal-button"
                  title="Save schedule"
                  aria-label="Save schedule"
                  disabled={draftDate().getTime() <= Date.now()}
                >
                  <CalendarCheck size={17} /> Schedule movie night
                </button>
              </div>
            </form>
          </div>
        }
      >
        <div class="schedule-card">
          <span class="schedule-when">{relative(props.data.scheduled_at!)}</span>
          <strong>{formatted(props.data.scheduled_at!)}</strong>
          <div class="schedule-actions">
            <button
              class="link-button"
              onClick={() => {
                setDraftFrom(new Date(props.data.scheduled_at! * 1000));
                setEditing(true);
              }}
            >
              Change
            </button>
            <button
              class="link-button muted"
              aria-label="Clear schedule"
              onClick={() => void props.mutate('/schedule', 'PUT', { scheduled_at: null })}
            >
              Clear
            </button>
            <button
              class="link-button"
              aria-label="Add to calendar"
              onClick={() =>
                downloadIcs(
                  'movie-night.ics',
                  movieNightIcs({
                    id: props.roomId,
                    title: props.roomTitle,
                    start: new Date(props.data.scheduled_at! * 1000),
                    url: `${location.origin}/#room=${encodeURIComponent(props.roomId)}`,
                  }),
                )
              }
            >
              <CalendarPlus size={15} /> Add to calendar
            </button>
          </div>
        </div>
      </Show>

      <p class="panel-label">
        Watchlist
        <Show when={props.data.watchlist.length}>
          <span>
            {props.data.watchlist.filter((item) => item.watched).length}/{props.data.watchlist.length} watched
          </span>
        </Show>
      </p>
      <form
        class="field-row"
        onSubmit={async (event) => {
          event.preventDefault();
          if (title().trim() && (await props.mutate('/watchlist', 'POST', { title: title().trim() })))
            setTitle('');
        }}
      >
        <input
          aria-label="Movie title"
          placeholder="Add a movie to watch"
          maxlength={120}
          value={title()}
          onInput={(event) => setTitle(event.currentTarget.value)}
        />
        <button
          class="field-action"
          title="Add to watchlist"
          aria-label="Add to watchlist"
          disabled={!title().trim()}
        >
          <Plus size={19} />
        </button>
      </form>
      <Show when={props.data.watchlist.length} fallback={<p class="tool-empty">Nothing planned yet.</p>}>
        <ul class="plain-list">
          <For each={props.data.watchlist}>
            {(item) => (
              <li class="list-row" classList={{ done: item.watched }}>
                <label class="check-label">
                  <input
                    type="checkbox"
                    class="round-check"
                    checked={item.watched}
                    aria-label={`Mark ${item.title} watched`}
                    onChange={(event) => {
                      const watched = event.currentTarget.checked;
                      event.currentTarget.checked = item.watched;
                      void props.mutate(`/watchlist/${item.id}`, 'PATCH', { watched });
                    }}
                  />
                  <span>{item.title}</span>
                  <Show when={item.votes.length >= 2}>
                    <span class="match-chip">It's a match</span>
                  </Show>
                </label>
                <button
                  class="vote-button"
                  classList={{ voted: item.votes.includes(props.userId) }}
                  aria-pressed={item.votes.includes(props.userId)}
                  aria-label={`Want to watch ${item.title}`}
                  title={item.votes.includes(props.userId) ? 'Remove your vote' : 'I want to watch this'}
                  onClick={() =>
                    void props.mutate(`/watchlist/${item.id}/vote`, 'PUT', {
                      vote: !item.votes.includes(props.userId),
                    })
                  }
                >
                  <Heart size={15} fill={item.votes.includes(props.userId) ? 'currentColor' : 'none'} />
                  <Show when={item.votes.length}>{item.votes.length}</Show>
                </button>
                <button
                  class="row-remove"
                  aria-label={`Remove ${item.title} from watchlist`}
                  title="Remove"
                  onClick={() => void props.mutate(`/watchlist/${item.id}`, 'DELETE')}
                >
                  <X size={15} />
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
