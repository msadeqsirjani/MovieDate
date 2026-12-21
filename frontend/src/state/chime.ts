const key = 'moviedate-sounds';
let context: AudioContext | undefined;

export const soundsEnabled = () => localStorage.getItem(key) !== 'false';
export const setSoundsEnabled = (value: boolean) => localStorage.setItem(key, String(value));

export type Chime = 'join' | 'leave' | 'message';
const notes: Record<Chime, number[]> = {
  join: [659.25, 987.77],
  leave: [783.99, 523.25],
  message: [880],
};

export function chime(kind: Chime) {
  if (!soundsEnabled()) return;
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const start = context.currentTime + 0.02;
    notes[kind].forEach((frequency, index) => {
      const oscillator = context!.createOscillator();
      const gain = context!.createGain();
      const at = start + index * 0.13;
      oscillator.type = 'sine';
      oscillator.frequency.value = frequency;
      gain.gain.setValueAtTime(0, at);
      gain.gain.linearRampToValueAtTime(0.07, at + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.32);
      oscillator.connect(gain).connect(context!.destination);
      oscillator.start(at);
      oscillator.stop(at + 0.34);
    });
  } catch {
    /* Audio output is optional. */
  }
}
