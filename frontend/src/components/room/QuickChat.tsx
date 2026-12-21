import { createSignal, onMount } from 'solid-js';
import { ArrowUp, X } from 'lucide-solid';
import { Session } from '../../sync';

export function QuickChat(props: { session: Session; close: () => void }) {
  const [text, setText] = createSignal('');
  let input!: HTMLInputElement;
  onMount(() => input.focus({ preventScroll: true }));
  function send(event: Event) {
    event.preventDefault();
    if (text().trim() && props.session.chat(text().trim())) {
      setText('');
      props.close();
    }
  }
  return (
    <form class="quick-chat" onSubmit={send} onKeyDown={(event) => event.key === 'Escape' && props.close()}>
      <input
        ref={input}
        aria-label="Quick message"
        placeholder="Message your partner"
        maxlength={500}
        value={text()}
        onInput={(event) => {
          setText(event.currentTarget.value);
          props.session.setTyping(!!event.currentTarget.value.trim());
        }}
        onBlur={() => props.session.setTyping(false)}
      />
      <button
        class="field-action"
        aria-label="Send message"
        disabled={!props.session.connected() || !text().trim()}
      >
        <ArrowUp size={17} />
      </button>
      <button type="button" class="quick-chat-close" aria-label="Close quick message" onClick={props.close}>
        <X size={16} />
      </button>
    </form>
  );
}
