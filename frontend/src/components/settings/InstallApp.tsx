import { createSignal, Show } from 'solid-js';
import { Download } from 'lucide-solid';

type InstallPrompt = Event & { prompt(): Promise<void>; userChoice: Promise<{ outcome: string }> };
const [prompt, setPrompt] = createSignal<InstallPrompt>();
const [installed, setInstalled] = createSignal(
  matchMedia('(display-mode: standalone)').matches ||
    !!(navigator as Navigator & { standalone?: boolean }).standalone,
);
window.addEventListener('beforeinstallprompt', (event) => {
  event.preventDefault();
  setPrompt(event as InstallPrompt);
});
window.addEventListener('appinstalled', () => {
  setInstalled(true);
  setPrompt(undefined);
});

export function registerOfflineShell() {
  if (import.meta.env.PROD && window.isSecureContext && 'serviceWorker' in navigator) {
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).catch(() => {});
  }
}
export function InstallApp() {
  const [help, setHelp] = createSignal(false);
  async function install() {
    const available = prompt();
    if (!available) {
      setHelp(!help());
      return;
    }
    await available.prompt();
    const choice = await available.userChoice;
    setPrompt(undefined);
    if (choice.outcome === 'accepted') setInstalled(true);
  }
  return (
    <Show when={!installed()}>
      <section class="settings-section">
        <h3>App</h3>
        <div class="settings-list">
          <div class="setting-row static">
            <span class="setting-copy">
              <strong>Install MovieDate</strong>
              <small>Add a home screen shortcut on phone, tablet or desktop.</small>
            </span>
            <button
              class="button secondary adaptive-icon"
              aria-label="Install MovieDate"
              title="Install MovieDate"
              onClick={() => void install()}
            >
              <Download size={20} />
              <span class="action-label">Install</span>
            </button>
          </div>
        </div>
        <Show when={help()}>
          <p class="muted">
            Open your browser menu and choose Install app or Add to Home Screen. On iPhone or iPad, use
            Safari’s Share menu.
          </p>
        </Show>
      </section>
    </Show>
  );
}
