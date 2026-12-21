import { Show, For, createSignal } from 'solid-js';
import { Plus, ChevronRight, Pencil, Trash2 } from 'lucide-solid';
import { Room, time, User } from '../api';
import { AppState } from '../state/appState';
import { LibraryDrawer } from '../components/library/LibraryDrawer';
import { LibraryButton } from '../components/library/LibraryButton';
import { Poster } from '../components/library/MovieList';
import { RenameDateDialog } from '../components/room/RenameDateDialog';

export function HomePage(props: { account: User; model: AppState }) {
  const { rooms, media, imports, setShowNew, openRoom, setDeleteId, setDateToRemove, redeem, busy } =
    props.model;
  const [libraryOpen, setLibraryOpen] = createSignal(false);
  const [code, setCode] = createSignal('');
  const [renaming, setRenaming] = createSignal<Room>();
  const when = (seconds: number) =>
    new Date(seconds * 1000).toLocaleString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });

  return (
    <main class="home-layout">
      <h1 class="home-title">Watch together.</h1>
      <div class="landing-actions">
        <button class="button primary new-date" aria-label="Create a date" onClick={() => setShowNew(true)}>
          <Plus size={19} /> New date
        </button>
        <form
          class="join-field"
          onSubmit={(event) => {
            event.preventDefault();
            if (code().trim()) void redeem(code());
          }}
        >
          <input
            aria-label="Invitation link or code"
            placeholder="Invite link or code"
            value={code()}
            onInput={(event) => setCode(event.currentTarget.value)}
          />
          <button class="join-submit" aria-label="Join date" disabled={!code().trim() || busy()}>
            Join
          </button>
        </form>
      </div>

      <section class="dates-section">
        <div class="section-heading-row">
          <h2 class="section-title">Your dates</h2>
          <LibraryButton imports={imports} open={() => setLibraryOpen(true)} />
        </div>
        <Show
          when={rooms().length}
          fallback={
            <div class="empty-dates">
              <h2>No dates yet</h2>
              <p>Create a date or join with an invite.</p>
            </div>
          }
        >
          <div class="date-list">
            <For each={rooms()}>
              {(date) => (
                <article class="date-item">
                  <button
                    class="date-card"
                    aria-label={`Open ${date.title}`}
                    onClick={() => openRoom(date.id)}
                  >
                    <Show when={date.media_id} fallback={<span class="poster date-poster" />}>
                      {(id) => <Poster id={id()} class="date-poster" />}
                    </Show>
                    <span class="date-information">
                      <strong>{date.title}</strong>
                      <span class="date-detail">
                        <Show
                          when={date.scheduled_at}
                          fallback={date.media_id ? `Saved at ${time(date.position_ms)}` : 'No movie yet'}
                        >
                          <span class="date-schedule">{when(date.scheduled_at!)}</span>
                        </Show>
                      </span>
                    </span>
                    <ChevronRight class="resume" size={18} />
                  </button>
                  <button
                    class="icon-button date-rename"
                    title="Rename date"
                    aria-label={`Rename ${date.title}`}
                    onClick={() => setRenaming(date)}
                  >
                    <Pencil size={16} />
                  </button>
                  <button
                    class="icon-button date-delete"
                    title={date.owner === props.account.id ? 'Delete date' : 'Remove date'}
                    aria-label={`${date.owner === props.account.id ? 'Delete' : 'Remove'} ${date.title}`}
                    onClick={() => setDateToRemove(date)}
                  >
                    <Trash2 size={17} />
                  </button>
                </article>
              )}
            </For>
          </div>
        </Show>
      </section>
      <Show when={renaming()}>
        {(date) => (
          <RenameDateDialog
            id={date().id}
            title={date().title}
            close={() => setRenaming(undefined)}
            renamed={() => void props.model.refresh()}
          />
        )}
      </Show>
      <Show when={libraryOpen()}>
        <LibraryDrawer
          user={props.account}
          media={media()}
          imports={imports}
          remove={setDeleteId}
          close={() => setLibraryOpen(false)}
        />
      </Show>
    </main>
  );
}
