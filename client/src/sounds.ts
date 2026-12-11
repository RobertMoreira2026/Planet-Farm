// Sons do Planet Farm sintetizados com Web Audio — nenhum arquivo externo.
// O AudioContext só é criado/retomado no primeiro toque (regra do iOS).

let ctx: AudioContext | null = null;

function audio(): AudioContext | null {
  try {
    if (!ctx) {
      const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === "suspended") void ctx.resume();
    return ctx;
  } catch {
    return null;
  }
}

function tone(freq: number, at: number, dur: number, type: OscillatorType, gain = 0.12, slideTo?: number) {
  const ac = audio();
  if (!ac) return;
  const osc = ac.createOscillator();
  const g = ac.createGain();
  const t0 = ac.currentTime + at;
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
  g.gain.setValueAtTime(0, t0);
  g.gain.linearRampToValueAtTime(gain, t0 + 0.015);
  g.gain.exponentialRampToValueAtTime(0.001, t0 + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

export const sfx = {
  tap() {
    tone(520, 0, 0.07, "triangle", 0.06);
  },
  plant() {
    tone(220, 0, 0.12, "triangle", 0.14, 130);
    tone(392, 0.06, 0.1, "sine", 0.08);
  },
  water() {
    tone(880, 0, 0.22, "sine", 0.07, 320);
    tone(660, 0.08, 0.2, "sine", 0.05, 260);
  },
  harvest() {
    tone(659, 0, 0.1, "triangle", 0.11);
    tone(784, 0.07, 0.1, "triangle", 0.11);
    tone(1047, 0.14, 0.16, "triangle", 0.12);
  },
  levelUp() {
    tone(523, 0, 0.12, "square", 0.07);
    tone(659, 0.1, 0.12, "square", 0.07);
    tone(784, 0.2, 0.12, "square", 0.07);
    tone(1047, 0.3, 0.26, "square", 0.09);
  },
  expand() {
    tone(330, 0, 0.12, "triangle", 0.12);
    tone(494, 0.09, 0.12, "triangle", 0.12);
    tone(659, 0.18, 0.2, "triangle", 0.12);
  },
  error() {
    tone(160, 0, 0.18, "sawtooth", 0.06, 110);
  },
};
