import { Show, createSignal } from 'solid-js';
import { Link, Upload } from 'lucide-solid';
import { ImportController } from '../../state/imports';
import { JobList } from './JobList';

export function ImportForm(props: { imports: ImportController }) {
  const [linkOpen, setLinkOpen] = createSignal(false);
  const [url, setUrl] = createSignal('');
  const [urlTitle, setUrlTitle] = createSignal('');
  const [drag, setDrag] = createSignal(false);
  let input!: HTMLInputElement;
  const active = props.imports.active;
  const resume = props.imports.resumeAvailable;
  function upload(file?: File) {
    if (!file || (active() && !resume())) return;
    void props.imports.upload(file);
    if (input) input.value = '';
  }
  async function importUrl(event: SubmitEvent) {
    event.preventDefault();
    if (await props.imports.importUrl(url(), urlTitle() || undefined)) {
      setUrl('');
      setUrlTitle('');
    }
  }
  return (
    <section
      class="import-area"
      classList={{ dragging: drag() }}
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        upload(e.dataTransfer?.files[0]);
      }}
    >
      <div class="import-actions">
        <button
          class="tonal-button"
          aria-label="Upload file"
          disabled={active() && !resume()}
          onClick={() => input.click()}
        >
          <Upload size={18} />
          <span>{resume() ? 'Resume upload' : 'Upload video'}</span>
        </button>
        <button
          class="outline-button"
          aria-label="From URL"
          aria-expanded={linkOpen()}
          classList={{ selected: linkOpen() }}
          onClick={() => setLinkOpen(!linkOpen())}
        >
          <Link size={18} />
          <span>From link</span>
        </button>
      </div>
      <p class="import-hint">
        {drag() ? 'Drop to upload' : 'MP4, MKV, MOV, WebM or AVI. You can also drop a file here.'}
      </p>
      <input
        type="file"
        ref={input!}
        class="sr-only"
        accept="video/*,.mkv,.avi,.mov,.webm,.mp4"
        onChange={(e) => upload(e.currentTarget.files?.[0])}
      />
      <Show when={linkOpen()}>
        <form class="url-form" onSubmit={importUrl}>
          <label class="sr-only" for="url">
            Media URL
          </label>
          <input
            id="url"
            type="url"
            required
            placeholder="https://…/movie.mp4"
            value={url()}
            onInput={(e) => setUrl(e.currentTarget.value)}
            disabled={active()}
          />
          <input
            aria-label="Optional movie title"
            placeholder="Title (optional)"
            value={urlTitle()}
            onInput={(e) => setUrlTitle(e.currentTarget.value)}
            disabled={active()}
          />
          <button class="tonal-button" disabled={active()}>
            Import movie
          </button>
        </form>
      </Show>
      <JobList imports={props.imports} />
    </section>
  );
}
