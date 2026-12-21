import { Show, For } from 'solid-js';
import { Check, CircleAlert, X } from 'lucide-solid';
import { activeJob, size } from '../../api';
import { ImportController, jobPercent } from '../../state/imports';

export function JobList(props: { imports: ImportController }) {
  const jobs = () =>
    [...props.imports.jobs()].sort((a, b) => Number(activeJob(b)) - Number(activeJob(a))).slice(0, 3);
  const labels: Record<string, string> = {
    queued: 'Starting import',
    receiving: 'Receiving movie',
    probing: 'Checking video',
    preparing: 'Preparing playback',
    ready: 'Ready to watch',
    failed: 'Import failed',
    cancelled: 'Cancelled',
  };
  return (
    <div class="job-list">
      <For each={jobs()}>
        {(job) => {
          const percent = () => jobPercent(job);
          const transferring = () => job.stage === 'queued' || job.stage === 'receiving';
          const status = () =>
            props.imports.resumeAvailable() && props.imports.current()?.id === job.id
              ? 'Upload paused'
              : job.stage === 'receiving'
                ? job.source === 'Local file'
                  ? 'Uploading movie'
                  : 'Downloading movie'
                : labels[job.stage] || job.stage;
          return (
            <div
              class="job-row"
              classList={{ 'job-ready': job.stage === 'ready', 'job-failed': job.stage === 'failed' }}
            >
              <span class="job-icon">
                <Show
                  when={job.stage === 'ready'}
                  fallback={
                    <Show when={job.stage === 'failed'} fallback={<span class="job-spinner" />}>
                      <CircleAlert size={18} />
                    </Show>
                  }
                >
                  <Check size={18} />
                </Show>
              </span>
              <span class="job-body">
                <strong title={job.title}>{job.title}</strong>
                <span class="job-status">
                  <span>{status()}</span>
                  <Show when={transferring() && percent() !== undefined}>
                    <span>· {percent()}%</span>
                  </Show>
                  <Show when={activeJob(job) && job.total}>
                    <span class="job-size">
                      · {size(job.received)} of {size(job.total!)}
                    </span>
                  </Show>
                </span>
                <Show when={activeJob(job)}>
                  <Show
                    when={transferring() && percent() !== undefined}
                    fallback={<progress aria-label="Import progress" max="100" />}
                  >
                    <progress aria-label="Import progress" max="100" value={percent() ?? 0} />
                  </Show>
                </Show>
                <Show when={job.error}>
                  <small class="job-error">{job.error}</small>
                </Show>
              </span>
              <Show when={!activeJob(job) && job.id !== 'pending-import'}>
                <button
                  class="row-icon"
                  title="Remove from list"
                  aria-label={`Remove ${job.title} from list`}
                  onClick={() => props.imports.dismiss(job.id)}
                >
                  <X size={17} />
                </button>
              </Show>
              <Show when={activeJob(job) && job.id !== 'pending-import'}>
                <button
                  class="row-icon"
                  title="Cancel import"
                  aria-label="Cancel import"
                  onClick={() => props.imports.cancel(job.id)}
                >
                  <X size={17} />
                </button>
              </Show>
            </div>
          );
        }}
      </For>
    </div>
  );
}
