import { Show, createSignal, createEffect, onCleanup } from 'solid-js';
import { ArrowLeft, LogOut, MessageCircle, Users, Video, VideoOff } from 'lucide-solid';
import { api, ApiRequestError, errorText, Media, RoomDetails, Snapshot, User } from '../api';
import { PresenceBar } from '../components/room/PresenceBar';
import { Invitation } from '../components/room/Invitation';
import { RoomOptions } from '../components/room/RoomOptions';
import { RoomToasts } from '../components/room/RoomToasts';
import { ConnectionQuality } from '../components/room/ConnectionQuality';
import { Modal } from '../components/Modal';
import { LibraryDrawer } from '../components/library/LibraryDrawer';
import { LibraryButton } from '../components/library/LibraryButton';
import { Player } from '../player/Player';
import { createSession, Session } from '../sync';
import { ImportController } from '../state/imports';
import { createRoomFeed } from '../state/roomFeed';
import { PanelTab, RoomPanel } from '../components/room/tools/DateToolsDrawer';
import { ReactionPicker, ReactionStream } from '../components/room/tools/Reactions';
import { QuickChat } from '../components/room/QuickChat';
import { RenameDateDialog } from '../components/room/RenameDateDialog';
import { CallBubbles } from '../components/room/CallBubbles';
import { callSupported, callUnavailableReason, createCall } from '../state/call';

export function RoomView(props: {
  details: RoomDetails;
  user: User;
  media: Media[];
  imports: ImportController;
  leave: () => void;
  error: (message: string) => void;
  refresh: () => Promise<void>;
  remove: (id: string) => void;
  settings: (session: Session) => void;
  signedOut: () => void;
}) {
  let active = true;
  onCleanup(() => {
    active = false;
  });
  function dateClosed() {
    if (!active) return;
    props.error('This date is no longer available.');
    props.leave();
  }
  const session = createSession(
    props.details.room.id,
    props.details.state,
    props.error,
    dateClosed,
    props.signedOut,
  );
  const [libraryOpen, setLibraryOpen] = createSignal(false);
  const [panel, setPanel] = createSignal<PanelTab>();
  const [quickChat, setQuickChat] = createSignal(false);
  const [renaming, setRenaming] = createSignal(false);
  const [title, setTitle] = createSignal(props.details.room.title);
  const [members, setMembers] = createSignal(props.details.members);
  const [endConfirm, setEndConfirm] = createSignal(false);
  const state = session.state;
  const call = createCall(session, props.error);
  const cameraButton = () => (
    <button
      class="call-button"
      aria-label={call.local() ? 'Turn off camera' : 'Turn on camera'}
      aria-pressed={!!call.local()}
      title={
        callSupported()
          ? call.local()
            ? 'Turn off camera'
            : 'Turn on camera and microphone'
          : callUnavailableReason()
      }
      classList={{ selected: !!call.local(), unavailable: !callSupported() }}
      disabled={call.starting()}
      onClick={() => (call.local() ? call.stop() : void call.start())}
    >
      <Show when={call.local()} fallback={<VideoOff size={20} />}>
        <Video size={20} />
      </Show>
    </button>
  );
  const feed = createRoomFeed(session, props.user, () => panel() === 'chat' || quickChat());
  const current = () => props.media.find((movie) => movie.id === state().media_id);
  const partner = () => state().participants.find((p) => p.id !== props.user.id);
  const togglePanel = (tab: PanelTab) => setPanel(panel() === tab ? undefined : tab);

  let knownMedia: string | null | undefined;
  createEffect(() => {
    const id = state().media_id;
    if (id !== knownMedia) {
      knownMedia = id;
      void props.refresh();
    }
  });
  async function refreshMembers() {
    try {
      const details = await api<RoomDetails>(`/rooms/${props.details.room.id}`);
      if (active) {
        setMembers(details.members);
        setTitle(details.room.title);
      }
    } catch (error) {
      if (error instanceof ApiRequestError && error.status === 404) dateClosed();
      else if (active && error instanceof ApiRequestError && error.status === 401) props.signedOut();
    }
  }
  const memberTimer = window.setInterval(refreshMembers, 8000);
  onCleanup(() => window.clearInterval(memberTimer));
  let onlinePartner: string | undefined;
  createEffect(() => {
    const id = partner()?.id;
    if (id !== onlinePartner) {
      onlinePartner = id;
      void refreshMembers();
    }
  });
  async function selectMovie(id: string | null, position?: number) {
    try {
      if (id && id === state().media_id && position !== undefined && session.connected()) {
        session.command({ action: 'seek', position_ms: position });
        setLibraryOpen(false);
        return;
      }
      const snapshot = await api<Snapshot>(`/rooms/${props.details.room.id}/media`, 'POST', {
        media_id: id,
        position_ms: position,
      });
      session.applySnapshot(snapshot);
      setLibraryOpen(false);
      await props.refresh();
    } catch (error) {
      props.error(errorText(error));
    }
  }
  const invitation = (variant: 'call' | 'panel') => (
    <Show
      when={members().length < 2 && !partner() && props.details.room.owner === props.user.id}
      fallback={
        <Invitation roomId={props.details.room.id} mode="share" variant={variant} error={props.error} />
      }
    >
      <Invitation roomId={props.details.room.id} mode="invite" variant={variant} error={props.error} />
    </Show>
  );

  return (
    <main class="room-layout" classList={{ 'panel-open': !!panel() }}>
      <div class="call-info">
        <button
          class="icon-button call-back"
          onClick={props.leave}
          title="Your dates"
          aria-label="Leave date"
        >
          <ArrowLeft size={21} />
        </button>
        <div class="room-title-text">
          <h1>{title()}</h1>
          <Show when={state().media_id}>
            <p title={current()?.title}>{current()?.title || 'Loading movie…'}</p>
          </Show>
        </div>
      </div>
      <section class="cinema-main stage" classList={{ 'has-movie': !!state().media_id }}>
        <Player
          session={session}
          media={current()}
          choose={() => setLibraryOpen(true)}
          onError={props.error}
          overlay={
            <>
              <div class="stage-top">
                <PresenceBar session={session} user={props.user} members={members()} />
                <ConnectionQuality session={session} />
              </div>
              <CallBubbles call={call} session={session} user={props.user} />
              <ReactionStream session={session} userId={props.user.id} />
              <RoomToasts
                feed={feed}
                openChat={() =>
                  document.fullscreenElement || document.querySelector('.player-shell.immersive')
                    ? setQuickChat(true)
                    : setPanel('chat')
                }
              />
              <Show when={quickChat()}>
                <QuickChat session={session} close={() => setQuickChat(false)} />
              </Show>
            </>
          }
          fullscreenActions={
            <>
              {cameraButton()}
              <ReactionPicker session={session} />
              <button
                class="call-button"
                classList={{ selected: quickChat() }}
                aria-label="Quick message"
                title="Send a message"
                onClick={() => setQuickChat(!quickChat())}
              >
                <MessageCircle size={20} />
              </button>
            </>
          }
        />
      </section>
      <Show when={panel()}>
        {(tab) => (
          <RoomPanel
            tab={tab()}
            roomId={props.details.room.id}
            roomTitle={title()}
            expiresAt={props.details.room.expires_at}
            owner={props.details.room.owner}
            user={props.user}
            members={members()}
            session={session}
            invite={invitation('panel')}
            close={() => setPanel(undefined)}
            select={(id, position) => {
              if (matchMedia('(max-width: 860px)').matches) setPanel(undefined);
              void selectMovie(id, position);
            }}
            error={props.error}
          />
        )}
      </Show>
      <nav class="call-controls" aria-label="Date controls">
        {cameraButton()}
        <ReactionPicker session={session} />
        {invitation('call')}
        <LibraryButton imports={props.imports} open={() => setLibraryOpen(true)} call />
        <RoomOptions
          session={session}
          remove={() => void selectMovie(null)}
          rename={() => setRenaming(true)}
          end={() => setEndConfirm(true)}
          settings={() => props.settings(session)}
          tools={() => setPanel('plan')}
          history={() => setPanel('history')}
          people={() => setPanel('people')}
        />
        <button
          class="leave-button"
          onClick={props.leave}
          title="Leave this date"
          aria-label="Leave this date"
        >
          <LogOut size={21} />
        </button>
      </nav>
      <nav class="call-side" aria-label="Date panels">
        <button
          class="side-button"
          classList={{ active: panel() === 'people' }}
          aria-pressed={panel() === 'people'}
          aria-label="People"
          title="People"
          onClick={() => togglePanel('people')}
        >
          <Users size={21} />
          <span class="side-count" classList={{ together: !!partner() }}>
            {state().participants.length}
          </span>
        </button>
        <button
          class="side-button"
          classList={{ active: panel() === 'chat' }}
          aria-pressed={panel() === 'chat'}
          aria-label="Chat"
          title="Chat with your partner"
          onClick={() => togglePanel('chat')}
        >
          <MessageCircle size={21} />
          <Show when={feed.unread()}>
            <span class="unread-badge" aria-label={`${feed.unread()} unread`}>
              {feed.unread() > 9 ? '9+' : feed.unread()}
            </span>
          </Show>
        </button>
      </nav>
      <Show when={libraryOpen()}>
        <LibraryDrawer
          user={props.user}
          media={props.media}
          imports={props.imports}
          selected={state().media_id}
          select={selectMovie}
          remove={props.remove}
          close={() => setLibraryOpen(false)}
        />
      </Show>
      <Show when={renaming()}>
        <RenameDateDialog
          id={props.details.room.id}
          title={title()}
          close={() => setRenaming(false)}
          renamed={(next) => {
            setTitle(next);
            void props.refresh();
          }}
        />
      </Show>
      <Show when={endConfirm()}>
        <Modal title="End this screening?" close={() => setEndConfirm(false)}>
          <p class="dialog-text">Playback stops for both of you. Your position is saved for next time.</p>
          <div class="modal-actions">
            <button class="button secondary" onClick={() => setEndConfirm(false)}>
              Keep watching
            </button>
            <button
              class="button subtle-danger"
              onClick={() => {
                session.command({ action: 'end' });
                setEndConfirm(false);
              }}
            >
              End screening
            </button>
          </div>
        </Modal>
      </Show>
    </main>
  );
}
