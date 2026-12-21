import { createEffect, createSignal, JSX, Match, onCleanup, Switch } from 'solid-js';
import { createStore, reconcile } from 'solid-js/store';
import { X } from 'lucide-solid';
import { api, errorText, RoomExtras, User } from '../../../api';
import { Session } from '../../../sync';
import { PlanPanel } from './PlanPanel';
import { ChatPanel } from './ChatPanel';
import { HistoryPanel } from './HistoryPanel';
import { PeoplePanel } from './PeoplePanel';

export type PanelTab = 'people' | 'chat' | 'plan' | 'history';
export const panelTitles: Record<PanelTab, string> = {
  people: 'People',
  chat: 'Chat',
  plan: 'Movie night plan',
  history: 'History & bookmarks',
};

export type Mutate = (path: string, method: string, data?: unknown) => Promise<boolean>;
export function RoomPanel(props: {
  tab: PanelTab;
  roomId: string;
  roomTitle: string;
  expiresAt?: number;
  owner: string;
  user: User;
  members: User[];
  session: Session;
  invite: JSX.Element;
  close: () => void;
  select: (id: string, position?: number) => void;
  error: (message: string) => void;
}) {
  const [data, setData] = createStore<RoomExtras>({
    scheduled_at: null,
    watchlist: [],
    bookmarks: [],
    history: [],
    messages: [],
    reads: {},
  });
  const [loaded, setLoaded] = createSignal(false);
  let active = true;
  let pending: Promise<void> | undefined;
  const root = `/rooms/${props.roomId}`;
  async function refresh() {
    if (pending) {
      await pending;
      return;
    }
    pending = (async () => {
      try {
        const result = await api<RoomExtras>(root + '/extras');
        if (active) {
          setData(reconcile(result));
          setLoaded(true);
        }
      } catch (error) {
        if (active && !loaded()) props.error(errorText(error));
      }
    })();
    try {
      await pending;
    } finally {
      pending = undefined;
    }
  }
  const mutate: Mutate = async (path, method, body) => {
    try {
      await api(root + path, method, body);
      if (pending) await pending;
      await refresh();
      return true;
    } catch (error) {
      props.error(errorText(error));
      return false;
    }
  };
  void refresh();
  const timer = window.setInterval(refresh, 2500);
  createEffect(() => {
    if (props.session.activity()?.kind === 'chat') void refresh();
  });
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape' && !(event.target as HTMLElement)?.closest?.('.reaction-picker'))
      props.close();
  };
  window.addEventListener('keydown', escape);
  onCleanup(() => {
    active = false;
    window.clearInterval(timer);
    window.removeEventListener('keydown', escape);
  });
  return (
    <aside class="room-panel" role="dialog" aria-label={`Date tools: ${panelTitles[props.tab]}`}>
      <span class="panel-grabber" aria-hidden="true" />
      <header class="room-panel-header">
        <h2>{panelTitles[props.tab]}</h2>
        <button class="icon-button" aria-label="Close date tools" title="Close" onClick={props.close}>
          <X size={21} />
        </button>
      </header>
      <div class="room-panel-body">
        <Switch>
          <Match when={props.tab === 'people'}>
            <PeoplePanel
              session={props.session}
              user={props.user}
              members={props.members}
              owner={props.owner}
              invite={props.invite}
            />
          </Match>
          <Match when={!loaded()}>
            <div class="panel-skeleton" aria-label="Loading">
              <span />
              <span />
              <span />
            </div>
          </Match>
          <Match when={props.tab === 'plan'}>
            <PlanPanel
              data={data}
              mutate={mutate}
              roomId={props.roomId}
              roomTitle={props.roomTitle}
              userId={props.user.id}
              expiresAt={props.expiresAt}
            />
          </Match>
          <Match when={props.tab === 'chat'}>
            <ChatPanel
              messages={data.messages}
              reads={data.reads}
              user={props.user}
              session={props.session}
            />
          </Match>
          <Match when={props.tab === 'history'}>
            <HistoryPanel data={data} session={props.session} mutate={mutate} select={props.select} />
          </Match>
        </Switch>
      </div>
    </aside>
  );
}
