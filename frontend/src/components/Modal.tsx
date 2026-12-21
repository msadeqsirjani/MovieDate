import { createSignal, onCleanup, onMount, JSX, Show, splitProps } from 'solid-js';
import { Eye, EyeOff, X } from 'lucide-solid';

export function Modal(props: {
  title: string;
  description?: string;
  size?: 'small' | 'medium' | 'large';
  close: () => void;
  children: JSX.Element;
}) {
  let dialog!: HTMLElement;
  const key = (event: KeyboardEvent) => {
    if (event.key === 'Escape') props.close();
  };
  window.addEventListener('keydown', key);
  onCleanup(() => window.removeEventListener('keydown', key));
  onMount(() => {
    if (!dialog.contains(document.activeElement)) dialog.focus({ preventScroll: true });
  });
  return (
    <div class="modal-backdrop" onClick={props.close}>
      <section
        ref={dialog}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label={props.title}
        class={`modal dialog-${props.size ?? 'small'}`}
        onClick={(event) => event.stopPropagation()}
      >
        <div class="modal-head">
          <h2>{props.title}</h2>
          <button class="dialog-close" aria-label="Close dialog" title="Close" onClick={props.close}>
            <X size={20} />
          </button>
        </div>
        <Show when={props.description}>
          <p class="dialog-description">{props.description}</p>
        </Show>
        {props.children}
      </section>
    </div>
  );
}

export function Field(
  props: { label: string; children?: JSX.Element } & JSX.InputHTMLAttributes<HTMLInputElement>,
) {
  const [local, input] = splitProps(props, ['label', 'children']);
  return (
    <label class="field">
      <input placeholder=" " {...input} />
      <span class="field-label">{local.label}</span>
      {local.children}
    </label>
  );
}

export function PasswordField(props: {
  label: string;
  value: string;
  onInput: (value: string) => void;
  autocomplete: string;
  autofocus?: boolean;
  minLength?: number;
  placeholder?: string;
}) {
  const [visible, setVisible] = createSignal(false);
  return (
    <div class="password-field">
      <Field
        label={props.label}
        type={visible() ? 'text' : 'password'}
        autocomplete={props.autocomplete}
        autofocus={props.autofocus}
        minLength={props.minLength}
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
