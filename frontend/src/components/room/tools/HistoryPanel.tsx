import { createSignal, For, Show } from 'solid-js';
import { BookmarkPlus, Play, X } from 'lucide-solid';
import { RoomExtras, time } from '../../../api';
import { Session } from '../../../sync';
import { Mutate } from './DateToolsDrawer';

export function HistoryPanel(props: {
  data: RoomExtras;
  session: Session;
  mutate: Mutate;
  select: (id: string, position?: number) => void;
}) {
  const [label, setLabel] = createSignal('');
  const percent = (position: number, duration: number) =>
    Math.min(100, Math.round((position / Math.max(1, duration)) * 100));
  return (
    <section class="tools-panel">
      <p class="panel-label">Continue watching</p>
      <Show
        when={props.data.history.length}
        fallback={<p class="tool-empty">Movies you watch appear here.</p>}
      >
        <ul class="plain-list">
          <For each={props.data.history}>
            {(item) => (
              <li>
                <button
                  class="resume-row"
                  aria-label={`Resume ${item.title}`}
                  onClick={() => props.select(item.media_id, item.position_ms)}
                >
                  <span class="resume-play">
                    <Play size={14} fill="currentColor" />
                  </span>
                  <span class="resume-text">
                    <strong>{item.title}</strong>
                    <small>
                      {time(item.position_ms)} of {time(item.duration_ms)} ·{' '}
                      {percent(item.position_ms, item.duration_ms)}%
                    </small>
                    <span class="resume-bar">
                      <i style={{ width: `${percent(item.position_ms, item.duration_ms)}%` }} />
                    </span>
                  </span>
                </button>
              </li>
            )}
          </For>
        </ul>
      </Show>

      <p class="panel-label">Bookmarks</p>
      <Show when={props.session.state().media_id}>
        <form
          class="field-row"
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              await props.mutate('/bookmarks', 'POST', {
                media_id: props.session.state().media_id,
                position_ms: props.session.position(),
                label: label().trim() || time(props.session.position()),
              })
            )
              setLabel('');
          }}
        >
          <input
            aria-label="Bookmark name"
            placeholder={`Bookmark ${time(props.session.position())}`}
            maxlength={80}
            value={label()}
            onInput={(e) => setLabel(e.currentTarget.value)}
          />
          <button class="field-action" aria-label="Add bookmark" title="Bookmark this moment">
            <BookmarkPlus size={18} />
          </button>
        </form>
      </Show>
      <Show
        when={props.data.bookmarks.length}
        fallback={<p class="tool-empty">Save a favorite moment to return to it.</p>}
      >
        <ul class="plain-list">
          <For each={props.data.bookmarks}>
            {(item) => (
              <li class="list-row">
                <button
                  class="bookmark-row"
                  aria-label={`Play bookmark ${item.label}`}
                  onClick={() => props.select(item.media_id, item.position_ms)}
                >
                  <span class="bookmark-time">{time(item.position_ms)}</span>
                  <span class="resume-text">
                    <strong>{item.label}</strong>
                    <small>{item.title}</small>
                  </span>
                </button>
                <button
                  class="row-remove"
                  aria-label={`Delete bookmark ${item.label}`}
                  title="Delete bookmark"
                  onClick={() => void props.mutate(`/bookmarks/${item.id}`, 'DELETE')}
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
