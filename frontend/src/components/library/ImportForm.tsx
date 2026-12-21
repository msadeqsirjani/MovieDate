import { Show, createSignal } from 'solid-js';
import { Link, Upload } from 'lucide-solid';
import { ImportController } from '../../state/imports';
import { JobList } from './JobList';
import { Field } from '../Modal';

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
    // Keep the link so a failed import can be retried or corrected.
    await props.imports.importUrl(url(), urlTitle() || undefined);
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
        <form class="url-form stack-form" onSubmit={importUrl}>
          <Field
            label="Media URL"
            type="url"
            required
            value={url()}
            onInput={(e) => setUrl(e.currentTarget.value)}
            disabled={active()}
          />
          <p class="field-hint">A video file link, or a page on YouTube, Vimeo and other video sites.</p>
          <Field
            label="Title (optional)"
            aria-label="Optional movie title"
            value={urlTitle()}
            onInput={(e) => setUrlTitle(e.currentTarget.value)}
            disabled={active()}
          />
          <button class="button primary form-submit" disabled={active() || !url().trim()}>
            <Link size={18} /> Import movie
          </button>
        </form>
      </Show>
      <JobList imports={props.imports} />
    </section>
  );
}
