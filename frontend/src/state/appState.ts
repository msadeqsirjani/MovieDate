import { createSignal, onCleanup, onMount } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { api, ApiRequestError, errorText, Job, Media, Room, RoomDetails, Storage, User } from '../api';
import { Session } from '../sync';
import { createImportController } from './imports';

const inviteParam = () => new URLSearchParams(location.hash.slice(1)).get('invite');
const savedInvite = inviteParam() || sessionStorage.getItem('moviedate-invite') || '';
if (savedInvite) sessionStorage.setItem('moviedate-invite', savedInvite);

export function createAppState() {
  const [user, setUser] = createSignal<User>();
  const [loading, setLoading] = createSignal(true);
  const [collections, setCollections] = createStore({
    rooms: [] as Room[],
    media: [] as Media[],
    jobs: [] as Job[],
  });
  const rooms = () => collections.rooms;
  const media = () => collections.media;
  const jobs = () => collections.jobs;
  const [room, setRoom] = createSignal<RoomDetails>();
  const [invite, setInvite] = createSignal(savedInvite);
  const [joinToken, setJoinToken] = createSignal('');
  const [showJoin, setShowJoin] = createSignal(false);
  const [showNew, setShowNew] = createSignal(false);
  const [title, setTitle] = createSignal('Movie night');
  const [error, setError] = createSignal('');
  const [settingsOpen, setSettingsOpen] = createSignal(false);
  const [settingsSession, setSettingsSession] = createSignal<Session>();
  const [storage, setStorage] = createSignal<Storage>();
  const [storageError, setStorageError] = createSignal('');
  const [busy, setBusy] = createSignal(false);
  const [deleteId, setDeleteId] = createSignal<string>();
  const [deleting, setDeleting] = createSignal(false);
  const [dateToRemove, setDateToRemove] = createSignal<Room>();
  const [removingDate, setRemovingDate] = createSignal(false);
  let errorTimer: number | undefined;
  let refreshing: Promise<void> | undefined;
  let failedPolls = 0;
  function notify(message: string) {
    window.clearTimeout(errorTimer);
    setError(message);
    errorTimer = window.setTimeout(() => setError(''), 7000);
  }
  async function refresh(background = false) {
    const account = user();
    if (!account) return;
    if (refreshing) {
      if (background) return;
      await refreshing;
      if (user()?.id === account.id) await refresh();
      return;
    }
    refreshing = (async () => {
      try {
        const [roomList, mediaList, jobList] = await Promise.all([
          api<Room[]>('/rooms'),
          api<Media[]>('/media'),
          api<Job[]>('/jobs'),
        ]);
        if (user()?.id !== account.id) return;
        setCollections(reconcile({ rooms: roomList, media: mediaList, jobs: jobList }));
        failedPolls = 0;
      } catch (error) {
        if (error instanceof ApiRequestError && error.status === 401 && user()?.id === account.id) {
          clearSession();
          return;
        }
        if (!background) notify(errorText(error));
        else if (++failedPolls === 3) notify('Connection interrupted. Retrying…');
      }
    })();
    try {
      await refreshing;
    } finally {
      refreshing = undefined;
    }
  }
  async function openRoom(id: string) {
    try {
      const data = await api<RoomDetails>(`/rooms/${id}`);
      setRoom(data);
      history.replaceState(null, '', `#room=${id}`);
      await refresh();
    } catch (error) {
      notify(errorText(error));
    }
  }
  async function redeem(token: string) {
    if (busy()) return;
    setBusy(true);
    try {
      const fragment = token.trim().split('#invite=').pop() || '';
      const result = await api<{ id: string }>('/invites/redeem', 'POST', { token: fragment });
      setInvite('');
      sessionStorage.removeItem('moviedate-invite');
      setShowJoin(false);
      await openRoom(result.id);
    } catch (error) {
      notify(errorText(error));
      setInvite('');
      sessionStorage.removeItem('moviedate-invite');
      if (inviteParam()) history.replaceState(null, '', location.pathname);
    } finally {
      setBusy(false);
    }
  }
  async function signedIn(value: User) {
    setUser(value);
    await refresh();
    if (invite()) await redeem(invite());
    else {
      const id = new URLSearchParams(location.hash.slice(1)).get('room');
      if (id) await openRoom(id);
    }
  }
  function locationChanged() {
    const token = inviteParam();
    if (token) {
      setInvite(token);
      sessionStorage.setItem('moviedate-invite', token);
      if (user()) void redeem(token);
      return;
    }
    const id = new URLSearchParams(location.hash.slice(1)).get('room');
    if (user() && id && id !== room()?.room.id) void openRoom(id);
    else if (user() && !id && room()) leave();
  }
  onMount(async () => {
    window.addEventListener('hashchange', locationChanged);
    try {
      const value = await api<User>('/auth/me');
      await signedIn(value);
    } catch {
      /* Private session not established. */
    } finally {
      setLoading(false);
    }
  });
  const imports = createImportController(jobs, refresh, notify);
  let nextPoll = 0;
  const poll = window.setInterval(() => {
    if (user() && (imports.active() || performance.now() >= nextPoll)) {
      nextPoll = performance.now() + 2500;
      void refresh(true);
    }
  }, 750);
  onCleanup(() => {
    window.removeEventListener('hashchange', locationChanged);
    window.clearInterval(poll);
    window.clearTimeout(errorTimer);
  });
  function leave() {
    setRoom(undefined);
    history.replaceState(null, '', location.pathname);
    void refresh();
  }
  function clearSession() {
    imports.reset();
    setUser(undefined);
    leave();
    setCollections(reconcile({ rooms: [], media: [], jobs: [] }));
    setSettingsOpen(false);
    setShowJoin(false);
    setShowNew(false);
    setDeleteId(undefined);
    setDateToRemove(undefined);
  }
  async function signOut() {
    try {
      await api('/auth/logout', 'POST', {});
      clearSession();
    } catch (error) {
      notify(errorText(error));
    }
  }
  async function create(event: SubmitEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const result = await api<{ id: string }>('/rooms', 'POST', { title: title() });
      setShowNew(false);
      setTitle('Movie night');
      await openRoom(result.id);
    } catch (error) {
      notify(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  async function settings(session?: Session) {
    setSettingsSession(session);
    setStorage(undefined);
    setStorageError('');
    setSettingsOpen(true);
    try {
      setStorage(await api<Storage>('/settings'));
    } catch (error) {
      setStorageError(errorText(error));
    }
  }
  async function deleteMovie() {
    const id = deleteId();
    if (!id || deleting()) return;
    setDeleting(true);
    try {
      await api(`/media/${id}`, 'DELETE');
      imports.forgetMedia(id);
      setDeleteId(undefined);
      await refresh();
    } catch (error) {
      notify(errorText(error));
    } finally {
      setDeleting(false);
    }
  }

  async function removeDate() {
    const date = dateToRemove();
    if (!date || removingDate()) return;
    setRemovingDate(true);
    try {
      await api(`/rooms/${date.id}`, 'DELETE');
      setDateToRemove(undefined);
      await refresh();
    } catch (error) {
      notify(errorText(error));
    } finally {
      setRemovingDate(false);
    }
  }

  return {
    user,
    loading,
    rooms,
    media,
    jobs,
    imports,
    room,
    invite,
    joinToken,
    setJoinToken,
    showJoin,
    setShowJoin,
    showNew,
    setShowNew,
    title,
    setTitle,
    error,
    setError,
    settingsOpen,
    setSettingsOpen,
    settingsSession,
    storage,
    storageError,
    busy,
    deleteId,
    deleting,
    setDeleteId,
    notify,
    refresh,
    openRoom,
    redeem,
    signedIn,
    leave,
    signOut,
    clearSession,
    create,
    settings,
    deleteMovie,
    dateToRemove,
    setDateToRemove,
    removingDate,
    removeDate,
  };
}
export type AppState = ReturnType<typeof createAppState>;
