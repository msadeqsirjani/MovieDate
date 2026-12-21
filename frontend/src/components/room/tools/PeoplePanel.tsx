import { For, JSX, Show } from 'solid-js';
import { User } from '../../../api';
import { Session } from '../../../sync';
import { Avatar } from '../../Brand';
import { ConnectionQuality } from '../ConnectionQuality';

type Status = { label: string; tone: 'ready' | 'busy' | 'idle' | 'off' };

export function PeoplePanel(props: {
  session: Session;
  user: User;
  members: User[];
  owner: string;
  invite: JSX.Element;
}) {
  const state = props.session.state;
  const people = () => {
    const list = [...props.members];
    for (const participant of state().participants)
      if (!list.some((member) => member.id === participant.id)) list.push(participant);
    if (!list.some((member) => member.id === props.user.id)) list.unshift(props.user);
    return list.sort((a, b) => (a.id === props.user.id ? -1 : b.id === props.user.id ? 1 : 0));
  };
  function status(id: string): Status {
    const participant = state().participants.find((person) => person.id === id);
    if (!participant) return { label: 'Offline', tone: 'off' };
    if (props.session.peers()[id]?.away) return { label: 'Away', tone: 'idle' };
    if (!state().media_id) return { label: 'In the lobby', tone: 'idle' };
    if (participant.ready) return { label: 'Ready to watch', tone: 'ready' };
    return { label: state().phase === 'loading' ? 'Loading movie…' : 'Buffering…', tone: 'busy' };
  }
  return (
    <section class="tools-panel people-panel">
      <div class="people-invite">{props.invite}</div>
      <p class="panel-eyebrow">In this date · {people().length}</p>
      <ul class="people-list">
        <For each={people()}>
          {(person) => (
            <li class="person-row">
              <Avatar
                name={person.name}
                partner={person.id !== props.user.id}
                online={state().participants.some((participant) => participant.id === person.id)}
              />
              <span class="person-text">
                <strong>
                  {person.name}
                  <Show when={person.id === props.user.id}>
                    <span class="person-you"> (You)</span>
                  </Show>
                </strong>
                <small>{person.id === props.owner ? 'Host' : 'Partner'}</small>
              </span>
              <span class={`person-status ${status(person.id).tone}`}>
                <span class="status-dot" />
                {status(person.id).label}
              </span>
            </li>
          )}
        </For>
      </ul>
      <div class="people-connection">
        <p class="panel-eyebrow">Your connection</p>
        <ConnectionQuality session={props.session} detailed />
        <p class="muted">
          {state().pause_on_buffer
            ? 'Playback pauses for both of you while anyone buffers.'
            : 'Playback continues when one of you buffers.'}
        </p>
      </div>
    </section>
  );
}
