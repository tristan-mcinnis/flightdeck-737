// Cockpit sounds, synthesized with WebAudio (no audio files): switch clicks,
// a soft chime for cautions, a buzz for mistakes, and a low hum that follows
// the APU and engines. Off until the first click (browsers require it);
// M or the speaker button mutes. The choice is saved.

const KEY = 'fd737.mute';

export function createSound() {
  let ctx = null;
  let master = null;
  let hum = null;
  let muted = (typeof localStorage !== 'undefined' && localStorage.getItem(KEY) === '1');

  const init = () => {
    if (ctx || typeof AudioContext === 'undefined') return;
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.5;
    master.connect(ctx.destination);
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('pointerdown', init, { once: false, capture: true });
    // a click for every cockpit control
    document.addEventListener('click', (e) => {
      const t = e.target.closest?.('.cockpit button, .cockpit .slot, .cockpit [data-target]');
      if (t) play(t.closest('.slot, .lever') ? 'detent' : 'click');
    }, true);
  }

  function env(node, t0, a, d, peak) {
    node.gain.setValueAtTime(0, t0);
    node.gain.linearRampToValueAtTime(peak, t0 + a);
    node.gain.exponentialRampToValueAtTime(0.0001, t0 + a + d);
  }
  function tone(freq, dur, type = 'sine', peak = 0.2, at = 0) {
    const t0 = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const gn = ctx.createGain();
    o.type = type;
    o.frequency.value = freq;
    env(gn, t0, 0.005, dur, peak);
    o.connect(gn).connect(master);
    o.start(t0);
    o.stop(t0 + dur + 0.05);
  }
  function noise(dur, freq, peak = 0.3) {
    const t0 = ctx.currentTime;
    const buf = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * dur), ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / d.length) ** 3;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 1.2;
    const gn = ctx.createGain();
    gn.gain.value = peak;
    src.connect(f).connect(gn).connect(master);
    src.start(t0);
  }

  function play(kind) {
    if (!ctx || muted) return;
    if (ctx.state === 'suspended') ctx.resume();
    switch (kind) {
      case 'click': noise(0.03, 2600, 0.5); tone(1800, 0.02, 'square', 0.03); break;
      case 'detent': noise(0.06, 900, 0.6); tone(140, 0.05, 'triangle', 0.12); break;
      case 'step': tone(1320, 0.09, 'sine', 0.05); break;
      case 'done': [660, 880, 1320].forEach((f, i) => tone(f, 0.25, 'sine', 0.08, i * 0.11)); break;
      case 'chime': tone(1050, 0.5, 'sine', 0.12); tone(1050 * 1.5, 0.4, 'sine', 0.04); break;
      case 'buzz': tone(110, 0.28, 'sawtooth', 0.07); tone(116, 0.28, 'sawtooth', 0.05); break;
      default: break;
    }
  }

  // Low hum: APU whine plus engine rumble, following N and N2.
  play.engine = (s, running) => {
    if (!ctx) return;
    if (!hum) {
      const mk = (type, f) => { const o = ctx.createOscillator(); o.type = type; o.frequency.value = f; const gn = ctx.createGain(); gn.gain.value = 0; o.connect(gn).connect(master); o.start(); return { o, gn }; };
      hum = { apu: mk('sine', 400), eng: mk('sawtooth', 50) };
      const lp = ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 220;
      hum.eng.gn.disconnect();
      hum.eng.gn.connect(lp).connect(master);
    }
    const apuN = (s.apu?.n ?? 0) / 100;
    const n2 = Math.max(s.eng[0].n2, s.eng[1].n2) / 100;
    const t = ctx.currentTime;
    const live = running && !muted ? 1 : 0;
    hum.apu.o.frequency.setTargetAtTime(180 + apuN * 520, t, 0.3);
    hum.apu.gn.gain.setTargetAtTime(live * apuN * 0.012, t, 0.3);
    hum.eng.o.frequency.setTargetAtTime(30 + n2 * 70, t, 0.4);
    hum.eng.gn.gain.setTargetAtTime(live * n2 * 0.09, t, 0.4);
  };

  play.toggle = () => {
    muted = !muted;
    try { localStorage.setItem(KEY, muted ? '1' : '0'); } catch { /* private mode */ }
    init();
    if (master) master.gain.value = muted ? 0 : 0.5;
    return muted;
  };
  Object.defineProperty(play, 'muted', { get: () => muted });
  return play;
}
