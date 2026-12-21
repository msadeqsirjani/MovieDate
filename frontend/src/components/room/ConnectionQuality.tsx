import { Show } from 'solid-js';
import { Session } from '../../sync';

export function quality(session: Session) {
  const latency = session.latency();
  if (!session.connected()) return { level: 0, label: 'Reconnecting', tone: 'bad' as const };
  if (latency === undefined) return { level: 1, label: 'Measuring', tone: 'fair' as const };
  if (latency < 120) return { level: 3, label: 'Excellent', tone: 'good' as const };
  if (latency < 400) return { level: 2, label: 'Good', tone: 'good' as const };
  if (latency < 900) return { level: 1, label: 'Unstable', tone: 'fair' as const };
  return { level: 1, label: 'Poor', tone: 'bad' as const };
}

export function ConnectionQuality(props: { session: Session; detailed?: boolean }) {
  const current = () => quality(props.session);
  const latency = () => props.session.latency();
  return (
    <span
      class={`connection-quality ${current().tone}${props.detailed ? ' detailed' : ''}`}
      role="img"
      aria-label={`Connection ${current().label}${latency() !== undefined ? `, ${Math.round(latency()!)} ms` : ''}`}
      title={`Connection ${current().label.toLowerCase()}`}
    >
      <span class="signal-bars" aria-hidden="true">
        <i classList={{ on: current().level >= 1 }} />
        <i classList={{ on: current().level >= 2 }} />
        <i classList={{ on: current().level >= 3 }} />
      </span>
      <Show when={props.detailed}>
        <span class="connection-text">
          {current().label}
          <Show when={props.session.connected() && latency() !== undefined}>
            {' · '}
            {Math.round(latency()!)} ms
          </Show>
        </span>
      </Show>
    </span>
  );
}
