import { For } from 'solid-js';
import { X } from 'lucide-solid';
import { FeedItem, RoomFeed } from '../../state/roomFeed';

function message(item: FeedItem) {
  switch (item.kind) {
    case 'join':
      return `${item.name} joined`;
    case 'leave':
      return `${item.name} left`;
    case 'chat':
      return `${item.name}: ${item.text}`;
    case 'offline':
      return 'Reconnecting…';
    case 'online':
      return 'Back online';
    case 'away':
      return `${item.name} stepped away`;
    case 'back':
      return `${item.name} is back`;
  }
}

export function RoomToasts(props: { feed: RoomFeed; openChat: () => void }) {
  return (
    <div class="room-toasts" aria-live="polite">
      <For each={props.feed.items()}>
        {(item) => (
          <div class={`room-toast ${item.kind}`} role="status">
            <span class="toast-dot" />
            <button
              class="room-toast-text"
              disabled={item.kind !== 'chat'}
              onClick={() => {
                props.openChat();
                props.feed.dismiss(item.id);
              }}
            >
              {message(item)}
            </button>
            <button
              class="toast-close"
              aria-label="Dismiss notification"
              onClick={() => props.feed.dismiss(item.id)}
            >
              <X size={14} />
            </button>
          </div>
        )}
      </For>
    </div>
  );
}
