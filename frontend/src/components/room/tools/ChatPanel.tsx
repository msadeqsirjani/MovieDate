import { createEffect, createSignal, For, onCleanup, Show } from 'solid-js';
import { ArrowUp } from 'lucide-solid';
import { ChatMessage, User } from '../../../api';
import { Session } from '../../../sync';

export function ChatPanel(props: {
  messages: ChatMessage[];
  reads: Record<string, string>;
  user: User;
  session: Session;
}) {
  const [text, setText] = createSignal('');
  const [liveReads, setLiveReads] = createSignal<Record<string, string>>({});
  let list!: HTMLDivElement;
  let idle: number | undefined;
  let lastMarked = '';
  createEffect(() => {
    props.messages.length;
    props.session.peers();
    if (list) list.scrollTop = list.scrollHeight;
  });
  createEffect(() => {
    const event = props.session.activity();
    if (event?.kind === 'read')
      setLiveReads((current) => ({ ...current, [event.user_id]: event.message_id }));
  });
  createEffect(() => {
    const last = props.messages[props.messages.length - 1];
    if (!last || last.user_id === props.user.id || last.id === lastMarked || !props.session.connected())
      return;
    lastMarked = last.id;
    props.session.markRead(last.id);
  });
  onCleanup(() => {
    window.clearTimeout(idle);
    props.session.setTyping(false);
  });
  const clock = (seconds: number) =>
    new Date(seconds * 1000).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  const own = (message: ChatMessage) => message.user_id === props.user.id;
  const grouped = (index: number) => {
    const previous = props.messages[index - 1];
    const current = props.messages[index];
    return (
      !!previous && previous.user_id === current.user_id && current.created_at - previous.created_at < 300
    );
  };
  const partner = () => props.session.state().participants.find((person) => person.id !== props.user.id);
  const typingName = () => {
    const peers = props.session.peers();
    const typing = Object.entries(peers).find(([id, state]) => id !== props.user.id && state.typing);
    if (!typing) return '';
    return (
      props.session.state().participants.find((person) => person.id === typing[0])?.name ||
      props.messages.find((message) => message.user_id === typing[0])?.name ||
      'Your partner'
    );
  };
  const seenIndex = () => {
    const reads = { ...props.reads, ...liveReads() };
    let index = -1;
    for (const [user, message] of Object.entries(reads)) {
      if (user === props.user.id) continue;
      index = Math.max(
        index,
        props.messages.findIndex((item) => item.id === message),
      );
    }
    return index;
  };
  const lastOwnIndex = () => {
    for (let index = props.messages.length - 1; index >= 0; index--)
      if (own(props.messages[index])) return index;
    return -1;
  };
  function typing(value: string) {
    setText(value);
    props.session.setTyping(!!value.trim());
    window.clearTimeout(idle);
    if (value.trim()) idle = window.setTimeout(() => props.session.setTyping(false), 3000);
  }
  function send(event: Event) {
    event.preventDefault();
    if (text().trim() && props.session.chat(text().trim())) {
      setText('');
      window.clearTimeout(idle);
      props.session.setTyping(false);
    }
  }
  return (
    <section class="tools-panel chat-panel">
      <div class="chat-messages" ref={list!} aria-live="polite">
        <Show
          when={props.messages.length}
          fallback={<p class="tool-empty chat-empty">Say hi. Messages stay in this date.</p>}
        >
          <For each={props.messages}>
            {(message, index) => (
              <>
                <div class="chat-message" classList={{ own: own(message), grouped: grouped(index()) }}>
                  <Show when={!grouped(index())}>
                    <span class="chat-name">
                      {own(message) ? 'You' : message.name}
                      <time>{clock(message.created_at)}</time>
                    </span>
                  </Show>
                  <p>{message.text}</p>
                </div>
                <Show when={index() === lastOwnIndex() && seenIndex() >= index()}>
                  <span class="chat-seen">Seen{partner() ? ` by ${partner()!.name}` : ''}</span>
                </Show>
              </>
            )}
          </For>
        </Show>
        <Show when={typingName()}>
          <div class="typing-indicator" role="status">
            <span class="typing-dots" aria-hidden="true">
              <i />
              <i />
              <i />
            </span>
            {typingName()} is typing…
          </div>
        </Show>
      </div>
      <form class="chat-compose" onSubmit={send}>
        <textarea
          aria-label="Chat message"
          placeholder="Message"
          rows={1}
          maxlength={500}
          value={text()}
          onInput={(event) => typing(event.currentTarget.value)}
          onBlur={() => props.session.setTyping(false)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) send(event);
          }}
        />
        <button
          class="field-action"
          aria-label="Send message"
          title="Send"
          disabled={!props.session.connected() || !text().trim()}
        >
          <ArrowUp size={18} />
        </button>
      </form>
    </section>
  );
}
