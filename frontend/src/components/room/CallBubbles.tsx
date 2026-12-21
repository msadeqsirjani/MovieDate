import { For, Show } from 'solid-js';
import { Mic, MicOff } from 'lucide-solid';
import { Call } from '../../state/call';
import { User } from '../../api';
import { Session } from '../../sync';

function Video(props: { stream: MediaStream; muted?: boolean; mirrored?: boolean }) {
  return (
    <video
      ref={(element) => {
        // iOS reads these as properties; without them Safari may move the
        // camera into native picture-in-picture or fullscreen.
        element.muted = !!props.muted;
        element.playsInline = true;
        element.setAttribute('webkit-playsinline', '');
        element.setAttribute('x-webkit-airplay', 'deny');
        (element as HTMLVideoElement & { disablePictureInPicture: boolean }).disablePictureInPicture = true;
        (element as HTMLVideoElement & { disableRemotePlayback: boolean }).disableRemotePlayback = true;
        element.srcObject = props.stream;
        void element.play().catch(() => undefined);
      }}
      autoplay
      playsinline
      muted={props.muted}
      disablepictureinpicture
      disableremoteplayback
      controls={false}
      classList={{ mirrored: props.mirrored }}
      onEnterPictureInPicture={() => void document.exitPictureInPicture?.().catch(() => undefined)}
    />
  );
}

export function CallBubbles(props: { call: Call; session: Session; user: User }) {
  const name = (id: string) =>
    props.session.state().participants.find((person) => person.id === id)?.name ?? 'Partner';
  return (
    <Show when={props.call.local() || props.call.remotes().length}>
      <div class="call-bubbles">
        <For each={props.call.remotes()}>
          {(remote) => (
            <figure class="call-bubble">
              <Video stream={remote.stream} />
              <figcaption>{name(remote.user)}</figcaption>
            </figure>
          )}
        </For>
        <Show when={props.call.local()}>
          {(stream) => (
            <figure class="call-bubble self">
              <Video stream={stream()} muted mirrored />
              <figcaption>You</figcaption>
              <button
                class="bubble-mic"
                classList={{ off: !props.call.micOn() }}
                aria-label={props.call.micOn() ? 'Mute microphone' : 'Unmute microphone'}
                title={props.call.micOn() ? 'Mute microphone' : 'Unmute microphone'}
                onClick={props.call.toggleMic}
              >
                <Show when={props.call.micOn()} fallback={<MicOff size={15} />}>
                  <Mic size={15} />
                </Show>
              </button>
            </figure>
          )}
        </Show>
      </div>
    </Show>
  );
}
