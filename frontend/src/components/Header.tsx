import { Settings, LogOut } from 'lucide-solid';
import { User } from '../api';
import { Avatar, Brand } from './Brand';

export function Header(props: { user: User; leave: () => void; settings: () => void; signOut: () => void }) {
  return (
    <header class="app-header">
      <button class="brand-button" onClick={props.leave} aria-label="MovieDate home">
        <Brand />
      </button>
      <div class="header-right">
        <button
          class="icon-button header-settings"
          aria-label="Settings"
          title="Settings"
          onClick={props.settings}
        >
          <Settings size={20} />
        </button>
        <span class="header-divider" />
        <Avatar name={props.user.name} online />
        <span class="header-name">{props.user.name}</span>
        <button class="icon-button" onClick={props.signOut} title="Sign out" aria-label="Sign out">
          <LogOut size={19} />
        </button>
      </div>
    </header>
  );
}
