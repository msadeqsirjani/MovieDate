import { Show, For, createSignal } from 'solid-js';
import { Captions, Film, Trash2 } from 'lucide-solid';
import { Media, User, size, time } from '../../api';

export function Poster(props: { id: string; class?: string }) {
  const [failed, setFailed] = createSignal(false);
  return (
    <span class={`poster ${props.class ?? ''}`}>
      <Show when={!failed()} fallback={<Film size={20} strokeWidth={1.5} />}>
        <img
          src={`/api/v1/media/${props.id}/poster`}
          alt=""
          loading="lazy"
          decoding="async"
          onError={() => setFailed(true)}
        />
      </Show>
    </span>
  );
}

export function MovieList(props: {
  user: User;
  media: Media[];
  selected?: string | null;
  select?: (id: string) => void;
  remove: (id: string) => void;
  subtitles: (movie: Media) => void;
}) {
  return (
    <section class="movie-section">
      <h3 class="sheet-label">Your movies</h3>
      <Show
        when={props.media.length > 0}
        fallback={
          <p class="empty-library">
            <strong>No movies yet</strong>
            <span>Upload one to watch together.</span>
          </p>
        }
      >
        <ul class="movie-rows">
          <For each={props.media}>
            {(movie) => (
              <li class="movie-row" classList={{ 'movie-selected': props.selected === movie.id }}>
                <button
                  class="movie-select"
                  disabled={!props.select}
                  onClick={() => props.select?.(movie.id)}
                  aria-label={'Select ' + movie.title}
                  title={movie.title}
                >
                  <Poster id={movie.id} />
                  <span class="movie-details">
                    <strong>{movie.title}</strong>
                    <span class="movie-meta">
                      {time(movie.duration_ms)} · {size(movie.original_bytes)}
                      <Show when={movie.has_captions}>
                        {' · '}
                        <Captions size={14} aria-label="Subtitles available" />
                      </Show>
                    </span>
                    <Show when={props.selected === movie.id}>
                      <span class="now-showing">Now showing</span>
                    </Show>
                  </span>
                </button>
                <Show when={movie.owner === props.user.id}>
                  <span class="movie-actions">
                    <button
                      class="row-icon"
                      title="Subtitles"
                      aria-label={`Subtitles for ${movie.title}`}
                      onClick={() => props.subtitles(movie)}
                    >
                      <Captions size={18} />
                    </button>
                    <button
                      class="row-icon danger"
                      title="Delete movie"
                      aria-label={'Delete ' + movie.title}
                      onClick={() => props.remove(movie.id)}
                    >
                      <Trash2 size={18} />
                    </button>
                  </span>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </section>
  );
}
