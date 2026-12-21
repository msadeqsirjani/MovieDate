import { createEffect, createSignal, on, onCleanup } from 'solid-js';
import { api, Storage } from '../api';
import { Session, SignalEvent } from '../sync';

type Message =
  | { t: 'hello'; camera: boolean }
  | { t: 'description'; description: RTCSessionDescriptionInit }
  | { t: 'candidate'; candidate: RTCIceCandidateInit }
  | { t: 'bye' };

interface Peer {
  pc: RTCPeerConnection;
  user: string;
  polite: boolean;
  makingOffer: boolean;
  ignoreOffer: boolean;
}
export interface RemoteVideo {
  connection: string;
  user: string;
  stream: MediaStream;
}

export const callSupported = () =>
  typeof window !== 'undefined' &&
  window.isSecureContext &&
  !!navigator.mediaDevices?.getUserMedia &&
  typeof RTCPeerConnection !== 'undefined';

export function callUnavailableReason() {
  if (!window.isSecureContext) {
    const secure =
      location.protocol === 'http:' && location.port === '8080'
        ? ` Try https://${location.hostname}:8443.`
        : '';
    return `Your browser only allows the camera on a secure (https) address.${secure}`;
  }
  if (!navigator.mediaDevices?.getUserMedia) return 'This browser cannot use the camera.';
  return '';
}

/** Polite peers yield during offer collisions (perfect negotiation). */
export const isPolite = (mine: string, theirs: string) => mine > theirs;

export function createCall(session: Session, onError: (message: string) => void) {
  const [local, setLocal] = createSignal<MediaStream>();
  const [micOn, setMicOn] = createSignal(true);
  const [remotes, setRemotes] = createSignal<RemoteVideo[]>([]);
  const [starting, setStarting] = createSignal(false);
  const peers = new Map<string, Peer>();
  let iceServers: RTCIceServer[] | undefined;

  async function servers() {
    if (iceServers) return iceServers;
    try {
      iceServers = (await api<Storage>('/settings')).ice_servers ?? [];
    } catch {
      iceServers = [];
    }
    return iceServers;
  }
  const send = (to: string | null, message: Message) => session.signal(to, message);

  function removeRemote(connection: string) {
    setRemotes((current) => current.filter((item) => item.connection !== connection));
  }
  function close(connection: string) {
    const peer = peers.get(connection);
    if (!peer) return;
    peers.delete(connection);
    peer.pc.onicecandidate = null;
    peer.pc.ontrack = null;
    peer.pc.onnegotiationneeded = null;
    peer.pc.onconnectionstatechange = null;
    peer.pc.close();
    removeRemote(connection);
  }

  async function ensure(connection: string, user: string) {
    const existing = peers.get(connection);
    if (existing) return existing;
    const mine = session.connection();
    if (!mine) return undefined;
    const pc = new RTCPeerConnection({ iceServers: await servers() });
    if (peers.has(connection)) {
      pc.close();
      return peers.get(connection);
    }
    const peer: Peer = {
      pc,
      user,
      polite: isPolite(mine, connection),
      makingOffer: false,
      ignoreOffer: false,
    };
    peers.set(connection, peer);
    pc.onicecandidate = ({ candidate }) => {
      if (candidate) send(connection, { t: 'candidate', candidate: candidate.toJSON() });
    };
    pc.ontrack = ({ streams, track }) => {
      const stream = streams[0] ?? new MediaStream([track]);
      setRemotes((current) => [
        ...current.filter((item) => item.connection !== connection),
        { connection, user, stream },
      ]);
    };
    pc.onnegotiationneeded = async () => {
      try {
        peer.makingOffer = true;
        await pc.setLocalDescription();
        if (pc.localDescription)
          send(connection, { t: 'description', description: pc.localDescription.toJSON() });
      } catch {
        /* A later negotiation retries. */
      } finally {
        peer.makingOffer = false;
      }
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') close(connection);
    };
    const stream = local();
    stream?.getTracks().forEach((track) => pc.addTrack(track, stream));
    return peer;
  }

  async function receive(event: SignalEvent) {
    let message: Message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    const from = event.from;
    if (message.t === 'bye') {
      close(from);
      if (local()) send(from, { t: 'hello', camera: true });
      return;
    }
    if (message.t === 'hello') {
      if (message.camera || local()) {
        const created = !peers.has(from);
        await ensure(from, event.user_id);
        // Answer once so the side holding the camera also opens a connection.
        if (created) send(from, { t: 'hello', camera: !!local() });
      }
      return;
    }
    const peer = await ensure(from, event.user_id);
    if (!peer) return;
    const pc = peer.pc;
    try {
      if (message.t === 'description') {
        const description = message.description;
        const collision =
          description.type === 'offer' && (peer.makingOffer || pc.signalingState !== 'stable');
        peer.ignoreOffer = !peer.polite && collision;
        if (peer.ignoreOffer) return;
        await pc.setRemoteDescription(description);
        if (description.type === 'offer') {
          await pc.setLocalDescription();
          if (pc.localDescription)
            send(from, { t: 'description', description: pc.localDescription.toJSON() });
        }
      } else if (message.t === 'candidate') {
        try {
          await pc.addIceCandidate(message.candidate);
        } catch (error) {
          if (!peer.ignoreOffer) throw error;
        }
      }
    } catch {
      close(from);
    }
  }

  const unsubscribe = session.onSignal((event) => void receive(event));
  createEffect(
    on(session.connection, (connection) => {
      if (!connection) return;
      for (const id of [...peers.keys()]) close(id);
      send(null, { t: 'hello', camera: !!local() });
    }),
  );
  createEffect(() => {
    const present = new Set(session.state().participants.map((person) => person.id));
    for (const [connection, peer] of peers) if (!present.has(peer.user)) close(connection);
  });

  async function start() {
    if (local() || starting()) return;
    if (!callSupported()) {
      onError(callUnavailableReason());
      return;
    }
    setStarting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: { ideal: 640 }, height: { ideal: 360 }, facingMode: 'user' },
        audio: { echoCancellation: true, noiseSuppression: true },
      });
      stream.getAudioTracks().forEach((track) => (track.enabled = micOn()));
      setLocal(stream);
      for (const peer of peers.values())
        stream.getTracks().forEach((track) => peer.pc.addTrack(track, stream));
      send(null, { t: 'hello', camera: true });
    } catch (error) {
      onError(
        error instanceof DOMException && error.name === 'NotAllowedError'
          ? 'Camera access was blocked. Allow it in your browser settings.'
          : 'Your camera could not start.',
      );
    } finally {
      setStarting(false);
    }
  }
  function stop() {
    const stream = local();
    if (!stream) return;
    stream.getTracks().forEach((track) => track.stop());
    setLocal(undefined);
    for (const connection of [...peers.keys()]) {
      send(connection, { t: 'bye' });
      close(connection);
    }
  }
  function toggleMic() {
    const next = !micOn();
    setMicOn(next);
    local()
      ?.getAudioTracks()
      .forEach((track) => (track.enabled = next));
  }
  onCleanup(() => {
    unsubscribe();
    stop();
    for (const connection of [...peers.keys()]) close(connection);
  });
  return { local, remotes, micOn, starting, start, stop, toggleMic, supported: callSupported };
}
export type Call = ReturnType<typeof createCall>;
