import { createSignal, onCleanup } from 'solid-js';

type Direction = 'landscape' | 'portrait';
type LockableOrientation = ScreenOrientation & {
  lock?: (direction: Direction) => Promise<void>;
};

export function createFullscreen(frame: () => HTMLDivElement, onError: (message: string) => void) {
  const touch = matchMedia('(pointer: coarse)').matches || navigator.maxTouchPoints > 0;
  const [full, setFull] = createSignal(false);
  const [immersive, setImmersive] = createSignal(false);
  const [orientation, setOrientation] = createSignal<Direction>('landscape');
  let nativeElement: Element | undefined;
  let changing = false;

  function unlock() {
    try {
      screen.orientation?.unlock?.();
    } catch {
      // Some browsers do not expose orientation control.
    }
  }

  async function lock(direction: Direction) {
    try {
      if (document.fullscreenElement) await (screen.orientation as LockableOrientation)?.lock?.(direction);
    } catch {
      // The immersive layout rotates visually when the browser cannot lock orientation.
    }
  }

  function reset() {
    setFull(false);
    setImmersive(false);
    nativeElement = undefined;
    unlock();
  }

  async function fullscreen() {
    if (changing) return;
    changing = true;
    try {
      if (full()) {
        if (document.fullscreenElement === nativeElement) await document.exitFullscreen();
        reset();
        return;
      }
      const element = frame();
      if (!element) return;
      const target = touch ? element.parentElement : element;
      if (touch || !target?.requestFullscreen) {
        setOrientation('landscape');
        setImmersive(true);
        setFull(true);
      }
      if (target?.requestFullscreen) {
        nativeElement = target;
        try {
          await target.requestFullscreen();
          setFull(true);
          if (touch) await lock(orientation());
        } catch {
          nativeElement = undefined;
          setImmersive(true);
          setFull(true);
        }
      }
    } catch {
      onError('Could not change fullscreen mode.');
    } finally {
      changing = false;
    }
  }

  function toggleOrientation() {
    const direction = orientation() === 'landscape' ? 'portrait' : 'landscape';
    setOrientation(direction);
    void lock(direction);
  }

  function changed() {
    if (nativeElement && document.fullscreenElement !== nativeElement && !changing) reset();
  }
  function escape(event: KeyboardEvent) {
    if (event.key === 'Escape' && immersive()) void fullscreen();
  }
  document.addEventListener('fullscreenchange', changed);
  document.addEventListener('keydown', escape);
  onCleanup(() => {
    document.removeEventListener('fullscreenchange', changed);
    document.removeEventListener('keydown', escape);
    if (nativeElement && document.fullscreenElement === nativeElement) void document.exitFullscreen();
    unlock();
  });

  return { full, immersive, orientation, fullscreen, toggleOrientation };
}
