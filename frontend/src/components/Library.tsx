import { ShieldCheck } from 'lucide-solid';
import { createSignal, Show } from 'solid-js';
import { Media, User } from '../api';
import { ImportController } from '../state/imports';
import { ImportForm } from './library/ImportForm';
import { MovieList } from './library/MovieList';
import { SubtitleManager } from './library/SubtitleManager';

export function Library(props: {
  user: User;
  media: Media[];
  imports: ImportController;
  selected?: string | null;
  select?: (id: string) => void;
  remove: (id: string) => void;
}) {
  const [subtitleMovie, setSubtitleMovie] = createSignal<Media>();
  return (
    <section class="side-sheet-body">
      <ImportForm imports={props.imports} />
      <MovieList
        user={props.user}
        media={props.media}
        selected={props.selected}
        select={props.select}
        remove={props.remove}
        subtitles={setSubtitleMovie}
      />
      <Show when={subtitleMovie()}>
        {(movie) => <SubtitleManager media={movie()} close={() => setSubtitleMovie(undefined)} />}
      </Show>
      <p class="sheet-footnote">
        <ShieldCheck size={14} /> Share only media you have the right to watch.
      </p>
    </section>
  );
}
