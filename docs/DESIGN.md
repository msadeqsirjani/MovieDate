# MovieDate design conventions

Every page and component uses these rules. The values live as CSS custom properties in `frontend/src/styles/base.css`. Shared component rules live in `frontend/src/styles/conventions.css`, which loads last. Use the tokens instead of raw values.

## Look

- Minimal, dark, call-app style (Google Meet). No decorative gradients, illustrations or serif display type.
- Pink is the accent color: `--pink` (#f4a6c4) for primary actions, selection, labels and focus. Text on pink uses `--pink-ink`.
- One page background (`--background`) for every page, header and screen; never a second page tone. Raised elements use `--surface-1` (inputs), `--surface-2` (panels, dialogs) and `--surface-3` (popovers, menus).

## Typography

| Token | Size | Use |
| --- | --- | --- |
| `--text-xs` | 12px | Uppercase section labels, badges, captions |
| `--text-sm` | 13px | Secondary text, metadata, hints |
| `--text-md` | 14px | Body text, buttons, menu items |
| `--text-lg` | 16px | Inputs, row titles |
| `--text-xl` | 18px | Dialog and panel titles |
| `--text-2xl` | 24px | Empty-state and section headlines |
| `--text-3xl` | 34px | Page titles (24px on phones) |

- One font family: `--font-ui` (the system UI font).
- Three weights: `--weight-regular` (400), `--weight-medium` (500), `--weight-strong` (600).
- Section labels: `--text-xs`, uppercase, `--weight-strong`, pink, 0.06em tracking.

## Spacing and shape

- Spacing scale (4px base): `--space-1` 4, `--space-2` 8, `--space-3` 12, `--space-4` 16, `--space-5` 20, `--space-6` 24, `--space-8` 32, `--space-10` 40.
- Default container padding: dialogs and side panels `--space-6` (24px), `--space-5` on phones. Cards and list rows `--space-4`.
- Gaps: `--space-4` between form fields, `--space-6` between sections, `--space-2` between buttons.
- Radius: `--radius-sm` 8px (menu items), `--radius-md` 12px (inputs, cards), `--radius-lg` 18px (dialogs, panels, popovers), `--radius-pill` (buttons, chips).

## Controls

- Heights: `--control-sm` 36px (compact, desktop icon buttons), `--control-md` 44px (default buttons and inputs, all touch targets), `--control-lg` 52px (pickers, list rows).
- Touch targets are at least 44×44px on touch screens.
- Buttons come in four kinds:
  - Primary: filled pink pill (`.button.primary`, `.tonal-button`). Use one per view.
  - Secondary: outlined pill (`.button.secondary`, `.outline-button`).
  - Text: pink text (`.link-button`) for low-emphasis actions such as Cancel or Change.
  - Icon: round, transparent (`.icon-button`, `.row-icon`, `.dialog-close`).
  - Destructive actions use `.subtle-danger` text.
- Button labels never wrap.
- Use custom components, not native ones: `Dropdown` for selects, `DatePicker`/`TimePicker` for dates and times, `.switch` for on/off settings, round checkboxes for lists.
- Menus open toward available space and stay inside the viewport or player.

## Layout

- Dialogs: title (`--text-xl`), optional description (`--text-sm`, muted), content, then right-aligned actions. They become bottom sheets on phones.
- Side panels float on the right (rounded, 380px) and become bottom sheets on phones.
- Room-only settings (screening) stay in the room. Account, storage, notifications and app install live in the home Settings.
