import { onCleanup, onMount, JSX, Show, splitProps } from 'solid-js';
import { X } from 'lucide-solid';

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
