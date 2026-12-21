export interface User {
  id: string;
  name: string;
}
export interface Participant extends User {
  ready: boolean;
}
export type Phase = 'idle' | 'loading' | 'paused' | 'playing' | 'buffering' | 'ended';
export interface Snapshot {
  v: number;
  epoch: number;
  rev: number;
  phase: Phase;
  media_id: string | null;
  duration_ms: number;
  anchor_ms: number;
  anchor_server_ms: number;
  rate: number;
  intent: boolean;
  participants: Participant[];
  pause_on_buffer: boolean;
}
export interface Room {
  id: string;
  owner: string;
  title: string;
  media_id: string | null;
  position_ms: number;
  expires_at: number;
  updated_at: number;
  scheduled_at?: number | null;
}
export interface WatchEntry {
  id: string;
  title: string;
  watched: boolean;
  votes: string[];
}
export interface Bookmark {
  id: string;
  media_id: string;
  title: string;
  label: string;
  position_ms: number;
}
export interface WatchHistory {
  media_id: string;
  title: string;
  position_ms: number;
  duration_ms: number;
  updated_at: number;
}
export interface ChatMessage {
  id: string;
  user_id: string;
  name: string;
  text: string;
  created_at: number;
}
export type RoomActivity =
  | { kind: 'chat'; message: ChatMessage }
  | { kind: 'reaction'; user_id: string; name: string; emoji: string }
  | { kind: 'presence'; user_id: string; name: string; typing: boolean; away: boolean }
  | { kind: 'read'; user_id: string; message_id: string }
  | { kind: 'signal'; user_id: string; from: string; to: string | null; data: string };
export interface RoomExtras {
  scheduled_at: number | null;
  watchlist: WatchEntry[];
  bookmarks: Bookmark[];
  history: WatchHistory[];
  messages: ChatMessage[];
  reads: Record<string, string>;
}
export interface RoomDetails {
  room: Room;
  members: User[];
  state: Snapshot;
}
export interface Media {
  id: string;
  owner: string;
  title: string;
  source: string;
  original_bytes: number;
  playable_bytes: number;
  duration_ms: number;
  codecs: string;
  has_captions: boolean;
}
export interface MediaTrack {
  id: string;
  kind: 'audio' | 'subtitles';
  label: string;
  language: string;
  src: string;
  uploaded: boolean;
}
export interface Job {
  id: string;
  title: string;
  source: string;
  stage: string;
  received: number;
  total: number | null;
  error: string | null;
  media_id: string | null;
  resumable?: boolean;
  fingerprint?: string | null;
}
export interface AccessUrl {
  label: string;
  url: string;
}
export interface Storage {
  used_bytes: number;
  max_bytes: number;
  quota_bytes: number;
  addresses: AccessUrl[];
  ice_servers: RTCIceServer[];
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, method = 'GET', data?: unknown): Promise<T> {
  const response = await fetch('/api/v1' + path, {
    method,
    credentials: 'same-origin',
    headers: data === undefined ? undefined : { 'Content-Type': 'application/json' },
    body: data === undefined ? undefined : JSON.stringify(data),
  });
  if (!response.ok) {
    const body = await response.json().catch(() => ({}));
    throw new ApiRequestError(body.error || 'Request failed. Please try again.', response.status);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : 'Something went wrong.';
}
export function time(ms: number) {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours
    ? `${hours}:${String(minutes % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
    : `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}
export function size(bytes: number) {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
  if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${bytes} B`;
}
export const activeJob = (job: Job) => ['queued', 'receiving', 'probing', 'preparing'].includes(job.stage);
