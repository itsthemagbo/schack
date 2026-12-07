// Små ljud som skapas direkt i webbläsaren, så inga ljudfiler behövs.

export type SoundKind = 'move' | 'capture' | 'check' | 'end';

let ctx: AudioContext | null = null;
let enabled = true;

export function setSoundEnabled(on: boolean): void {
  enabled = on;
}

function context(): AudioContext | null {
  if (!ctx) {
    try {
      ctx = new AudioContext();
    } catch {
      return null;
    }
  }
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Kort "klack" av trä: brus genom ett filter plus en dov ton. */
function knock(ac: AudioContext, at: number, pitch: number, volume: number): void {
  const length = 0.09;
  const buffer = ac.createBuffer(1, Math.ceil(ac.sampleRate * length), ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 3);
  }
  const noise = ac.createBufferSource();
  noise.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = pitch * 6;
  filter.Q.value = 1.2;
  const noiseGain = ac.createGain();
  noiseGain.gain.value = volume * 0.9;
  noise.connect(filter).connect(noiseGain).connect(ac.destination);
  noise.start(at);

  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(pitch, at);
  osc.frequency.exponentialRampToValueAtTime(pitch * 0.6, at + 0.08);
  const gain = ac.createGain();
  gain.gain.setValueAtTime(volume, at);
  gain.gain.exponentialRampToValueAtTime(0.001, at + 0.1);
  osc.connect(gain).connect(ac.destination);
  osc.start(at);
  osc.stop(at + 0.12);
}

function tone(ac: AudioContext, at: number, freq: number, volume: number, length: number): void {
  const osc = ac.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = freq;
  const gain = ac.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(volume, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(ac.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

export function playSound(kind: SoundKind): void {
  if (!enabled) return;
  const ac = context();
  if (!ac) return;
  const now = ac.currentTime;
  if (kind === 'move') {
    knock(ac, now, 190, 0.35);
  } else if (kind === 'capture') {
    knock(ac, now, 150, 0.45);
    knock(ac, now + 0.045, 230, 0.3);
  } else if (kind === 'check') {
    knock(ac, now, 190, 0.35);
    tone(ac, now + 0.02, 880, 0.08, 0.25);
  } else {
    tone(ac, now, 523.25, 0.09, 0.5);
    tone(ac, now + 0.12, 659.25, 0.09, 0.5);
    tone(ac, now + 0.24, 783.99, 0.09, 0.7);
  }
}
