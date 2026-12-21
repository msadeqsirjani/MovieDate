import { Show } from 'solid-js';
import { Play, UserRound } from 'lucide-solid';

export function Brand() {
  return (
    <span class="brand">
      <span class="brand-icon">
        <Play size={16} strokeWidth={2.1} fill="currentColor" />
      </span>
      <span>MovieDate</span>
    </span>
  );
}

export function Avatar(props: { name: string; partner?: boolean; online?: boolean }) {
  return (
    <span class="avatar" classList={{ partner: props.partner }} aria-label={props.name || 'Partner'}>
      {props.name.trim().slice(0, 1).toUpperCase() || <UserRound size={15} strokeWidth={1.7} />}
      <Show when={props.online}>
        <span class="online-dot" />
      </Show>
    </span>
  );
}
