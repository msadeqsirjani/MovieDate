import { Show } from 'solid-js';
import { Film, LoaderCircle } from 'lucide-solid';
import { ImportController, jobPercent } from '../../state/imports';

export function LibraryButton(props: {
  imports: ImportController;
  open: () => void;
  compact?: boolean;
  call?: boolean;
}) {
  const current = props.imports.current;
  const transferring = () => current()?.stage === 'receiving' || current()?.stage === 'queued';
  const percent = () => (current() ? jobPercent(current()!) : undefined);
  const label = () =>
    props.imports.resumeAvailable()
      ? 'Resume upload'
      : current()
        ? transferring() && percent() !== undefined
          ? `Importing ${percent()}%`
          : 'Preparing movie'
        : 'Movie library';
  return (
    <button
      class={
        props.call
          ? 'call-button library-call'
          : `button secondary adaptive-icon ${props.compact ? 'compact' : ''}`
      }
      classList={{ 'import-active': !!current() }}
      style={percent() !== undefined ? { '--progress': `${percent()}%` } : undefined}
      onClick={props.open}
      aria-label="Library"
      title={label()}
    >
      <Show
        when={current()}
        fallback={
          <>
            <Film size={20} />
            <span class="action-label">Library</span>
          </>
        }
      >
        <Show
          when={transferring() && percent() !== undefined}
          fallback={<LoaderCircle size={18} class="spin" />}
        >
          <span class="import-progress-number">{percent()}%</span>
        </Show>
        <span class="action-label">{transferring() ? 'Importing' : 'Preparing'}</span>
      </Show>
    </button>
  );
}
