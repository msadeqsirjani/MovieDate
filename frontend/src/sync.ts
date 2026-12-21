import { batch, createSignal, onCleanup } from 'solid-js';
import { RoomActivity, Snapshot } from './api';

type ClockSample = { delay: number; offset: number };
export type PeerState = { typing: boolean; away: boolean };
export type SignalEvent = Extract<RoomActivity, { kind: 'signal' }>;
type Command =
  | { action: 'play' | 'countdown' | 'pause' | 'end' }
  | { action: 'seek'; position_ms: number }
  | { action: 'rate'; rate: number }
  | { action: 'buffer_policy'; pause: boolean };

function sameSnapshot(a: Snapshot, b: Snapshot) {
  return (
    a.epoch === b.epoch &&
    a.rev === b.rev &&
    a.phase === b.phase &&
    a.media_id === b.media_id &&
    a.duration_ms === b.duration_ms &&
    a.anchor_ms === b.anchor_ms &&
    a.anchor_server_ms === b.anchor_server_ms &&
    a.rate === b.rate &&
    a.intent === b.intent &&
    a.pause_on_buffer === b.pause_on_buffer &&
    a.participants.length === b.participants.length &&
    a.participants.every((participant, index) => {
      const other = b.participants[index];
      return (
        participant.id === other.id && participant.name === other.name && participant.ready === other.ready
      );
    })
  );
}

export function createSession(
  room: string,
  initial: Snapshot,
  onError: (message: string) => void,
  onClosed: () => void,
  onSignedOut: () => void,
) {
  const [state, setState] = createSignal(initial, { equals: sameSnapshot });
  const [connected, setConnected] = createSignal(false);
  const [pending, setPending] = createSignal(false);
  const [offset, setOffset] = createSignal<number>();
  const [latency, setLatency] = createSignal<number>();
  const [activity, setActivity] = createSignal<RoomActivity>();
  const [connection, setConnection] = createSignal<string>();
  const [peers, setPeers] = createSignal<Record<string, PeerState>>({});
  const signalHandlers = new Set<(event: SignalEvent) => void>();
  const typingTimers = new Map<string, number>();
  let away = document.hidden;
  let typing = false;
  let ws: WebSocket | undefined;
  let retry: number | undefined;
  let closed = false;
  let samples: ClockSample[] = [];
  let pendingId: string | undefined;
  let commandTimer: number | undefined;
  let lastReady = '';
  function applySnapshot(snapshot: Snapshot, reconnect = false) {
    const current = state();
    if (
      !reconnect &&
      (snapshot.epoch < current.epoch || (snapshot.epoch === current.epoch && snapshot.rev < current.rev))
    )
      return;
    if (reconnect || snapshot.epoch !== current.epoch || snapshot.rev !== current.rev) lastReady = '';
    setState(snapshot);
  }
  const send = (message: object) => {
    if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ v: 1, ...message }));
  };
  function ping() {
    send({ type: 'ping', c0: performance.now() });
  }
  function recheckClock() {
    samples = [];
    // Keep the existing estimate while measuring a new one. Focus changes
    // should not pause an otherwise healthy player.
    ping();
  }
  function connect() {
    if (closed) return;
    const socket = new WebSocket(
      `${location.protocol === 'https:' ? 'wss:' : 'ws:'}//${location.host}/api/v1/rooms/${room}/ws`,
    );
    ws = socket;
    socket.onopen = () => {
      if (closed || ws !== socket) return;
      samples = [];
      setOffset(undefined);
      lastReady = '';
      ping();
    };
    socket.onmessage = (event) => {
      if (closed || ws !== socket) return;
      let message;
      try {
        message = JSON.parse(event.data);
      } catch {
        return;
      }
      if (message.v !== 1) return;
      if (message.type === 'state') {
        // The first snapshot after a reconnect replaces the previous clock epoch.
        batch(() => {
          applySnapshot(message, !connected());
          setConnected(true);
        });
      } else if (message.type === 'pong') {
        const c3 = performance.now();
        const delay = c3 - message.c0 - (message.s2 - message.s1);
        const estimate = (message.s1 - message.c0 + (message.s2 - c3)) / 2;
        if (Number.isFinite(delay) && Number.isFinite(estimate) && delay >= -2 && delay < 2000) {
          samples.push({ delay, offset: estimate });
          if (samples.length > 20) samples.shift();
          const best = [...samples]
            .sort((a, b) => a.delay - b.delay)
            .slice(0, 5)
            .map((sample) => sample.offset)
            .sort((a, b) => a - b);
          setOffset(best[Math.floor(best.length / 2)]);
          setLatency(Math.max(0, Math.min(...samples.map((sample) => sample.delay))));
        }
      } else if (message.type === 'ack' || message.type === 'reject') {
        if (message.id === pendingId) {
          window.clearTimeout(commandTimer);
          pendingId = undefined;
          setPending(false);
        }
        if (message.type === 'reject') onError(message.error);
      } else if (message.type === 'error') onError(message.error);
      else if (message.type === 'closed') onClosed();
      else if (message.type === 'signed_out') onSignedOut();
      else if (message.type === 'welcome') {
        setConnection(message.connection);
        sendPresence();
      } else if (message.type === 'activity') {
        const event = message.event as RoomActivity;
        if (event.kind === 'signal') signalHandlers.forEach((handler) => handler(event));
        else if (event.kind === 'presence') updatePeer(event.user_id, event.typing, event.away);
        else {
          if (event.kind === 'chat')
            updatePeer(event.message.user_id, false, peers()[event.message.user_id]?.away ?? false);
          setActivity(event);
        }
      }
    };
    socket.onclose = () => {
      if (closed || ws !== socket) return;
      setConnected(false);
      window.clearTimeout(commandTimer);
      setPending(false);
      pendingId = undefined;
      setOffset(undefined);
      setLatency(undefined);
      if (!closed) retry = window.setTimeout(connect, 1500);
    };
    socket.onerror = () => socket.close();
  }
  const timer = window.setInterval(ping, 2000);
  const visibility = () => {
    if (!document.hidden) recheckClock();
    if (away !== document.hidden) {
      away = document.hidden;
      sendPresence();
    }
  };
  window.addEventListener('pageshow', recheckClock);
  document.addEventListener('visibilitychange', visibility);
  connect();
  onCleanup(() => {
    closed = true;
    typingTimers.forEach((timer) => window.clearTimeout(timer));
    window.clearTimeout(retry);
    window.clearInterval(timer);
    window.clearTimeout(commandTimer);
    ws?.close();
    window.removeEventListener('pageshow', recheckClock);
    document.removeEventListener('visibilitychange', visibility);
  });

  function command(action: Command) {
    if (!connected()) {
      onError('Reconnecting to your date. Try again in a moment.');
      return;
    }
    const id = globalThis.crypto?.randomUUID?.() || Math.random().toString(36).slice(2) + Date.now();
    pendingId = id;
    setPending(true);
    window.clearTimeout(commandTimer);
    commandTimer = window.setTimeout(() => {
      pendingId = undefined;
      setPending(false);
      onError('The screening did not respond. Reconnecting…');
      ws?.close();
    }, 6000);
    send({ type: 'command', id, epoch: state().epoch, seen_rev: state().rev, ...action });
  }
  function chat(text: string) {
    if (!connected()) return false;
    send({ type: 'chat', text });
    return true;
  }
  function updatePeer(user: string, isTyping: boolean, isAway: boolean) {
    window.clearTimeout(typingTimers.get(user));
    if (isTyping)
      typingTimers.set(
        user,
        window.setTimeout(() => updatePeer(user, false, peers()[user]?.away ?? false), 6000),
      );
    setPeers((current) => ({ ...current, [user]: { typing: isTyping, away: isAway } }));
  }
  function sendPresence() {
    send({ type: 'presence', typing, away });
  }
  function setTyping(value: boolean) {
    if (value === typing) return;
    typing = value;
    sendPresence();
  }
  function markRead(messageId: string) {
    send({ type: 'read', message_id: messageId });
  }
  function signal(to: string | null, data: object) {
    if (!connected()) return false;
    send({ type: 'signal', to, data: JSON.stringify(data) });
    return true;
  }
  function onSignal(handler: (event: SignalEvent) => void) {
    signalHandlers.add(handler);
    return () => signalHandlers.delete(handler);
  }
  function react(emoji: string) {
    if (connected()) send({ type: 'reaction', emoji });
  }
  function ready(ready: boolean) {
    if (!connected()) return;
    const current = state();
    const key = `${current.epoch}/${current.rev}/${ready}`;
    if (key === lastReady) return;
    lastReady = key;
    send({ type: 'ready', epoch: current.epoch, rev: current.rev, ready });
  }
  function now() {
    const value = offset();
    return value === undefined ? undefined : performance.now() + value;
  }
  function position() {
    const snapshot = state(),
      server = now();
    const elapsed =
      snapshot.phase === 'playing' && server !== undefined
        ? Math.max(0, server - snapshot.anchor_server_ms) * snapshot.rate
        : 0;
    return Math.min(snapshot.duration_ms, snapshot.anchor_ms + elapsed);
  }
  return {
    state,
    connected,
    pending,
    command,
    ready,
    now,
    position,
    applySnapshot,
    latency,
    activity,
    chat,
    react,
    connection,
    peers,
    setTyping,
    markRead,
    signal,
    onSignal,
  };
}
export type Session = ReturnType<typeof createSession>;
