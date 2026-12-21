import { createEffect, createSignal, Show } from 'solid-js';
import { User } from '../../api';
import { Session } from '../../sync';
import { Avatar } from '../Brand';
import { WifiOff } from 'lucide-solid';

export function PresenceBar(props: { session: Session; user: User; members: User[] }) {
  const state = props.session.state;
  const partner = () => state().participants.find((p) => p.id !== props.user.id);
  const partnerName = () => partner()?.name || props.members.find((p) => p.id !== props.user.id)?.name || '';
  const [lastPartner, setLastPartner] = createSignal(partnerName());
  createEffect(() => {
    if (partnerName()) setLastPartner(partnerName());
  });
  const ready = () => state().participants.filter((p) => p.ready).length === 2;
  const status = () =>
    !props.session.connected()
      ? 'Reconnecting'
      : ready()
        ? 'Ready together'
        : partner()
          ? props.session.peers()[partner()!.id]?.away
            ? `${partner()!.name} is away`
            : 'Together'
          : lastPartner()
            ? 'Partner left'
            : 'Waiting for partner';
  const description = () => {
    const name = partner()
      ? `${props.user.name} and ${partner()!.name}`
      : lastPartner()
        ? `${lastPartner()} left`
        : 'Your partner has not joined';
    const latency = props.session.latency();
    return latency === undefined ? name : `${name} · ${Math.round(latency)} ms`;
  };
  return (
    <div class="presence-bar" classList={{ alone: !partner() }} title={description()}>
      <Show when={props.session.connected()}>
        <div class="presence-avatars">
          <Avatar name={props.user.name} online />
          <Show when={partner()}>{(viewer) => <Avatar name={viewer().name} partner online />}</Show>
        </div>
      </Show>
      <span class="presence-status" classList={{ 'both-ready': ready() }}>
        {status()}
      </span>
      <Show when={!props.session.connected()}>
        <WifiOff size={13} aria-label="Disconnected" />
      </Show>
    </div>
  );
}
