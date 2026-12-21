import { createEffect, createSignal, onCleanup } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { activeJob, api, errorText, Job } from '../api';
import { fileFingerprint, transferFile } from './upload';

const stages: Record<string, number> = {
  queued: 0,
  receiving: 1,
  probing: 2,
  preparing: 3,
  ready: 4,
  failed: 4,
  cancelled: 4,
};
const pendingId = 'pending-import';

function mergeJob(server: Job, local: Job): Job {
  // Polls may arrive behind the browser's own upload progress or completion.
  const latest = !activeJob(server) || stages[server.stage] >= stages[local.stage] ? server : local;
  return {
    ...latest,
    received: Math.max(server.received, local.received),
    total: latest.total ?? local.total,
  };
}

export function createImportController(
  serverJobs: () => Job[],
  refresh: () => Promise<void>,
  notify: (message: string) => void,
) {
  const [local, setLocal] = createSignal<Job>();
  const [busy, setBusy] = createSignal(false);
  const [visible, setVisible] = createStore<{ jobs: Job[] }>({ jobs: [] });
  let xhr: XMLHttpRequest | undefined;
  let generation = 0;

  const seenActive = new Set<string>();
  const cleared = new Set<string>();
  const stale = (job: Job) => ['failed', 'cancelled'].includes(job.stage) && !seenActive.has(job.id);

  createEffect(() => {
    const optimistic = local();
    if (optimistic) seenActive.add(optimistic.id);
    for (const job of serverJobs()) {
      if (activeJob(job)) seenActive.add(job.id);
      else if (stale(job) && !cleared.has(job.id)) {
        cleared.add(job.id);
        void api(`/jobs/${job.id}`, 'DELETE').catch(() => undefined);
      }
    }
    const merged = serverJobs()
      .filter((job) => !stale(job))
      .map((job) => (optimistic?.id === job.id ? mergeJob(job, optimistic) : { ...job }));
    if (optimistic && !merged.some((job) => job.id === optimistic.id)) merged.unshift({ ...optimistic });
    setVisible('jobs', reconcile(merged));
    if (!busy() && optimistic && serverJobs().some((job) => job.id === optimistic.id && !activeJob(job))) {
      setLocal(undefined);
    }
  });
  const jobs = () => visible.jobs;
  const current = () => jobs().find(activeJob);
  const active = () => busy() || !!current();
  const resumeAvailable = () =>
    !busy() && !!current()?.resumable && ['queued', 'receiving'].includes(current()!.stage);

  function begin(title: string, source: string, total: number | null) {
    const operation = ++generation;
    setBusy(true);
    setLocal({
      id: pendingId,
      title,
      source,
      stage: 'queued',
      received: 0,
      total,
      error: null,
      media_id: null,
    });
    return operation;
  }

  function failed(operation: number, error: unknown) {
    if (operation !== generation || local()?.stage === 'cancelled') return;
    const message = errorText(error);
    setLocal((job) =>
      job ? { ...job, stage: job.id === pendingId ? 'failed' : job.stage, error: message } : undefined,
    );
    notify(message);
  }

  async function upload(file: File) {
    const previous = resumeAvailable() ? current() : undefined;
    if (active() && !previous) return;
    const operation = previous ? ++generation : begin(file.name, 'Local file', file.size);
    if (previous) {
      setBusy(true);
      setLocal({ ...previous });
    }
    try {
      const fingerprint = await fileFingerprint(file);
      if (
        previous &&
        (previous.title !== file.name.trim() ||
          previous.total !== file.size ||
          (previous.fingerprint && previous.fingerprint !== fingerprint))
      ) {
        throw new Error('Choose the original video file to resume this upload.');
      }
      const job = previous
        ? await api<Job>(`/jobs/${previous.id}`)
        : await api<Job>('/media/uploads', 'POST', {
            title: file.name,
            size: file.size,
            resumable: true,
            fingerprint,
          });
      if (operation !== generation) return;
      setLocal({ ...job, stage: 'receiving' });
      void refresh();
      const result = await transferFile({
        file,
        job,
        active: () => operation === generation && local()?.stage !== 'cancelled',
        request: (request) => {
          xhr = request;
        },
        progress: (value) => {
          if (operation === generation && local()?.stage !== 'cancelled') setLocal(value);
        },
      });
      if (operation === generation) {
        setLocal(result);
        if (result.stage === 'failed') notify(result.error || 'Upload failed.');
      }
    } catch (error) {
      failed(operation, error);
      if (local()?.resumable && local()?.stage === 'probing') {
        try {
          setLocal(await api<Job>(`/jobs/${local()!.id}`));
        } catch {
          setLocal((value) => (value ? { ...value, stage: 'receiving' } : value));
        }
      }
    } finally {
      if (operation === generation) {
        xhr = undefined;
        setBusy(false);
        await refresh();
      }
    }
  }

  async function importUrl(url: string, title?: string) {
    if (active()) return false;
    const operation = begin(title || 'URL import', 'Remote URL', null);
    try {
      const job = await api<Job>('/media/imports', 'POST', { url, title });
      if (operation !== generation) return false;
      setLocal(job);
      return true;
    } catch (error) {
      failed(operation, error);
      return false;
    } finally {
      if (operation === generation) {
        setBusy(false);
        await refresh();
      }
    }
  }

  async function cancel(id: string) {
    if (id === pendingId) return;
    try {
      const result = await api<Job>(`/jobs/${id}/cancel`, 'POST', {});
      if (local()?.id === id) {
        setLocal(result);
        if (result.stage === 'cancelled') xhr?.abort();
      }
      await refresh();
    } catch (error) {
      notify(errorText(error));
    }
  }

  async function dismiss(id: string) {
    try {
      await api(`/jobs/${id}`, 'DELETE');
      if (local()?.id === id) setLocal(undefined);
      await refresh();
    } catch (error) {
      notify(errorText(error));
    }
  }

  function reset() {
    generation++;
    xhr?.abort();
    xhr = undefined;
    setLocal(undefined);
    setBusy(false);
  }
  function forgetMedia(id: string) {
    if (local()?.media_id === id) setLocal(undefined);
  }
  onCleanup(reset);
  return { jobs, current, active, resumeAvailable, upload, importUrl, cancel, dismiss, reset, forgetMedia };
}

export type ImportController = ReturnType<typeof createImportController>;
export function jobPercent(job: Job) {
  return job.total ? Math.min(100, Math.floor((job.received / job.total) * 100)) : undefined;
}
