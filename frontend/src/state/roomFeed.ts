import { createEffect, createSignal, onCleanup } from 'solid-js';
import { User } from '../api';
import { Session } from '../sync';
import { chime } from './chime';
import { systemNotify } from '../components/settings/NotificationPreference';

export type FeedKind = 'join' | 'leave' | 'chat' | 'offline' | 'online' | 'away' | 'back';
export interface FeedItem {
  id: number;
  kind: FeedKind;
  name: string;
  text?: string;
}

const lifetime: Record<FeedKind, number> = {
  join: 6000,
  leave: 6000,
  chat: 7000,
  offline: 0,
  online: 3500,
  away: 5000,
  back: 4000,
};

export function createRoomFeed(session: Session, user: User, chatOpen: () => boolean) {
  const [items, setItems] = createSignal<FeedItem[]>([]);
  const [unread, setUnread] = createSignal(0);
  const timers = new Map<number, number>();
  let sequence = 0;

  function dismiss(id: number) {
    window.clearTimeout(timers.get(id));
    timers.delete(id);
    setItems((current) => current.filter((item) => item.id !== id));
  }
  function push(item: Omit<FeedItem, 'id'>) {
    const id = ++sequence;
    setItems((current) => {
      const kept = current.filter((entry) => entry.kind !== 'offline' && entry.kind !== 'online');
      const next = [...(item.kind === 'offline' || item.kind === 'online' ? kept : current), { ...item, id }];
      for (const stale of next.slice(0, -3)) {
        window.clearTimeout(timers.get(stale.id));
        timers.delete(stale.id);
      }
      return next.slice(-3);
    });
    if (lifetime[item.kind])
      timers.set(
        id,
        window.setTimeout(() => dismiss(id), lifetime[item.kind]),
      );
  }

  let baseline: Map<string, string> | undefined;
  let wasConnected = false;
  let lost = false;
  createEffect(() => {
    const connected = session.connected();
    const participants = session.state().participants;
    if (!connected) {
      baseline = undefined;
      if (wasConnected) {
        lost = true;
        push({ kind: 'offline', name: user.name });
      }
      wasConnected = false;
      return;
    }
    if (lost) push({ kind: 'online', name: user.name });
    lost = false;
    wasConnected = true;
    const current = new Map(
      participants.filter((person) => person.id !== user.id).map((person) => [person.id, person.name]),
    );
    if (!baseline) {
      baseline = current;
      return;
    }
    for (const [id, name] of current) {
      if (baseline.has(id)) continue;
      push({ kind: 'join', name });
      chime('join');
      systemNotify(`${name} joined your movie date.`);
    }
    for (const [id, name] of baseline) {
      if (current.has(id)) continue;
      push({ kind: 'leave', name });
      chime('leave');
      systemNotify(`${name} left your movie date.`);
    }
    baseline = current;
  });

  const seen = new Set<string>();
  createEffect(() => {
    const event = session.activity();
    if (event?.kind !== 'chat' || event.message.user_id === user.id || seen.has(event.message.id)) return;
    seen.add(event.message.id);
    chime('message');
    if (chatOpen()) return;
    setUnread((count) => count + 1);
    push({ kind: 'chat', name: event.message.name, text: event.message.text });
  });
  createEffect(() => {
    if (chatOpen()) {
      setUnread(0);
      setItems((current) => current.filter((item) => item.kind !== 'chat'));
    }
  });

  const awayState = new Map<string, boolean>();
  createEffect(() => {
    const peers = session.peers();
    const present = session.state().participants;
    for (const [id, state] of Object.entries(peers)) {
      if (id === user.id) continue;
      const before = awayState.get(id) ?? false;
      awayState.set(id, state.away);
      const person = present.find((participant) => participant.id === id);
      if (!person || before === state.away) continue;
      push({ kind: state.away ? 'away' : 'back', name: person.name });
    }
  });

  onCleanup(() => timers.forEach((timer) => window.clearTimeout(timer)));
  return { items, unread, dismiss };
}
export type RoomFeed = ReturnType<typeof createRoomFeed>;
