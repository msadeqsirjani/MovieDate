import { Show } from 'solid-js';
import { Trash2 } from 'lucide-solid';
import { size } from '../api';
import { AppState } from '../state/appState';
import { Field, Modal } from './Modal';
import { NotificationPreference } from './settings/NotificationPreference';
import { RemoveDateDialog } from './room/RemoveDateDialog';
import { InstallApp } from './settings/InstallApp';
import { AccountSettings } from './settings/AccountSettings';
import { ConnectionQuality } from './room/ConnectionQuality';

export function AppDialogs(props: { model: AppState }) {
  const {
    user,
    showNew,
    setShowNew,
    create,
    title,
    setTitle,
    busy,
    showJoin,
    setShowJoin,
    redeem,
    joinToken,
    setJoinToken,
    settingsOpen,
    setSettingsOpen,
    storage,
    storageError,
    settings,
    settingsSession,
    signOut,
    deleteId,
    deleting,
    setDeleteId,
    deleteMovie,
    dateToRemove,
    setDateToRemove,
    removingDate,
    removeDate,
  } = props.model;
  return (
    <>
      <Show when={showNew()}>
        <Modal
          title="Create a movie date"
          description="Give it a name. You can invite your partner from inside the date."
          close={() => setShowNew(false)}
        >
          <form class="modal-form" onSubmit={create}>
            <Field
              label="Date name"
              autofocus
              required
              maxlength={80}
              value={title()}
              onInput={(e) => setTitle(e.currentTarget.value)}
            />
            <div class="modal-actions">
              <button type="button" class="button secondary" onClick={() => setShowNew(false)}>
                Cancel
              </button>
              <button class="button primary" disabled={busy() || !title().trim()}>
                Create date
              </button>
            </div>
          </form>
        </Modal>
      </Show>

      <Show when={showJoin()}>
        <Modal
          title="Join your partner"
          description="Paste the invitation link or code your partner sent you."
          close={() => setShowJoin(false)}
        >
          <form
            class="modal-form"
            onSubmit={(event) => {
              event.preventDefault();
              void redeem(joinToken());
            }}
          >
            <Field
              label="Invitation link or code"
              autofocus
              required
              value={joinToken()}
              onInput={(e) => setJoinToken(e.currentTarget.value)}
            />
            <div class="modal-actions">
              <button type="button" class="button secondary" onClick={() => setShowJoin(false)}>
                Cancel
              </button>
              <button class="button primary" disabled={busy() || !joinToken().trim()}>
                Join date
              </button>
            </div>
          </form>
        </Modal>
      </Show>

      <Show when={settingsOpen()}>
        <Modal
          title={settingsSession() ? 'Screening settings' : 'Settings'}
          size="medium"
          close={() => setSettingsOpen(false)}
        >
          <div class="settings-page">
            <Show when={!settingsSession()}>
              <section class="settings-section">
                <h3>Storage</h3>
                <Show
                  when={storage()}
                  fallback={
                    <Show when={storageError()} fallback={<p class="muted">Loading storage usage…</p>}>
                      <p class="form-error">{storageError()}</p>
                      <button class="link-button" onClick={() => void settings(settingsSession())}>
                        Retry
                      </button>
                    </Show>
                  }
                >
                  {(data) => (
                    <div class="storage-meter settings-list">
                      <progress max={data().quota_bytes} value={data().used_bytes} />
                      <p class="muted">
                        {size(data().used_bytes)} of {size(data().quota_bytes)} used ·{' '}
                        {size(data().max_bytes)} per import
                      </p>
                    </div>
                  )}
                </Show>
              </section>
            </Show>
            <Show when={settingsSession()}>
              {(session) => (
                <section class="settings-section">
                  <h3>Screening</h3>
                  <div class="settings-list">
                    <div class="setting-row static">
                      <span>
                        <strong>
                          {session().connected()
                            ? `${session().state().participants.length} of 2 online`
                            : 'Reconnecting…'}
                        </strong>
                        <small>Live connection to this date</small>
                      </span>
                      <ConnectionQuality session={session()} detailed />
                    </div>
                    <label class="setting-row">
                      <span>
                        <strong>Pause if a partner buffers</strong>
                        <small>Pause together during buffering or disconnects.</small>
                      </span>
                      <input
                        type="checkbox"
                        class="switch"
                        checked={session().state().pause_on_buffer}
                        disabled={!session().connected() || session().pending()}
                        onChange={(e) => {
                          const pause = e.currentTarget.checked;
                          e.currentTarget.checked = session().state().pause_on_buffer;
                          session().command({ action: 'buffer_policy', pause });
                        }}
                      />
                    </label>
                  </div>
                </section>
              )}
            </Show>
            <Show when={!settingsSession()}>
              <NotificationPreference />
              <InstallApp />
              <AccountSettings user={user()} signOut={signOut} deleted={props.model.clearSession} />
            </Show>
          </div>
        </Modal>
      </Show>

      <Show when={deleteId()}>
        <Modal
          title="Delete movie?"
          close={() => {
            if (!deleting()) setDeleteId(undefined);
          }}
        >
          <p class="dialog-text">
            This permanently deletes the movie and its prepared copy from your library, and removes it from
            any dates using it.
          </p>
          <div class="modal-actions">
            <button class="button secondary" disabled={deleting()} onClick={() => setDeleteId(undefined)}>
              Cancel
            </button>
            <button class="button subtle-danger" disabled={deleting()} onClick={deleteMovie}>
              <Trash2 size={17} /> {deleting() ? 'Deleting…' : 'Delete movie'}
            </button>
          </div>
        </Modal>
      </Show>
      <Show when={dateToRemove()}>
        {(date) => (
          <RemoveDateDialog
            date={date()}
            owner={date().owner === user()?.id}
            busy={removingDate()}
            remove={removeDate}
            close={() => setDateToRemove(undefined)}
          />
        )}
      </Show>
    </>
  );
}
