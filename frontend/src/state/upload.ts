import { api, Job } from '../api';

const CHUNK_SIZE = 4 * 1024 * 1024;
export async function fileFingerprint(file: File) {
  const edge = 65536;
  let hash = 2166136261;
  for (const slice of [file.slice(0, edge), file.slice(Math.max(0, file.size - edge))]) {
    for (const byte of new Uint8Array(await slice.arrayBuffer())) hash = Math.imul(hash ^ byte, 16777619);
  }
  return `${file.size}-${(hash >>> 0).toString(16)}`;
}

interface TransferOptions {
  file: File;
  job: Job;
  active: () => boolean;
  request: (xhr: XMLHttpRequest) => void;
  progress: (job: Job) => void;
}
function sendChunk(options: TransferOptions, job: Job, start: number, end: number, resumable: boolean) {
  return new Promise<Job>((resolve, reject) => {
    const request = new XMLHttpRequest();
    options.request(request);
    request.open(resumable ? 'PATCH' : 'PUT', `/api/v1/jobs/${job.id}/upload`);
    if (resumable) {
      request.setRequestHeader('Upload-Offset', String(start));
      request.setRequestHeader('Upload-Length', String(end - start));
    }
    request.upload.onprogress = (event) => {
      if (options.active()) options.progress({ ...job, stage: 'receiving', received: start + event.loaded });
    };
    request.onload = () => {
      try {
        const result = JSON.parse(request.responseText);
        if (request.status < 200 || request.status >= 300)
          reject(new Error(result.error || 'Upload failed.'));
        else resolve(result as Job);
      } catch {
        reject(new Error('Invalid upload response.'));
      }
    };
    request.onerror = () => reject(new Error('Upload connection interrupted.'));
    request.ontimeout = () => reject(new Error('Upload timed out.'));
    request.onabort = () => reject(new Error('Upload cancelled.'));
    request.send(options.file.slice(start, end));
  });
}

export async function transferFile(options: TransferOptions): Promise<Job> {
  let job = options.job;
  if (!job.resumable) return sendChunk(options, job, 0, options.file.size, false);
  let failures = 0;
  while (job.received < options.file.size) {
    if (!options.active()) throw new Error('Upload cancelled.');
    try {
      const start = job.received;
      job = await sendChunk(
        options,
        job,
        job.received,
        Math.min(job.received + CHUNK_SIZE, options.file.size),
        true,
      );
      if (job.received <= start) throw new Error('The server did not advance the upload offset.');
      failures = 0;
      options.progress(job);
    } catch (error) {
      if (!options.active() || ++failures > 2) throw error;
      await new Promise((resolve) => window.setTimeout(resolve, failures * 750));
      if (!options.active()) throw error;
      job = await api<Job>(`/jobs/${job.id}`);
      if (!['queued', 'receiving'].includes(job.stage)) return job;
      options.progress(job);
    }
  }
  if (!options.active()) throw new Error('Upload cancelled.');
  options.progress({ ...job, stage: 'probing' });
  return api<Job>(`/jobs/${job.id}/complete`, 'POST', {});
}
