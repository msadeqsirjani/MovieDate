import { Show, createSignal } from 'solid-js';
import { Heart, LoaderCircle } from 'lucide-solid';
import { api, errorText, User } from '../api';
import { Brand } from '../components/Brand';
import { Field, PasswordField } from '../components/Modal';
import cinemaImage from '../assets/cinema.webp';

export function AuthPage(props: { done: (user: User) => void; invite: boolean }) {
  const [register, setRegister] = createSignal(props.invite);
  const [name, setName] = createSignal('');
  const [password, setPassword] = createSignal('');
  const [code, setCode] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  async function submit(event: SubmitEvent) {
    event.preventDefault();
    setError('');
    setBusy(true);
    try {
      const user = await api<User>(register() ? '/auth/register' : '/auth/login', 'POST', {
        name: name(),
        password: password(),
        registration_code: code() || undefined,
      });
      props.done(user);
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  return (
    <main class="auth-layout">
      <section class="auth-story">
        <div class="auth-brand">
          <Brand />
        </div>
        <img class="auth-image" src={cinemaImage} alt="" />
        <div class="auth-story-copy">
          <h1>
            One movie.
            <br />
            Two seats.
          </h1>
        </div>
      </section>
      <section class="auth-side">
        <div class="auth-form-wrap">
          <div class="mobile-brand">
            <Brand />
          </div>
          <Show when={props.invite}>
            <p class="invite-banner">
              <Heart size={17} /> You're invited to a movie date.
            </p>
          </Show>
          <h2>{register() ? 'Create your account' : 'Welcome back'}</h2>
          <form class="auth-form stack-form" onSubmit={submit}>
            <Field
              label="Username"
              required
              autocomplete="username"
              value={name()}
              onInput={(e) => setName(e.currentTarget.value)}
              minLength={2}
              maxLength={40}
            />
            <PasswordField
              label="Password"
              autocomplete={register() ? 'new-password' : 'current-password'}
              value={password()}
              onInput={setPassword}
              minLength={register() ? 8 : 1}
            />
            <Show when={register()}>
              <p class="field-hint">Use at least 8 characters.</p>
              <Field
                label="Registration code (if required)"
                value={code()}
                onInput={(e) => setCode(e.currentTarget.value)}
              />
            </Show>
            <Show when={error()}>
              <p role="alert" class="form-error">
                {error()}
              </p>
            </Show>
            <button class="button primary form-submit" disabled={busy()}>
              {busy() ? <LoaderCircle class="spin" size={18} /> : register() ? 'Create account' : 'Sign in'}
            </button>
          </form>
          <p class="auth-switch">
            {register() ? 'Already have an account?' : 'New to MovieDate?'}{' '}
            <button
              class="text-button"
              onClick={() => {
                setRegister(!register());
                setError('');
              }}
            >
              {register() ? 'Sign in' : 'Create an account'}
            </button>
          </p>
        </div>
      </section>
    </main>
  );
}
