import { Trash2 } from 'lucide-solid';
import { Room } from '../../api';
import { Modal } from '../Modal';

export function RemoveDateDialog(props: {
  date: Room;
  owner: boolean;
  busy: boolean;
  remove: () => void;
  close: () => void;
}) {
  const action = () => (props.owner ? 'Delete date' : 'Remove date');
  return (
    <Modal
      title={`${action()}?`}
      close={() => {
        if (!props.busy) props.close();
      }}
    >
      <p class="dialog-text">
        {props.owner
          ? `Delete “${props.date.title}” for both partners? Uploaded movies stay in your library.`
          : `Leave “${props.date.title}”? You’ll need a new invite to return. Your uploaded movies stay in your library.`}
      </p>
      <div class="modal-actions">
        <button class="button secondary" disabled={props.busy} onClick={props.close}>
          Cancel
        </button>
        <button class="button subtle-danger" disabled={props.busy} onClick={props.remove}>
          <Trash2 size={18} /> {props.busy ? 'Removing…' : action()}
        </button>
      </div>
    </Modal>
  );
}
