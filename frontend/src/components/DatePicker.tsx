import { createSignal, For, onCleanup, Show } from 'solid-js';
import { CalendarDays, ChevronLeft, ChevronRight, Clock } from 'lucide-solid';

const startOfDay = (date: Date) => new Date(date.getFullYear(), date.getMonth(), date.getDate());
const sameDay = (a: Date, b: Date) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** Days shown for a month, padded to whole weeks starting on Sunday. */
export function monthGrid(year: number, month: number) {
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  const last = new Date(year, month + 1, 0);
  const weeks = Math.ceil((first.getDay() + last.getDate()) / 7);
  return Array.from({ length: weeks * 7 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return { date, inMonth: date.getMonth() === month };
  });
}

export function DatePicker(props: {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  min?: Date;
  max?: Date;
}) {
  const [open, setOpen] = createSignal(false);
  const [view, setView] = createSignal(new Date(props.value.getFullYear(), props.value.getMonth(), 1));
  const [focus, setFocus] = createSignal(startOfDay(props.value));
  let root!: HTMLDivElement;
  let grid!: HTMLDivElement;
  const dismiss = (event: PointerEvent) => {
    if (!root?.contains(event.target as Node)) setOpen(false);
  };
  window.addEventListener('pointerdown', dismiss);
  onCleanup(() => window.removeEventListener('pointerdown', dismiss));

  const allowed = (date: Date) =>
    (!props.min || date >= startOfDay(props.min)) && (!props.max || date <= startOfDay(props.max));
  const canPrevious = () => !props.min || view() > new Date(props.min.getFullYear(), props.min.getMonth(), 1);
  const canNext = () => !props.max || view() < new Date(props.max.getFullYear(), props.max.getMonth(), 1);
  const shift = (months: number) => setView(new Date(view().getFullYear(), view().getMonth() + months, 1));
  const weekdays = Array.from({ length: 7 }, (_, day) =>
    new Date(2026, 1, day + 1).toLocaleDateString(undefined, { weekday: 'narrow' }),
  );

  function show() {
    setView(new Date(props.value.getFullYear(), props.value.getMonth(), 1));
    setFocus(startOfDay(props.value));
    setOpen(true);
    queueMicrotask(() => grid?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus());
  }
  function pick(date: Date) {
    if (!allowed(date)) return;
    props.onChange(date);
    setOpen(false);
    root.querySelector<HTMLButtonElement>('.picker-trigger')?.focus();
  }
  function moveFocus(days: number) {
    const next = new Date(focus().getFullYear(), focus().getMonth(), focus().getDate() + days);
    if (!allowed(next)) return;
    setFocus(next);
    if (next.getMonth() !== view().getMonth() || next.getFullYear() !== view().getFullYear())
      setView(new Date(next.getFullYear(), next.getMonth(), 1));
    queueMicrotask(() => grid?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus());
  }
  function key(event: KeyboardEvent) {
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 };
    if (event.key in moves) moveFocus(moves[event.key]);
    else if (event.key === 'Enter' || event.key === ' ') pick(focus());
    else if (event.key === 'Escape') {
      setOpen(false);
      root.querySelector<HTMLButtonElement>('.picker-trigger')?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div ref={root} class="date-picker" classList={{ open: open() }}>
      <button
        type="button"
        class="picker-trigger"
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-label={`${props.label}: ${props.value.toLocaleDateString(undefined, { dateStyle: 'full' })}`}
        onClick={() => (open() ? setOpen(false) : show())}
      >
        <CalendarDays size={18} />
        <span class="picker-text">
          <small>{props.label}</small>
          <span>
            {props.value.toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' })}
          </span>
        </span>
      </button>
      <Show when={open()}>
        <div class="calendar" role="dialog" aria-label="Choose a date" onKeyDown={key}>
          <div class="calendar-head">
            <strong>{view().toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}</strong>
            <span>
              <button
                type="button"
                class="row-icon"
                aria-label="Previous month"
                disabled={!canPrevious()}
                onClick={() => shift(-1)}
              >
                <ChevronLeft size={18} />
              </button>
              <button
                type="button"
                class="row-icon"
                aria-label="Next month"
                disabled={!canNext()}
                onClick={() => shift(1)}
              >
                <ChevronRight size={18} />
              </button>
            </span>
          </div>
          <div class="calendar-grid" ref={grid} role="grid">
            <For each={weekdays}>{(day) => <span class="calendar-weekday">{day}</span>}</For>
            <For each={monthGrid(view().getFullYear(), view().getMonth())}>
              {(cell) => (
                <button
                  type="button"
                  role="gridcell"
                  class="calendar-day"
                  classList={{
                    outside: !cell.inMonth,
                    today: sameDay(cell.date, new Date()),
                    selected: sameDay(cell.date, props.value),
                  }}
                  tabIndex={sameDay(cell.date, focus()) ? 0 : -1}
                  disabled={!allowed(cell.date)}
                  aria-selected={sameDay(cell.date, props.value)}
                  aria-label={cell.date.toLocaleDateString(undefined, { dateStyle: 'full' })}
                  onClick={() => pick(cell.date)}
                >
                  {cell.date.getDate()}
                </button>
              )}
            </For>
          </div>
          <div class="calendar-foot">
            <button
              type="button"
              class="link-button"
              disabled={!allowed(startOfDay(new Date()))}
              onClick={() => pick(startOfDay(new Date()))}
            >
              Today
            </button>
          </div>
        </div>
      </Show>
    </div>
  );
}

const pad = (value: number) => String(value).padStart(2, '0');
/** Split "HH:MM" into 12-hour parts. */
export function timeParts(value: string) {
  const [hours, minutes] = value.split(':').map(Number);
  return { hour: hours % 12 || 12, minute: minutes, pm: hours >= 12 };
}
export function joinTime(hour: number, minute: number, pm: boolean) {
  return `${pad((hour % 12) + (pm ? 12 : 0))}:${pad(minute)}`;
}

/** Position of a dial number, 0 at 12 o'clock, in percent of the dial size. */
export function dialPoint(index: number, count = 12, radius = 40) {
  const angle = (index / count) * 2 * Math.PI;
  return { x: 50 + radius * Math.sin(angle), y: 50 - radius * Math.cos(angle) };
}

export function TimePicker(props: { label: string; value: string; onChange: (value: string) => void }) {
  const [open, setOpen] = createSignal(false);
  const [mode, setMode] = createSignal<'hour' | 'minute'>('hour');
  const [draft, setDraft] = createSignal(timeParts(props.value));
  let root!: HTMLDivElement;
  let dial!: HTMLDivElement;
  let dragging = false;
  const label = () => {
    const { hour, minute, pm } = timeParts(props.value);
    return new Date(2000, 0, 1, (hour % 12) + (pm ? 12 : 0), minute).toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    });
  };
  const dismiss = (event: PointerEvent) => {
    if (!root?.contains(event.target as Node)) setOpen(false);
  };
  window.addEventListener('pointerdown', dismiss);
  onCleanup(() => window.removeEventListener('pointerdown', dismiss));
  function show() {
    setDraft(timeParts(props.value));
    setMode('hour');
    setOpen(true);
    queueMicrotask(() => dial?.focus());
  }
  function close() {
    setOpen(false);
    root.querySelector<HTMLButtonElement>('.picker-trigger')?.focus();
  }
  function confirm() {
    const { hour, minute, pm } = draft();
    props.onChange(joinTime(hour, minute, pm));
    close();
  }
  const numbers = () =>
    mode() === 'hour'
      ? Array.from({ length: 12 }, (_, index) => ({
          value: index === 0 ? 12 : index,
          label: String(index === 0 ? 12 : index),
        }))
      : Array.from({ length: 12 }, (_, index) => ({ value: index * 5, label: pad(index * 5) }));
  const selectedIndex = () => (mode() === 'hour' ? draft().hour % 12 : draft().minute / 5);
  const handAngle = () => (mode() === 'hour' ? (draft().hour % 12) * 30 : draft().minute * 6);
  function pick(clientX: number, clientY: number, finish: boolean) {
    const rect = dial.getBoundingClientRect();
    const x = clientX - rect.left - rect.width / 2;
    const y = clientY - rect.top - rect.height / 2;
    let degrees = (Math.atan2(x, -y) * 180) / Math.PI;
    if (degrees < 0) degrees += 360;
    if (mode() === 'hour') {
      const hour = Math.round(degrees / 30) % 12 || 12;
      setDraft({ ...draft(), hour });
      if (finish) setMode('minute');
    } else {
      const minute = Math.round(degrees / 6) % 60;
      setDraft({ ...draft(), minute: finish ? (Math.round(minute / 5) * 5) % 60 : minute });
    }
  }
  function key(event: KeyboardEvent) {
    const step =
      event.key === 'ArrowUp' || event.key === 'ArrowRight'
        ? 1
        : event.key === 'ArrowDown' || event.key === 'ArrowLeft'
          ? -1
          : 0;
    if (step) {
      event.preventDefault();
      if (mode() === 'hour') setDraft({ ...draft(), hour: ((draft().hour - 1 + step + 12) % 12) + 1 });
      else setDraft({ ...draft(), minute: (draft().minute + step * 5 + 60) % 60 });
    } else if (event.key === 'Enter') {
      event.preventDefault();
      if (mode() === 'hour') setMode('minute');
      else confirm();
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  }
  return (
    <div ref={root} class="date-picker time" classList={{ open: open() }}>
      <button
        type="button"
        class="picker-trigger"
        aria-haspopup="dialog"
        aria-expanded={open()}
        aria-label={`${props.label}: ${label()}`}
        onClick={() => (open() ? setOpen(false) : show())}
      >
        <Clock size={18} />
        <span class="picker-text">
          <small>{props.label}</small>
          <span>{label()}</span>
        </span>
      </button>
      <Show when={open()}>
        <div class="clock-picker" role="dialog" aria-label="Choose a time">
          <p class="clock-title">Select time</p>
          <div class="clock-header">
            <button
              type="button"
              class="clock-segment"
              classList={{ active: mode() === 'hour' }}
              aria-label={`Hour ${draft().hour}`}
              onClick={() => setMode('hour')}
            >
              {draft().hour}
            </button>
            <span class="clock-colon">:</span>
            <button
              type="button"
              class="clock-segment"
              classList={{ active: mode() === 'minute' }}
              aria-label={`Minute ${pad(draft().minute)}`}
              onClick={() => setMode('minute')}
            >
              {pad(draft().minute)}
            </button>
            <div class="clock-period" role="radiogroup" aria-label="AM or PM">
              <button
                type="button"
                role="radio"
                aria-checked={!draft().pm}
                classList={{ active: !draft().pm }}
                onClick={() => setDraft({ ...draft(), pm: false })}
              >
                AM
              </button>
              <button
                type="button"
                role="radio"
                aria-checked={draft().pm}
                classList={{ active: draft().pm }}
                onClick={() => setDraft({ ...draft(), pm: true })}
              >
                PM
              </button>
            </div>
          </div>
          <div
            ref={dial}
            class="clock-dial"
            tabIndex={0}
            role="slider"
            aria-label={mode() === 'hour' ? 'Hour' : 'Minute'}
            aria-valuenow={mode() === 'hour' ? draft().hour : draft().minute}
            aria-valuemin={mode() === 'hour' ? 1 : 0}
            aria-valuemax={mode() === 'hour' ? 12 : 59}
            onKeyDown={key}
            onPointerDown={(event) => {
              dragging = true;
              event.currentTarget.setPointerCapture(event.pointerId);
              pick(event.clientX, event.clientY, false);
            }}
            onPointerMove={(event) => dragging && pick(event.clientX, event.clientY, false)}
            onPointerUp={(event) => {
              dragging = false;
              pick(event.clientX, event.clientY, true);
            }}
          >
            <span class="clock-center" />
            <span class="clock-hand" style={{ transform: `rotate(${handAngle()}deg)` }}>
              <span class="clock-knob" />
            </span>
            <For each={numbers()}>
              {(number, index) => {
                const point = dialPoint(index());
                return (
                  <span
                    class="clock-number"
                    classList={{ selected: index() === selectedIndex() }}
                    style={{ left: `${point.x}%`, top: `${point.y}%` }}
                  >
                    {number.label}
                  </span>
                );
              }}
            </For>
          </div>
          <div class="clock-actions">
            <button type="button" class="link-button" onClick={close}>
              Cancel
            </button>
            <button type="button" class="link-button" onClick={confirm}>
              OK
            </button>
          </div>
        </div>
      </Show>
    </div>
  );
}
