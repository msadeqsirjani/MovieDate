import { Show } from 'solid-js';
import { LoaderCircle, X } from 'lucide-solid';
import { Brand } from './components/Brand';
import { Header } from './components/Header';
import { AppDialogs } from './components/AppDialogs';
import { Reminders } from './components/Reminders';
import { AuthPage } from './pages/AuthPage';
import { RoomView } from './pages/RoomView';
import { HomePage } from './pages/HomePage';
import { createAppState } from './state/appState';

export function App() {
  const model = createAppState();
  const {
    user,
    loading,
    room,
    invite,
    signedIn,
    leave,
    settings,
    signOut,
    media,
    imports,
    notify,
    refresh,
    setDeleteId,
    error,
    setError,
  } = model;
  return (
    <>
      <Show
        when={!loading()}
        fallback={
          <div class="loading-page">
            <Brand />
            <LoaderCircle class="spin" size={24} />
          </div>
        }
      >
        <Show when={user()} keyed fallback={<AuthPage invite={!!invite()} done={signedIn} />}>
          {(account) => (
            <>
              <Show when={!room()}>
                <Header user={account} leave={leave} settings={() => settings()} signOut={signOut} />
              </Show>
              <Show when={room()} keyed fallback={<HomePage account={account} model={model} />}>
                {(details) => (
                  <RoomView
                    details={details}
                    user={account}
                    media={media()}
                    imports={imports}
                    leave={leave}
                    error={notify}
                    refresh={refresh}
                    remove={setDeleteId}
                    settings={settings}
                    signedOut={model.clearSession}
                  />
                )}
              </Show>
            </>
          )}
        </Show>
      </Show>
      <Show when={user()}>
        <Reminders
          rooms={model.rooms}
          current={() => room()?.room.id}
          open={(id) => void model.openRoom(id)}
        />
      </Show>
      <AppDialogs model={model} />
      <Show when={error()}>
        <div class="toast" role="alert">
          <span>{error()}</span>
          <button class="icon-button" aria-label="Dismiss error" onClick={() => setError('')}>
            <X size={18} />
          </button>
        </div>
      </Show>
    </>
  );
}
