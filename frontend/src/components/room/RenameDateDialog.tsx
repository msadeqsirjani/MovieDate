import { createSignal, Show } from 'solid-js';
import { api, errorText } from '../../api';
import { Field, Modal } from '../Modal';

export function RenameDateDialog(props: {
  id: string;
  title: string;
  close: () => void;
  renamed: (title: string) => void;
}) {
  const [title, setTitle] = createSignal(props.title);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  async function save(event: SubmitEvent) {
    event.preventDefault();
    const next = title().trim();
    if (!next || next === props.title) return props.close();
    setBusy(true);
    setError('');
    try {
      await api(`/rooms/${props.id}`, 'PATCH', { title: next });
      props.renamed(next);
      props.close();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal
      title="Rename date"
      description="Both of you will see the new name."
      close={() => !busy() && props.close()}
    >
      <form class="modal-form" onSubmit={save}>
        <Field
          label="Date name"
          autofocus
          required
          maxlength={80}
          value={title()}
          onInput={(event) => setTitle(event.currentTarget.value)}
        />
        <Show when={error()}>
          <p class="form-error" role="alert">
            {error()}
          </p>
        </Show>
        <div class="modal-actions">
          <button type="button" class="button secondary" disabled={busy()} onClick={props.close}>
            Cancel
          </button>
          <button class="button primary" disabled={busy() || !title().trim()}>
            {busy() ? 'Saving…' : 'Save'}
          </button>
        </div>
      </form>
    </Modal>
  );
}
