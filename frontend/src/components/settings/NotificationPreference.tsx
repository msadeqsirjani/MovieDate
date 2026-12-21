import { createSignal, Show } from 'solid-js';
import { setSoundsEnabled, soundsEnabled, chime } from '../../state/chime';

const key = 'moviedate-partner-notifications';

export function systemNotify(message: string, always = false) {
  if (localStorage.getItem(key) !== 'true' || (!always && !document.hidden)) return;
  if ('Notification' in window && Notification.permission === 'granted') {
    try {
      new Notification('MovieDate', { body: message, icon: '/icon-192.png' });
    } catch {
      /* Some mobile browsers require a service worker for notifications. */
    }
  }
}

export function NotificationPreference() {
  const [enabled, setEnabled] = createSignal(localStorage.getItem(key) === 'true');
  const [sounds, setSounds] = createSignal(soundsEnabled());
  const [message, setMessage] = createSignal('');
  async function change(value: boolean) {
    setMessage('');
    setEnabled(value);
    localStorage.setItem(key, String(value));
    if (!value) return;
    try {
      if ('Notification' in window && window.isSecureContext && Notification.permission === 'default') {
        await Notification.requestPermission();
      }
    } catch {
      // In-app alerts still work in browsers without system notifications.
    }
    if (enabled() && (!('Notification' in window) || Notification.permission !== 'granted')) {
      setMessage('System notifications need browser permission. In-app alerts always appear.');
    }
  }
  return (
    <section class="settings-section">
      <h3>Notifications</h3>
      <div class="settings-list">
        <label class="setting-row">
          <span>
            <strong>Presence sounds</strong>
            <small>A soft chime when your partner joins, leaves or sends a message.</small>
          </span>
          <input
            type="checkbox"
            class="switch"
            checked={sounds()}
            onChange={(event) => {
              setSounds(event.currentTarget.checked);
              setSoundsEnabled(event.currentTarget.checked);
              if (event.currentTarget.checked) chime('join');
            }}
          />
        </label>
        <label class="setting-row">
          <span>
            <strong>Partner joined notifications</strong>
            <small>
              System alerts when your partner joins or leaves while MovieDate is in the background.
            </small>
          </span>
          <input
            type="checkbox"
            class="switch"
            checked={enabled()}
            onChange={(event) => void change(event.currentTarget.checked)}
          />
        </label>
      </div>
      <Show when={message()}>
        <p class="muted">{message()}</p>
      </Show>
    </section>
  );
}
