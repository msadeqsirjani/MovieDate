import { createSignal, Show } from 'solid-js';
import { Check, Copy, RefreshCw, Share2, UserRoundPlus } from 'lucide-solid';
import { AccessUrl, api, errorText, Storage } from '../../api';
import { Modal } from '../Modal';

interface InviteResponse {
  url: string;
  urls: AccessUrl[];
}

export function Invitation(props: {
  roomId: string;
  mode: 'invite' | 'share';
  variant?: 'call' | 'panel';
  error: (message: string) => void;
}) {
  const [opened, setOpened] = createSignal(false);
  const [invite, setInvite] = createSignal<InviteResponse>();
  const [selected, setSelected] = createSignal('');
  const [copied, setCopied] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const sharing = () => props.mode === 'share';
  const label = () => (sharing() ? 'Share date link' : 'Invite partner');
  let input!: HTMLInputElement;
  async function generate() {
    if (busy()) return;
    setBusy(true);
    try {
      const response = sharing()
        ? await roomLinks()
        : await api<InviteResponse>(`/rooms/${props.roomId}/invites`, 'POST', {});
      setInvite(response);
      setSelected(bestLink(response.urls) ?? response.url);
      setOpened(true);
    } catch (error) {
      props.error(errorText(error));
    } finally {
      setBusy(false);
    }
  }
  /** Pick the one address a partner is most likely to reach, with camera support when possible. */
  function bestLink(urls: AccessUrl[]) {
    const host = (url: string) => new URL(url).hostname;
    const local = (url: string) => ['127.0.0.1', 'localhost', '[::1]', '::1'].includes(host(url));
    // Links must work on the partner's device, so loopback addresses never win.
    const configured = urls.find((address) => address.label.startsWith('Configured'));
    if (configured) return configured.url;
    const remote = urls.filter((address) => address.label !== 'This device' && !local(address.url));
    const onCurrent = remote.find((address) => new URL(address.url).origin === location.origin);
    const secureTwin = remote.find(
      (address) => address.url.startsWith('https:') && host(address.url) === location.hostname,
    );
    const lan = remote.filter((address) => address.label.startsWith('Same network'));
    return (
      (onCurrent ? (secureTwin ?? onCurrent).url : undefined) ??
      lan.find((address) => address.url.startsWith('https:'))?.url ??
      lan[0]?.url ??
      remote[0]?.url ??
      urls[0]?.url
    );
  }

  async function roomLinks(): Promise<InviteResponse> {
    const { addresses } = await api<Storage>('/settings');
    const roomLink = (origin: string) => `${origin}/#room=${encodeURIComponent(props.roomId)}`;
    const urls = addresses.map((address) => ({ ...address, url: roomLink(address.url) }));
    const current = urls.find((address) => address.url === roomLink(location.origin));
    if (!current) urls.push({ label: 'Current address', url: roomLink(location.origin) });
    const preferred =
      urls.find((address) => address.label === 'Configured server') ??
      (current?.label !== 'This device' ? current : undefined) ??
      urls[0];
    return { url: preferred.url, urls };
  }
  async function copy() {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(selected());
      else {
        input.focus();
        input.select();
        if (!document.execCommand('copy')) throw new Error('Copy unavailable');
      }
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      input.focus();
      input.select();
      props.error('Select and copy the invitation link.');
    }
  }
  async function share() {
    try {
      await navigator.share({ title: 'Join my MovieDate', url: selected() });
    } catch (error) {
      if (error instanceof Error && error.name !== 'AbortError') void copy();
    }
  }
  return (
    <>
      <button
        class={
          props.variant === 'call'
            ? 'call-button date-link-button'
            : props.variant === 'panel'
              ? 'button wide date-link-button'
              : 'button compact adaptive-icon date-link-button'
        }
        classList={{
          primary: !sharing() && props.variant !== 'call',
          secondary: sharing() && props.variant !== 'call',
          highlight: !sharing() && props.variant === 'call',
        }}
        aria-label={label()}
        title={label()}
        disabled={busy()}
        onClick={() => (invite() ? setOpened(true) : void generate())}
      >
        <Show when={sharing()} fallback={<UserRoundPlus size={20} />}>
          <Share2 size={20} />
        </Show>
        <Show when={props.variant !== 'call'}>
          <span class="action-label">
            {props.variant === 'panel'
              ? sharing()
                ? 'Share date link'
                : 'Invite your partner'
              : sharing()
                ? 'Share'
                : 'Invite'}
          </span>
        </Show>
      </button>
      <Show when={opened() && invite()}>
        <Modal
          title={sharing() ? 'Share this date' : 'Invite your partner'}
          description={
            sharing()
              ? 'Your partner already has access. Send this link so they can reopen the date from their account.'
              : 'Send this link to your partner. It works once and expires in 24 hours.'
          }
          close={() => setOpened(false)}
        >
          <div class="link-box">
            <input
              ref={input!}
              aria-label={sharing() ? 'Date link' : 'Invitation link'}
              value={selected()}
              readonly
              onClick={(event) => event.currentTarget.select()}
            />
            <button
              class="link-copy"
              classList={{ done: copied() }}
              title={copied() ? 'Copied' : 'Copy link'}
              aria-label={copied() ? 'Copied' : 'Copy link'}
              onClick={copy}
            >
              {copied() ? <Check size={19} /> : <Copy size={19} />}
            </button>
          </div>
          <Show when={copied()}>
            <p class="link-hint">Link copied</p>
          </Show>
          <Show when={selected().startsWith('https://') && !selected().includes('localhost')}>
            <p class="link-hint muted-hint">
              Your partner may see a security warning once. It's safe to continue: the link is your own
              MovieDate.
            </p>
          </Show>
          <div class="modal-actions">
            <Show when={!sharing()}>
              <button
                class="button secondary"
                title="New link"
                aria-label="New link"
                onClick={generate}
                disabled={busy()}
              >
                <RefreshCw size={17} /> New link
              </button>
            </Show>
            <Show when={typeof navigator.share === 'function'}>
              <button class="button secondary" title="Share" aria-label="Share" onClick={share}>
                <Share2 size={17} /> Share
              </button>
            </Show>
            <button class="button primary" onClick={() => setOpened(false)}>
              Done
            </button>
          </div>
        </Modal>
      </Show>
    </>
  );
}
