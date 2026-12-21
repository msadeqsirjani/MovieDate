import { createSignal, Show } from 'solid-js';
import { ChevronRight, Eye, EyeOff, KeyRound, LogOut, Trash2, TriangleAlert } from 'lucide-solid';
import { api, errorText, User } from '../../api';
import { Avatar } from '../Brand';
import { Field, Modal } from '../Modal';

function PasswordField(props: {
  label: string;
  value: string;
  onInput: (value: string) => void;
  autocomplete: string;
  autofocus?: boolean;
}) {
  const [visible, setVisible] = createSignal(false);
  return (
    <div class="password-field">
      <Field
        label={props.label}
        type={visible() ? 'text' : 'password'}
        autocomplete={props.autocomplete}
        autofocus={props.autofocus}
        required
        value={props.value}
        onInput={(event) => props.onInput(event.currentTarget.value)}
      />
      <button
        type="button"
        class="row-icon password-toggle"
        aria-label={visible() ? `Hide ${props.label.toLowerCase()}` : `Show ${props.label.toLowerCase()}`}
        onClick={() => setVisible(!visible())}
      >
        <Show when={visible()} fallback={<Eye size={18} />}>
          <EyeOff size={18} />
        </Show>
      </button>
    </div>
  );
}

export function AccountSettings(props: { user?: User; signOut: () => void; deleted: () => void }) {
  const [dialog, setDialog] = createSignal<'password' | 'delete'>();
  const [current, setCurrent] = createSignal('');
  const [next, setNext] = createSignal('');
  const [repeat, setRepeat] = createSignal('');
  const [confirm, setConfirm] = createSignal('');
  const [error, setError] = createSignal('');
  const [message, setMessage] = createSignal('');
  const [busy, setBusy] = createSignal(false);

  function open(kind: 'password' | 'delete') {
    setCurrent('');
    setNext('');
    setRepeat('');
    setConfirm('');
    setError('');
    setDialog(kind);
  }
  const close = () => !busy() && setDialog(undefined);
  const mismatch = () => repeat().length > 0 && repeat() !== next();

  async function changePassword(event: SubmitEvent) {
    event.preventDefault();
    if (mismatch()) return;
    setBusy(true);
    setError('');
    try {
      await api('/auth/password', 'POST', { current_password: current(), new_password: next() });
      setMessage('Password updated. Your other devices were signed out.');
      setDialog(undefined);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  async function deleteAccount(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      await api('/auth/account', 'DELETE', { password: confirm() });
      setDialog(undefined);
      props.deleted();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section class="settings-section">
      <h3>Account</h3>
      <div class="profile-card">
        <Avatar name={props.user?.name || ''} />
        <span class="profile-text">
          <strong>{props.user?.name}</strong>
          <small>Signed in on this device</small>
        </span>
        <button class="button secondary compact" aria-label="Sign out" onClick={props.signOut}>
          <LogOut size={16} /> Sign out
        </button>
      </div>
      <Show when={message()}>
        <p class="settings-note" role="status">
          {message()}
        </p>
      </Show>
      <div class="settings-list">
        <button class="settings-item" onClick={() => open('password')}>
          <span class="settings-item-icon">
            <KeyRound size={18} />
          </span>
          <span class="settings-item-text">
            <strong>Password</strong>
            <small>Change the password you use to sign in</small>
          </span>
          <ChevronRight size={18} class="settings-item-chevron" />
        </button>
        <button class="settings-item danger" onClick={() => open('delete')}>
          <span class="settings-item-icon">
            <Trash2 size={18} />
          </span>
          <span class="settings-item-text">
            <strong>Delete account</strong>
            <small>Permanently remove your account and movies</small>
          </span>
          <ChevronRight size={18} class="settings-item-chevron" />
        </button>
      </div>

      <Show when={dialog() === 'password'}>
        <Modal
          title="Change password"
          description="Use at least 8 characters. You'll stay signed in here; other devices are signed out."
          close={close}
        >
          <form class="modal-form" onSubmit={changePassword}>
            <PasswordField
              label="Current password"
              autocomplete="current-password"
              autofocus
              value={current()}
              onInput={setCurrent}
            />
            <PasswordField
              label="New password"
              autocomplete="new-password"
              value={next()}
              onInput={setNext}
            />
            <PasswordField
              label="Confirm new password"
              autocomplete="new-password"
              value={repeat()}
              onInput={setRepeat}
            />
            <div class="password-hints">
              <span classList={{ met: next().length >= 8 }}>At least 8 characters</span>
              <span classList={{ met: next().length > 0 && next() === repeat() }}>Passwords match</span>
            </div>
            <Show when={error()}>
              <p class="form-error" role="alert">
                {error()}
              </p>
            </Show>
            <div class="modal-actions">
              <button type="button" class="button secondary" disabled={busy()} onClick={close}>
                Cancel
              </button>
              <button
                class="button primary"
                disabled={busy() || !current() || next().length < 8 || next() !== repeat()}
              >
                {busy() ? 'Saving…' : 'Save password'}
              </button>
            </div>
          </form>
        </Modal>
      </Show>

      <Show when={dialog() === 'delete'}>
        <Modal title="Delete your account?" close={close}>
          <div class="danger-callout">
            <TriangleAlert size={20} />
            <div>
              <strong>This can't be undone.</strong>
              <ul>
                <li>Your movies, uploads and subtitles are deleted.</li>
                <li>Dates you created are deleted for both of you.</li>
                <li>You're removed from your partner's dates.</li>
              </ul>
            </div>
          </div>
          <form class="modal-form" onSubmit={deleteAccount}>
            <PasswordField
              label="Enter your password to confirm"
              autocomplete="current-password"
              autofocus
              value={confirm()}
              onInput={setConfirm}
            />
            <Show when={error()}>
              <p class="form-error" role="alert">
                {error()}
              </p>
            </Show>
            <div class="modal-actions">
              <button type="button" class="button secondary" disabled={busy()} onClick={close}>
                Keep my account
              </button>
              <button class="button danger-filled" disabled={busy() || !confirm()}>
                {busy() ? 'Deleting…' : 'Delete account'}
              </button>
            </div>
          </form>
        </Modal>
      </Show>
    </section>
  );
}
