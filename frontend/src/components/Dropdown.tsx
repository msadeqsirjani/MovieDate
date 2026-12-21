import { createSignal, For, JSX, onCleanup, Show } from 'solid-js';
import { Check, ChevronDown } from 'lucide-solid';

export interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
  disabled?: boolean;
}

export function Dropdown<T extends string>(props: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (value: T) => void;
  placement?: 'up' | 'down';
  variant?: 'field' | 'compact';
  disabled?: boolean;
  icon?: JSX.Element;
  title?: string;
  class?: string;
}) {
  const [open, setOpen] = createSignal(false);
  const [active, setActive] = createSignal(0);
  let root!: HTMLDivElement;
  let list!: HTMLUListElement;
  const id = `dropdown-${Math.random().toString(36).slice(2)}`;
  const selected = () => props.options.find((option) => option.value === props.value);
  const dismiss = (event: PointerEvent) => {
    if (!root?.contains(event.target as Node)) setOpen(false);
  };
  window.addEventListener('pointerdown', dismiss);
  onCleanup(() => window.removeEventListener('pointerdown', dismiss));

  function show() {
    if (props.disabled) return;
    setActive(
      Math.max(
        0,
        props.options.findIndex((option) => option.value === props.value),
      ),
    );
    setOpen(true);
    queueMicrotask(() => list?.focus());
  }
  function choose(index: number) {
    const option = props.options[index];
    if (!option || option.disabled) return;
    props.onChange(option.value);
    setOpen(false);
    root.querySelector<HTMLButtonElement>('.dropdown-trigger')?.focus();
  }
  function move(delta: number) {
    const count = props.options.length;
    let next = active();
    for (let step = 0; step < count; step++) {
      next = (next + delta + count) % count;
      if (!props.options[next].disabled) break;
    }
    setActive(next);
    list.querySelector<HTMLElement>(`[data-index="${next}"]`)?.scrollIntoView({ block: 'nearest' });
  }
  function key(event: KeyboardEvent) {
    if (event.key === 'ArrowDown') move(1);
    else if (event.key === 'ArrowUp') move(-1);
    else if (event.key === 'Home') setActive(0);
    else if (event.key === 'End') setActive(props.options.length - 1);
    else if (event.key === 'Enter' || event.key === ' ') choose(active());
    else if (event.key === 'Escape' || event.key === 'Tab') {
      setOpen(false);
      if (event.key === 'Escape') root.querySelector<HTMLButtonElement>('.dropdown-trigger')?.focus();
    } else return;
    event.preventDefault();
    event.stopPropagation();
  }

  return (
    <div
      ref={root}
      class={`dropdown ${props.variant ?? 'field'} ${props.placement === 'up' ? 'up' : 'down'} ${props.class ?? ''}`}
      classList={{ open: open() }}
    >
      <button
        type="button"
        class="dropdown-trigger"
        aria-haspopup="listbox"
        aria-expanded={open()}
        aria-controls={id}
        aria-label={props.label}
        title={props.title ?? props.label}
        disabled={props.disabled}
        onClick={() => (open() ? setOpen(false) : show())}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            show();
          }
        }}
      >
        {props.icon}
        <Show when={props.variant !== 'compact'}>
          <span class="dropdown-text">
            <small>{props.label}</small>
            <span>{selected()?.label ?? ''}</span>
          </span>
        </Show>
        <Show when={props.variant === 'compact'}>
          <span class="dropdown-value">{selected()?.label ?? ''}</span>
        </Show>
        <ChevronDown class="dropdown-chevron" size={16} />
      </button>
      <Show when={open()}>
        <ul
          ref={list}
          id={id}
          class="dropdown-menu"
          role="listbox"
          tabIndex={-1}
          aria-label={props.label}
          aria-activedescendant={`${id}-${active()}`}
          onKeyDown={key}
        >
          <For each={props.options}>
            {(option, index) => (
              <li
                id={`${id}-${index()}`}
                data-index={index()}
                role="option"
                aria-selected={option.value === props.value}
                aria-disabled={option.disabled}
                classList={{
                  active: active() === index(),
                  selected: option.value === props.value,
                  disabled: !!option.disabled,
                }}
                onPointerEnter={() => !option.disabled && setActive(index())}
                onClick={() => choose(index())}
              >
                <span class="dropdown-option">
                  <span>{option.label}</span>
                  <Show when={option.hint}>
                    <small>{option.hint}</small>
                  </Show>
                </span>
                <Show when={option.value === props.value}>
                  <Check size={15} />
                </Show>
              </li>
            )}
          </For>
        </ul>
      </Show>
    </div>
  );
}
