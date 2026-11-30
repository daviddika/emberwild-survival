// Emberwild — audio.js (Builder B, frontend)
// Synthesized WebAudio only: no audio files, no network. Written fresh
// for emberwild-survival.
// Exports per the module contract:
//   createAudio()              -> audio state object
//   playCue(audio, name)       -> one-shot effect; cue names:
//                               chop|mine|pick|eat|craft|hurt|howl|
//                               thunder|fire|rain|levelup|quest|click|
//                               build|boss|victory|defeat
//   setMuted(audio, m)
//   updateMusic(audio, world)  -> day/night pad + danger + rain/fire beds
//
// The AudioContext is created lazily inside playCue/updateMusic, i.e.
// only after the first user gesture has driven a game call, so the
// browser's autoplay policy is respected. Every call is guarded so the
// game never throws when audio is unavailable (headless, no gesture yet).

export function createAudio() {
  return {
    muted: false,
    ctx: null,        // AudioContext, created lazily
    master: null,     // master GainNode
    musicGain: null,  // pad GainNode
    rainGain: null,   // rain bed GainNode
    fireGain: null,   // fire crackle bed GainNode
    padOsc: [],       // current pad oscillators
    padKind: '',      // 'day' | 'night' | 'danger' | 'boss'
    _noiseBuf: null,  // shared white-noise buffer
    _started: false,
  };
}

function ensureCtx(audio) {
  if (audio.ctx) {
    if (audio.ctx.state === 'suspended') audio.ctx.resume().catch(() => {});
    return audio.ctx;
  }
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    const ctx = new AC();
    audio.ctx = ctx;
    audio.master = ctx.createGain();
    audio.master.gain.value = audio.muted ? 0 : 0.9;
    audio.master.connect(ctx.destination);
    audio.musicGain = ctx.createGain();
    audio.musicGain.gain.value = 0.0;
    audio.musicGain.connect(audio.master);
    audio.rainGain = ctx.createGain();
    audio.rainGain.gain.value = 0.0;
    audio.rainGain.connect(audio.master);
    audio.fireGain = ctx.createGain();
    audio.fireGain.gain.value = 0.0;
    audio.fireGain.connect(audio.master);
    // Shared 2s white-noise buffer for percussive / bed sounds.
    const len = ctx.sampleRate * 2;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    // Deterministic pseudo-noise (fixed-seed LCG): no Math.random anywhere.
    let ns = 123456789;
    for (let i = 0; i < len; i++) {
      ns = (Math.imul(ns, 1103515245) + 12345) >>> 0;
      data[i] = (ns / 4294967296) * 2 - 1;
    }
    audio._noiseBuf = buf;
    audio._started = true;
    startPad(audio, 'day');
    startBed(audio, audio.rainGain, 1200, 0.5);  // rain: highpassed noise
    startBed(audio, audio.fireGain, 400, 0.35);  // fire: lowpassed crackle
    return ctx;
  } catch (e) {
    return null;
  }
}

function tone(audio, opts) {
  // opts: {type, f0, f1, t, dur, vol, attack}
  const ctx = audio.ctx;
  if (!ctx || !audio.master) return;
  try {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const now = ctx.currentTime + (opts.t || 0);
    o.type = opts.type || 'sine';
    o.frequency.setValueAtTime(opts.f0 || 440, now);
    if (opts.f1) o.frequency.exponentialRampToValueAtTime(Math.max(1, opts.f1), now + (opts.dur || 0.2));
    const vol = opts.vol || 0.2;
    const atk = opts.attack || 0.005;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + atk);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (opts.dur || 0.2));
    o.connect(g);
    g.connect(audio.master);
    o.start(now);
    o.stop(now + (opts.dur || 0.2) + 0.05);
  } catch (e) { /* audio must never break the game */ }
}

function noise(audio, opts) {
  // opts: {t, dur, vol, freq, q, type}
  const ctx = audio.ctx;
  if (!ctx || !audio.master || !audio._noiseBuf) return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = audio._noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = opts.type || 'bandpass';
    f.frequency.value = opts.freq || 800;
    f.Q.value = opts.q || 1;
    const g = ctx.createGain();
    const now = ctx.currentTime + (opts.t || 0);
    const vol = opts.vol || 0.2;
    g.gain.setValueAtTime(0.0001, now);
    g.gain.exponentialRampToValueAtTime(vol, now + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, now + (opts.dur || 0.2));
    src.connect(f);
    f.connect(g);
    g.connect(audio.master);
    src.start(now);
    src.stop(now + (opts.dur || 0.2) + 0.05);
  } catch (e) { /* ignore */ }
}

function startPad(audio, kind) {
  const ctx = audio.ctx;
  if (!ctx || !audio.musicGain) return;
  try {
    for (const o of audio.padOsc) { try { o.stop(); } catch (e) {} }
    audio.padOsc = [];
    // Chord roots: day = warm major (C-E-G), night = minor (A-C-E),
    // danger = low dissonant (D-F-Ab), boss = deep drone (E-Bb).
    const chords = {
      day: [130.81, 164.81, 196.0, 261.63],
      night: [110.0, 130.81, 164.81, 220.0],
      danger: [73.42, 87.31, 103.83, 146.83],
      boss: [82.41, 116.54, 123.47, 164.81],
    };
    const freqs = chords[kind] || chords.day;
    for (const f of freqs) {
      const o = ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = f;
      o.detune.value = ((i * 37) % 11 - 5);
      const g = ctx.createGain();
      g.gain.value = 0.05;
      o.connect(g);
      g.connect(audio.musicGain);
      o.start();
      audio.padOsc.push(o);
    }
    audio.padKind = kind;
    audio.musicGain.gain.setTargetAtTime(kind === 'day' ? 0.5 : 0.65, ctx.currentTime, 1.5);
  } catch (e) { /* ignore */ }
}

function startBed(audio, gainNode, freq, vol) {
  const ctx = audio.ctx;
  if (!ctx || !audio._noiseBuf) return;
  try {
    const src = ctx.createBufferSource();
    src.buffer = audio._noiseBuf;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f);
    f.connect(g);
    g.connect(gainNode);
    src.start();
  } catch (e) { /* ignore */ }
}

export function playCue(audio, name) {
  if (!audio) return;
  const ctx = ensureCtx(audio);
  if (!ctx || audio.muted) return;
  try {
    switch (name) {
      case 'chop':
        noise(audio, { dur: 0.09, vol: 0.35, freq: 900, q: 1.5 });
        tone(audio, { type: 'sine', f0: 180, f1: 70, dur: 0.1, vol: 0.3 });
        break;
      case 'mine':
        tone(audio, { type: 'square', f0: 820, f1: 320, dur: 0.12, vol: 0.14 });
        noise(audio, { dur: 0.06, vol: 0.2, freq: 2400, q: 2 });
        break;
      case 'pick':
        tone(audio, { type: 'sine', f0: 660, f1: 880, dur: 0.12, vol: 0.18 });
        break;
      case 'eat':
        tone(audio, { type: 'sine', f0: 320, f1: 240, dur: 0.09, vol: 0.2 });
        tone(audio, { type: 'sine', f0: 300, f1: 210, dur: 0.09, vol: 0.2, t: 0.12 });
        break;
      case 'craft':
        tone(audio, { type: 'triangle', f0: 440, dur: 0.1, vol: 0.18 });
        tone(audio, { type: 'triangle', f0: 554, dur: 0.1, vol: 0.18, t: 0.09 });
        tone(audio, { type: 'triangle', f0: 659, dur: 0.16, vol: 0.2, t: 0.18 });
        break;
      case 'hurt':
        tone(audio, { type: 'sawtooth', f0: 220, f1: 90, dur: 0.25, vol: 0.25 });
        noise(audio, { dur: 0.15, vol: 0.2, freq: 500 });
        break;
      case 'howl':
        tone(audio, { type: 'sine', f0: 420, f1: 780, dur: 0.7, vol: 0.12, attack: 0.15 });
        tone(audio, { type: 'sine', f0: 780, f1: 520, dur: 0.6, vol: 0.1, attack: 0.1, t: 0.65 });
        break;
      case 'thunder':
        noise(audio, { dur: 1.4, vol: 0.4, freq: 140, q: 0.7, type: 'lowpass' });
        tone(audio, { type: 'sine', f0: 70, f1: 38, dur: 1.2, vol: 0.3 });
        break;
      case 'fire':
        noise(audio, { dur: 0.4, vol: 0.15, freq: 1600, q: 0.8 });
        break;
      case 'rain':
        noise(audio, { dur: 0.5, vol: 0.08, freq: 3000, q: 0.5, type: 'highpass' });
        break;
      case 'levelup':
        [523, 659, 784, 1047].forEach((f, i) =>
          tone(audio, { type: 'triangle', f0: f, dur: 0.18, vol: 0.2, t: i * 0.09 }));
        break;
      case 'quest':
        tone(audio, { type: 'sine', f0: 880, dur: 0.15, vol: 0.18 });
        tone(audio, { type: 'sine', f0: 1175, dur: 0.25, vol: 0.18, t: 0.12 });
        break;
      case 'click':
        tone(audio, { type: 'sine', f0: 950, f1: 700, dur: 0.05, vol: 0.12 });
        break;
      case 'build':
        tone(audio, { type: 'sine', f0: 150, f1: 80, dur: 0.15, vol: 0.3 });
        noise(audio, { dur: 0.1, vol: 0.25, freq: 700 });
        tone(audio, { type: 'triangle', f0: 520, dur: 0.1, vol: 0.15, t: 0.12 });
        break;
      case 'boss':
        tone(audio, { type: 'sawtooth', f0: 65, f1: 50, dur: 0.9, vol: 0.3, attack: 0.05 });
        tone(audio, { type: 'sine', f0: 55, f1: 40, dur: 1.0, vol: 0.3, attack: 0.05 });
        break;
      case 'victory':
        [523, 659, 784, 1047, 1319].forEach((f, i) =>
          tone(audio, { type: 'triangle', f0: f, dur: 0.3, vol: 0.2, t: i * 0.12 }));
        break;
      case 'defeat':
        [392, 330, 262, 196].forEach((f, i) =>
          tone(audio, { type: 'sine', f0: f, dur: 0.4, vol: 0.2, t: i * 0.18 }));
        break;
      default:
        tone(audio, { type: 'sine', f0: 600, dur: 0.08, vol: 0.12 });
        break;
    }
  } catch (e) { /* audio must never break the game */ }
}

export function setMuted(audio, m) {
  if (!audio) return;
  audio.muted = !!m;
  try {
    if (audio.ctx && audio.master) {
      audio.master.gain.setTargetAtTime(audio.muted ? 0 : 0.9, audio.ctx.currentTime, 0.05);
    }
  } catch (e) { /* ignore */ }
  try {
    localStorage.setItem('emberwild.muted.v1', audio.muted ? '1' : '0');
  } catch (e) { /* ignore */ }
}

// Called every frame (cheap: only retunes when the pad kind or the beds
// actually change). world may be a partial object in tests.
export function updateMusic(audio, world) {
  if (!audio || !world) return;
  const ctx = ensureCtx(audio);
  if (!ctx) return;
  try {
    const isNight = (world.clock || 0) >= 0.6;
    const bossNear = !!(world.bossNight || (world.enemies || []).some(
      (e) => e && (e.kind === 'gloomfang' || e.kind === 'emberfiend')));
    const danger = (world.enemies || []).some((e) => {
      if (!e || !world.player) return false;
      const dx = e.x - world.player.x;
      const dy = e.y - world.player.y;
      return dx * dx + dy * dy < 260 * 260;
    });
    const kind = bossNear ? 'boss' : danger ? 'danger' : isNight ? 'night' : 'day';
    if (kind !== audio.padKind) startPad(audio, kind);

    const w = world.weather || 'clear';
    const rainTarget = (w === 'rain' || w === 'storm') && !audio.muted ? 0.5 : 0.0;
    const fireTarget = (world.structures || []).some((s) => s && s.type === 'campfire' && s.lit)
      && !audio.muted ? 0.35 : 0.0;
    if (audio.rainGain) audio.rainGain.gain.setTargetAtTime(rainTarget, ctx.currentTime, 0.8);
    if (audio.fireGain) audio.fireGain.gain.setTargetAtTime(fireTarget, ctx.currentTime, 0.8);
  } catch (e) { /* ignore */ }
}
