// Every sound is synthesised: water over stones, leaves in the breeze, and
// summer cicadas far off, giving way to the evening higurashi.
import { rng, smoothstep, clamp } from './core/noise.js';
import { BOULDERS } from './core/layout.js';

function makeBuffer(ctx, seconds, channels, fill) {
  const rate = ctx.sampleRate;
  const buffer = ctx.createBuffer(channels, Math.floor(seconds * rate), rate);
  for (let c = 0; c < channels; c++) fill(buffer.getChannelData(c), rate, c);
  return buffer;
}

// Fold the tail of a noise bed back over its head so the loop has no seam.
function seamless(data, rate, fade = 0.4) {
  const n = Math.floor(fade * rate), end = data.length - n;
  for (let i = 0; i < n; i++) {
    const k = i / n;
    data[i] = data[i] * Math.sin((k * Math.PI) / 2) + data[end + i] * Math.cos((k * Math.PI) / 2);
  }
  data.fill(0, end);
  return end / rate;
}

function normalise(data, peak) {
  let max = 1e-6;
  for (let i = 0; i < data.length; i++) max = Math.max(max, Math.abs(data[i]));
  for (let i = 0; i < data.length; i++) data[i] *= peak / max;
}

// Hundreds of tiny air bubbles, each a rising, quickly fading tone.
function bubbles(ctx, seconds, seed, perSecond) {
  const r = rng(seed);
  return makeBuffer(ctx, seconds, 1, (data, rate) => {
    const total = Math.floor(seconds * perSecond);
    for (let e = 0; e < total; e++) {
      const start = Math.floor(r() * data.length);
      const freq = 330 * Math.pow(2, Math.pow(r(), 1.3) * 2.9);
      const tau = 0.004 + (r() * 0.022 * 600) / (freq + 200);
      const amp = Math.pow(r(), 2.6) * (0.4 + 0.6 * Math.sin((e / total) * 31) ** 2);
      const rise = r() * 0.9 + 0.15;
      const len = Math.floor(tau * 5 * rate);
      let phase = 0;
      for (let i = 0; i < len; i++) {
        const t = i / rate;
        phase += (2 * Math.PI * freq * (1 + (rise * t) / (tau * 4))) / rate;
        data[(start + i) % data.length] += Math.sin(phase) * Math.exp(-t / tau) * Math.min(1, t / 0.0015) * amp;
      }
    }
    normalise(data, 0.85);
  });
}

function pinkNoise(ctx, seconds, seed) {
  const r = rng(seed);
  const buffer = makeBuffer(ctx, seconds, 2, (data) => {
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < data.length; i++) {
      const w = r() * 2 - 1;
      b0 = 0.99765 * b0 + w * 0.099046;
      b1 = 0.963 * b1 + w * 0.2965164;
      b2 = 0.57 * b2 + w * 1.0526913;
      data[i] = (b0 + b1 + b2 + w * 0.1848) * 0.11;
    }
  });
  let loopEnd = seconds;
  for (let c = 0; c < 2; c++) loopEnd = seamless(buffer.getChannelData(c), ctx.sampleRate);
  return { buffer, loopEnd };
}

// Dry little ticks of leaf brushing leaf.
function leafTicks(ctx, seconds, seed) {
  const r = rng(seed);
  return makeBuffer(ctx, seconds, 2, (data, rate) => {
    for (let e = 0; e < seconds * 90; e++) {
      const start = Math.floor(r() * data.length), len = Math.floor(r.range(0.002, 0.014) * rate), amp = Math.pow(r(), 3);
      for (let i = 0; i < len; i++) data[(start + i) % data.length] += (r() * 2 - 1) * Math.sin((Math.PI * i) / len) * amp;
    }
    normalise(data, 0.7);
  });
}

// "Miiin-min-min": a rasping pulsed tone that swells in phrases.
function minminCicada(ctx) {
  const r = rng(61);
  return makeBuffer(ctx, 17, 1, (data, rate) => {
    const phrase = (at, length, level) => {
      let p1 = 0, p2 = 0, p3 = 0;
      const start = Math.floor(at * rate), n = Math.floor(length * rate);
      for (let i = 0; i < n; i++) {
        const t = i / rate, k = t / length;
        const f = 4300 + Math.sin(Math.min(1, k * 2.2) * Math.PI * 0.5) * 260 - smoothstep(0.7, 1, k) * 380 + Math.sin(t * 31) * 25;
        p1 += (2 * Math.PI * f) / rate;
        p2 += (2 * Math.PI * f * 1.19) / rate;
        p3 += (2 * Math.PI * 205) / rate;
        const pulse = Math.pow(0.5 + 0.5 * Math.sin(p3), 2.5);
        const env = smoothstep(0, 0.28, k) * (1 - smoothstep(0.66, 1, k));
        data[(start + i) % data.length] += (Math.sin(p1) + 0.55 * Math.sin(p2) + (r() - 0.5) * 0.5) * pulse * env * level;
      }
    };
    let at = 0.3;
    for (let i = 0; i < 6; i++) {
      phrase(at, 1.05, 0.55 + i * 0.06);
      at += 1.12;
    }
    phrase(at, 2.6, 0.7);
    phrase(11.4, 1.0, 0.25);
    phrase(12.5, 1.0, 0.3);
    phrase(13.6, 2.2, 0.28);
    normalise(data, 0.6);
  });
}

// The evening cicada: "kana-kana-kana", falling in pitch and fading away.
function higurashi(ctx) {
  const r = rng(83);
  return makeBuffer(ctx, 23, 1, (data, rate) => {
    const call = (at, base, level) => {
      let t0 = at, gap = 0.17;
      const notes = 19;
      for (let n = 0; n < notes; n++) {
        const k = n / notes;
        const env = Math.min(1, 0.3 + k * 2.4) * (1 - smoothstep(0.6, 1, k) * 0.9) * level;
        const len = gap * 0.82;
        const freq = base - k * 520 + (r() - 0.5) * 50;
        let phase = 0, pulse = 0;
        const start = Math.floor(t0 * rate), count = Math.floor(len * rate);
        for (let i = 0; i < count; i++) {
          const s = i / count;
          phase += (2 * Math.PI * freq * (1.06 - 0.13 * s)) / rate;
          pulse += (2 * Math.PI * 188) / rate;
          const shape = Math.pow(Math.sin(Math.PI * Math.min(1, s * 1.05)), 0.7);
          data[(start + i) % data.length] += (Math.sin(phase) + 0.25 * Math.sin(phase * 2.01)) * (0.6 + 0.4 * Math.sin(pulse)) * shape * env;
        }
        t0 += gap;
        gap *= 0.975 + k * 0.014;
      }
    };
    call(0.4, 4150, 0.8);
    call(5.6, 3750, 0.4);
    call(10.8, 4350, 0.6);
    call(17.2, 3900, 0.3);
    normalise(data, 0.6);
  });
}

function impulse(ctx, seconds) {
  const r = rng(5);
  return makeBuffer(ctx, seconds, 2, (data, rate) => {
    let low = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / rate;
      low += (r() * 2 - 1 - low) * 0.35;
      data[i] = low * Math.exp(-t * 2.6) * Math.min(1, t / 0.03);
    }
  });
}

export function createAudio() {
  let ctx = null, master, nodes;
  let muted = false;

  function build() {
    const Context = window.AudioContext || window.webkitAudioContext;
    ctx = new Context();
    master = ctx.createGain();
    master.gain.value = 0;
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -12;
    limiter.ratio.value = 6;
    master.connect(limiter).connect(ctx.destination);

    const reverb = ctx.createConvolver();
    reverb.buffer = impulse(ctx, 2.4);
    const wet = ctx.createGain();
    wet.gain.value = 0.55;
    reverb.connect(wet).connect(master);

    const gain = (value, to = master) => {
      const g = ctx.createGain();
      g.gain.value = value;
      g.connect(to);
      return g;
    };
    const filter = (type, frequency, q, to) => {
      const f = ctx.createBiquadFilter();
      f.type = type;
      f.frequency.value = frequency;
      f.Q.value = q;
      f.connect(to);
      return f;
    };
    const loop = (buffer, to, { rate = 1, offset = 0, loopEnd } = {}) => {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.loop = true;
      src.loopEnd = loopEnd ?? buffer.duration;
      src.playbackRate.value = rate;
      src.connect(to);
      src.start(0, offset % buffer.duration);
      return src;
    };

    // The broad hush of moving water.
    const pink = pinkNoise(ctx, 9.3, 12);
    const bed = gain(0.17);
    loop(pink.buffer, filter('bandpass', 620, 0.55, bed), { loopEnd: pink.loopEnd });
    loop(pink.buffer, filter('bandpass', 1800, 1.1, gain(0.22, bed)), { rate: 0.83, offset: 3, loopEnd: pink.loopEnd });

    // Babbling voices placed on the boulders.
    const bubbleA = bubbles(ctx, 7.3, 21, 60), bubbleB = bubbles(ctx, 11.1, 22, 42);
    const voices = [1, 0, 6, 9, 12].map((index, i) => {
      const b = BOULDERS[index];
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 0.9;
      panner.rolloffFactor = 1.35;
      panner.positionX.value = b.x;
      panner.positionY.value = 0.05;
      panner.positionZ.value = b.z;
      panner.connect(gain(0.3));
      loop(i % 2 ? bubbleB : bubbleA, panner, { rate: 0.82 + i * 0.09, offset: i * 1.7 });
      return panner;
    });
    const near = gain(0.055);
    loop(bubbleB, near, { rate: 1.17, offset: 5 });

    // Leaves.
    const rustle = gain(0.02);
    const rustleBand = filter('highpass', 2300, 0.4, filter('lowpass', 7200, 0.5, rustle));
    loop(pink.buffer, rustleBand, { rate: 1.31, offset: 1, loopEnd: pink.loopEnd });
    const ticks = gain(0.01);
    loop(leafTicks(ctx, 6.7, 33), filter('bandpass', 4200, 0.7, ticks));

    // Cicadas, kept at a distance by filtering and reverberation.
    const chorus = (buffer, cutoff, pan, rate, offset) => {
      const level = ctx.createGain();
      level.gain.value = 0;
      const low = filter('lowpass', cutoff, 0.3, level);
      loop(buffer, low, { rate, offset });
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      level.connect(panner);
      panner.connect(gain(0.45));
      panner.connect(reverb);
      return level;
    };
    const minmin = minminCicada(ctx);
    const evening = higurashi(ctx);
    const day = [chorus(minmin, 5600, -0.65, 1, 0), chorus(minmin, 4600, 0.55, 0.93, 8.2)];
    const dusk = [chorus(evening, 6000, 0.45, 1, 0), chorus(evening, 4200, -0.55, 0.91, 9.7)];
    const drone = ctx.createGain();
    drone.gain.value = 0;
    drone.connect(reverb);
    drone.connect(gain(0.35));
    const throb = ctx.createGain();
    throb.gain.value = 0.55;
    throb.connect(drone);
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 108;
    const depth = ctx.createGain();
    depth.gain.value = 0.45;
    lfo.connect(depth).connect(throb.gain);
    lfo.start();
    loop(pink.buffer, filter('bandpass', 5400, 7, throb), { rate: 1.07, offset: 4, loopEnd: pink.loopEnd });

    nodes = { rustle, ticks, day, dusk, drone };
  }

  /** Must be called from a click or key press so the browser allows sound. */
  async function start() {
    if (!ctx) build();
    await ctx.resume();
    fade();
  }

  function fade() {
    if (!ctx) return;
    master.gain.cancelScheduledValues(ctx.currentTime);
    master.gain.setTargetAtTime(muted || document.hidden ? 0 : 1.9, ctx.currentTime, muted || document.hidden ? 0.15 : 0.9);
  }
  document.addEventListener('visibilitychange', fade);

  let last = 0;
  function update(camera, wind, tod, time) {
    if (!ctx || time - last < 0.08) return;
    last = time;
    const now = ctx.currentTime;
    const set = (param, value, tau = 0.25) => param.setTargetAtTime(value, now, tau);
    const L = ctx.listener;
    const e = camera.matrixWorld.elements;
    if (L.positionX) {
      set(L.positionX, camera.position.x, 0.08);
      set(L.positionY, camera.position.y, 0.08);
      set(L.positionZ, camera.position.z, 0.08);
      set(L.forwardX, -e[8], 0.08);
      set(L.forwardY, -e[9], 0.08);
      set(L.forwardZ, -e[10], 0.08);
      set(L.upX, e[4], 0.08);
      set(L.upY, e[5], 0.08);
      set(L.upZ, e[6], 0.08);
    } else {
      L.setPosition(camera.position.x, camera.position.y, camera.position.z);
      L.setOrientation(-e[8], -e[9], -e[10], e[4], e[5], e[6]);
    }
    const gust = clamp(wind, 0, 1.2);
    const canopy = 0.7 + 0.5 * smoothstep(0.25, 1.8, camera.position.y);
    set(nodes.rustle.gain, (0.012 + gust * gust * 0.12) * canopy, 0.4);
    set(nodes.ticks.gain, Math.max(0, gust - 0.28) * 0.075 * canopy, 0.3);

    const afternoon = 1 - smoothstep(0.35, 0.78, tod);
    const twilight = smoothstep(0.34, 0.7, tod) * (1 - 0.45 * smoothstep(0.85, 1, tod));
    const swell = 0.75 + 0.25 * Math.sin(time * 0.13);
    set(nodes.day[0].gain, afternoon * 0.15 * swell, 1.2);
    set(nodes.day[1].gain, afternoon * 0.095, 1.2);
    set(nodes.dusk[0].gain, twilight * 0.19, 1.2);
    set(nodes.dusk[1].gain, twilight * 0.12, 1.2);
    set(nodes.drone.gain, (1 - smoothstep(0.45, 0.92, tod)) * 0.085 * (0.65 + 0.35 * Math.sin(time * 0.071 + 2)), 1.5);
  }

  return {
    start,
    update,
    setMuted(value) {
      muted = value;
      fade();
    },
    get muted() {
      return muted;
    },
    get running() {
      return !!ctx && ctx.state === 'running';
    },
    get context() {
      return ctx;
    },
    get output() {
      return master;
    },
  };
}
