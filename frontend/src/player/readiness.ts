import { Session } from '../sync';

// A short decoder seek or buffer fluctuation should not pause the entire room.
const STALL_GRACE_MS = 850;

export function createReadiness(
  session: Session,
  element: () => HTMLVideoElement,
  source: () => string | undefined,
  blocked: () => boolean,
  extraReady: () => boolean = () => true,
) {
  let waitingSince: number | undefined;
  let stalled = false;

  function clearStall() {
    waitingSince = undefined;
    stalled = false;
  }

  function report() {
    const video = element();
    if (!video || !source() || blocked()) {
      clearStall();
      session.ready(false);
      return;
    }
    const ready = video.readyState >= 3 && !video.seeking && extraReady();
    if (ready) {
      clearStall();
      session.ready(true);
      return;
    }
    if (session.state().phase !== 'playing') {
      // Loading and committed seeks require an actual readiness barrier.
      session.ready(false);
      return;
    }
    const now = performance.now();
    waitingSince ??= now;
    if (now - waitingSince >= STALL_GRACE_MS) {
      stalled = true;
      session.ready(false);
    }
  }

  return { report, clearStall, stalling: () => stalled };
}
