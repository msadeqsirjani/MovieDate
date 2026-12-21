import { onCleanup } from 'solid-js';
import { X } from 'lucide-solid';
import { Media, User } from '../../api';
import { ImportController } from '../../state/imports';
import { Library } from '../Library';

export function LibraryDrawer(props: {
  user: User;
  media: Media[];
  imports: ImportController;
  selected?: string | null;
  select?: (id: string) => void;
  remove: (id: string) => void;
  close: () => void;
}) {
  const escape = (event: KeyboardEvent) => {
    if (event.key === 'Escape') props.close();
  };
  window.addEventListener('keydown', escape);
  onCleanup(() => window.removeEventListener('keydown', escape));
  return (
    <div class="sheet-backdrop" onClick={props.close}>
      <aside
        class="side-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Movie library"
        onClick={(event) => event.stopPropagation()}
      >
        <span class="panel-grabber" aria-hidden="true" />
        <header class="side-sheet-header">
          <h2>Library</h2>
          <button class="dialog-close" aria-label="Close library" title="Close" onClick={props.close}>
            <X size={20} />
          </button>
        </header>
        <Library
          user={props.user}
          media={props.media}
          imports={props.imports}
          selected={props.selected}
          select={props.select}
          remove={props.remove}
        />
      </aside>
    </div>
  );
}
