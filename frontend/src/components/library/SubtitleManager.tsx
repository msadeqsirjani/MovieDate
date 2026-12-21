import { createSignal, For, onMount, Show } from 'solid-js';
import { Captions, Trash2, Upload } from 'lucide-solid';
import { api, errorText, Media, MediaTrack } from '../../api';
import { trackLabel } from '../../player/tracks';
import { Field, Modal } from '../Modal';
import { Dropdown } from '../Dropdown';

export function SubtitleManager(props: { media: Media; close: () => void }) {
  const [tracks, setTracks] = createSignal<MediaTrack[]>([]);
  const [label, setLabel] = createSignal('');
  const [language, setLanguage] = createSignal('en');
  const [file, setFile] = createSignal<File>();
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal('');
  let input!: HTMLInputElement;
  const root = `/media/${props.media.id}`;
  const refresh = async () => {
    try {
      setTracks((await api<MediaTrack[]>(root + '/tracks')).filter((track) => track.kind === 'subtitles'));
    } catch (error) {
      setError(errorText(error));
    }
  };
  onMount(refresh);
  async function upload(event: SubmitEvent) {
    event.preventDefault();
    const source = file();
    if (!source || busy()) return;
    setBusy(true);
    setError('');
    try {
      if (source.size > 1024 * 1024) throw new Error('Choose an SRT or WebVTT file under 1 MiB.');
      await api(root + '/subtitles', 'POST', {
        label: label().trim() || source.name.replace(/\.(srt|vtt)$/i, ''),
        language: language(),
        text: await source.text(),
      });
      setFile(undefined);
      setLabel('');
      input.value = '';
      window.dispatchEvent(new Event('moviedate-tracks'));
      await refresh();
    } catch (error) {
      setError(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  async function remove(id: string) {
    try {
      await api(root + '/tracks/' + id, 'DELETE');
      window.dispatchEvent(new Event('moviedate-tracks'));
      await refresh();
    } catch (error) {
      setError(errorText(error));
    }
  }
  return (
    <Modal title="Subtitles" description={props.media.title} close={props.close}>
      <form class="modal-form" onSubmit={upload}>
        <label class="file-pick" classList={{ chosen: !!file() }}>
          <input
            type="file"
            ref={input!}
            aria-label="Subtitle file"
            accept=".srt,.vtt,text/vtt"
            required
            onChange={(event) => setFile(event.currentTarget.files?.[0])}
          />
          <Upload size={19} />
          <span>
            <strong>{file()?.name ?? 'Choose a subtitle file'}</strong>
            <small>{file() ? 'Tap to choose another' : 'SRT or WebVTT, up to 1 MiB'}</small>
          </span>
        </label>
        <Field
          label="Label"
          value={label()}
          onInput={(event) => setLabel(event.currentTarget.value)}
          maxlength={80}
        />
        <Dropdown
          label="Subtitle language"
          value={language()}
          onChange={setLanguage}
          options={[
            ['en', 'English'],
            ['fa', 'Persian'],
            ['es', 'Spanish'],
            ['fr', 'French'],
            ['de', 'German'],
            ['ar', 'Arabic'],
            ['tr', 'Turkish'],
            ['it', 'Italian'],
            ['ja', 'Japanese'],
            ['ko', 'Korean'],
            ['zh', 'Chinese'],
            ['ru', 'Russian'],
            ['und', 'Unspecified'],
          ].map(([value, label]) => ({ value, label }))}
        />
        <div class="modal-actions">
          <button type="button" class="button secondary" onClick={props.close}>
            Close
          </button>
          <button class="button primary" disabled={!file() || busy()}>
            {busy() ? 'Uploading…' : 'Add subtitles'}
          </button>
        </div>
      </form>
      <Show when={error()}>
        <p role="alert" class="form-error">
          {error()}
        </p>
      </Show>
      <Show when={tracks().length}>
        <p class="dialog-label">Available subtitles</p>
        <ul class="plain-list">
          <For each={tracks()}>
            {(track) => (
              <li class="list-row">
                <span class="subtitle-row">
                  <Captions size={18} />
                  {trackLabel(track)}
                </span>
                <Show when={track.uploaded}>
                  <button
                    class="row-remove"
                    title="Remove subtitle"
                    aria-label={`Remove ${track.label}`}
                    onClick={() => void remove(track.id)}
                  >
                    <Trash2 size={18} />
                  </button>
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </Modal>
  );
}
