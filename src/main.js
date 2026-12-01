import * as THREE from 'three';
import './style.css';
import { pmremTexture } from 'three/tsl';
import { shared, environment } from './core/tsl.js';
import { loadAssets } from './core/assets.js';
import { noise2, clamp } from './core/noise.js';
import { createTerrain } from './scene/terrain.js';
import { createStones } from './scene/stones.js';
import { createWater } from './scene/water.js';
import { createBridge } from './scene/bridge.js';
import { createTeahouse } from './scene/teahouse.js';
import { createLantern } from './scene/lantern.js';
import { createVegetation } from './scene/vegetation.js';
import { createLeaves } from './scene/leaf.js';
import { createRipples } from './scene/ripples.js';
import { createSky, createFireflies } from './scene/sky.js';
import { createPipeline } from './render/pipeline.js';
import { createAtmosphere, createSun } from './atmosphere.js';
import { createCameraRig, TOUR_LENGTH } from './camera.js';
import { createAudio } from './audio.js';

const $ = (id) => document.getElementById(id);
const canvas = $('view');
const params = new URLSearchParams(location.search);

// Lets the browser paint the loading line between the heavier build steps.
const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

async function start() {
  // WebGPU where the browser has it; the same code falls back to WebGL 2.
  const renderer = new THREE.WebGPURenderer({
    canvas, antialias: false, powerPreference: 'high-performance', forceWebGL: params.has('webgl'),
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  await renderer.init();

  const assets = await loadAssets((done) => {
    $('loading').textContent = `Gathering the garden… ${Math.round(done * 100)}%`;
  });
  $('loading').textContent = 'Filling the creek…';
  await breathe();

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(52, 1, 0.02, 120);
  camera.layers.enable(1);
  // The mirror copies the camera's projection before the first frame is drawn.
  camera.coordinateSystem = renderer.coordinateSystem;

  // The photographed forest lights the garden, turned so its sun matches ours.
  const FOREST_TURN = -1.9;
  environment.map = assets.hdr;
  scene.environmentNode = pmremTexture(assets.hdr).mul(shared.uEnvTint);
  scene.environmentRotation.set(0, FOREST_TURN, 0);

  // A little of the open-sky light stays in, so deep shade never turns to mud.
  shared.uBounce.value = assets.bounce && !params.has('nobounce') ? 0.85 : 0;
  if (params.has('noglints')) shared.uGlints.value = 0;
  const sun = createSun();
  const water = createWater();
  await breathe();

  // Layer 1 holds low or submerged things that never show in the reflection.
  const below = (object) => {
    object.traverse((o) => o.layers.set(1));
    scene.add(object);
  };
  scene.add(createTerrain());
  await breathe();
  const stones = createStones();
  scene.add(stones.group);
  below(stones.underwater);
  await breathe();
  scene.add(createBridge());
  const teahouse = createTeahouse();
  const lantern = createLantern();
  scene.add(teahouse.group, lantern.group);
  await breathe();
  const vegetation = createVegetation();
  scene.add(vegetation.group);
  below(vegetation.underlay);
  await breathe();
  const ripples = createRipples(water.flow, { enabled: !params.has('noripples') });
  const leaves = createLeaves(water.flow, ripples.splash);
  scene.add(leaves.group);
  const sky = createSky(assets.hdr);
  sky.uniforms.uRotation.value = FOREST_TURN;
  scene.add(sky.mesh);
  const fireflies = createFireflies();
  scene.add(fireflies.reflected);

  // Fine ground detail that is only worth drawing near the viewer.
  const detail = [];
  scene.traverse((o) => o.userData.reach && detail.push(o));
  function cullDetail() {
    for (const o of detail) {
      const s = o.boundingSphere;
      o.visible = camera.position.distanceTo(s.center) - s.radius < o.userData.reach;
    }
  }

  const pipeline = createPipeline(renderer, { scene, camera, sun, water, ripples, fireflies, params });
  const atmosphere = createAtmosphere({ scene, sun, sky, water, pipeline, teahouse, lantern, fireflies });
  const audio = createAudio();

  // ---- Interface ----
  const veil = $('veil'), controls = $('controls'), hint = $('hint'), skip = $('skip'), welcome = $('welcome');
  const slider = $('time'), timeLabel = $('timeLabel'), soundButton = $('sound');
  let tod = clamp(Number(params.get('t') ?? 0) || 0, 0, 1);
  let todShown = tod;
  let hintTimer = 0;

  const rig = createCameraRig(camera, canvas, {
    onSpot(name) {
      for (const b of document.querySelectorAll('[data-spot]')) b.setAttribute('aria-pressed', String(b.dataset.spot === name));
      skip.hidden = name !== null;
      // The controls step aside during the glide.
      document.body.classList.toggle('gliding', name === null);
      if (name === null) hint.classList.add('faded');
      if (name === 'creek') leaves.setLanding(0.02, 3.1);
      else if (name === 'bridge') leaves.setLanding(0.1, -7.6);
      else if (name === 'veranda') leaves.setLanding(0.5, -10.6);
    },
    onFade(dim) {
      veil.classList.toggle('dip', dim);
    },
    onTourEnd() {
      showHint();
    },
  });

  if (window.matchMedia('(pointer: coarse)').matches) hint.textContent = 'Drag to look · Pinch to move';

  function showHint() {
    hint.hidden = false;
    hint.classList.remove('faded');
    clearTimeout(hintTimer);
    hintTimer = setTimeout(() => hint.classList.add('faded'), 9000);
  }

  function setTime(value) {
    tod = clamp(value, 0, 1);
    slider.value = String(Math.round(tod * 1000));
    const text = atmosphere.label(tod);
    timeLabel.textContent = text;
    slider.setAttribute('aria-valuetext', text);
  }
  slider.addEventListener('input', () => setTime(slider.value / 1000));

  function reflectSound() {
    const on = audio.running && !audio.muted;
    soundButton.textContent = on ? 'Sound on' : 'Sound off';
    soundButton.setAttribute('aria-pressed', String(on));
  }

  async function begin(withSound) {
    welcome.classList.add('leaving');
    setTimeout(() => (welcome.hidden = true), 850);
    controls.hidden = false;
    audio.setMuted(!withSound);
    if (withSound) {
      try {
        await audio.start();
      } catch (error) {
        console.warn('Sound could not start', error);
      }
    }
    reflectSound();
  }
  function enterGarden(withSound) {
    rig.startTour();
    leaves.reset();
    setTimeout(() => leaves.begin(), 700);
    begin(withSound);
  }
  $('begin').addEventListener('click', () => enterGarden(true));
  $('quiet').addEventListener('click', () => enterGarden(false));
  skip.addEventListener('click', () => {
    rig.skipTour();
    showHint();
  });
  $('replay').addEventListener('click', () => {
    veil.classList.add('dip');
    setTimeout(() => {
      leaves.reset();
      rig.startTour();
      setTimeout(() => leaves.begin(), 700);
    }, 430);
  });
  for (const b of document.querySelectorAll('[data-spot]')) {
    b.addEventListener('click', () => {
      rig.goTo(b.dataset.spot);
      showHint();
    });
  }
  soundButton.addEventListener('click', async () => {
    if (!audio.running) {
      audio.setMuted(false);
      await audio.start();
    } else audio.setMuted(!audio.muted);
    reflectSound();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyH' && !e.ctrlKey && !e.metaKey && !e.altKey) document.body.classList.toggle('bare');
  });
  // Any movement of the pointer brings the controls back for a few seconds.
  let stirTimer = 0;
  const stir = () => {
    document.body.classList.add('stirred');
    clearTimeout(stirTimer);
    stirTimer = setTimeout(() => document.body.classList.remove('stirred'), 2800);
  };
  window.addEventListener('pointermove', stir);
  window.addEventListener('pointerdown', stir);

  // ---- Sizing, with the resolution stepping down on slower machines ----
  const maxRatio = Math.min(window.devicePixelRatio || 1, 2);
  let ratio = maxRatio;
  function resize() {
    const width = Math.max(1, canvas.clientWidth || window.innerWidth);
    const height = Math.max(1, canvas.clientHeight || window.innerHeight);
    // Hold a ceiling on the pixel count so very large screens stay smooth.
    const capped = Math.min(ratio, Math.sqrt(4.2e6 / (width * height)));
    pipeline.setSize(width, height, capped);
    camera.aspect = width / height;
    // On tall screens widen the vertical angle to keep the garden in frame.
    camera.fov = camera.aspect < 1.25 ? Math.min(80, (2 * Math.atan(Math.tan((62 * Math.PI) / 360) / camera.aspect) * 180) / Math.PI) : 52;
    camera.updateProjectionMatrix();
    fireflies.uniforms.uScale.value = pipeline.size.y / (2 * Math.tan((camera.fov * Math.PI) / 360));
  }
  window.addEventListener('resize', resize);
  resize();

  let slow = 0, frames = 0, sampled = 0;
  function adapt(dt) {
    if (document.hidden || dt > 0.25) return;
    frames++;
    sampled += dt;
    if (sampled < 2.5) return;
    slow = sampled / frames > 1 / 42 ? slow + 1 : 0;
    frames = sampled = 0;
    if (slow >= 2 && ratio > 0.7) {
      ratio = Math.max(0.7, Math.min(ratio, maxRatio) - 0.2);
      slow = 0;
      resize();
    }
  }

  let time = 0, previous = performance.now();
  function step(dt) {
    shared.uTimePrev.value = shared.uTime.value;
    time += dt;
    shared.uTime.value = time;
    // Slow breaths of wind with the odd stronger gust.
    const wind = clamp(0.38 + noise2(time * 0.16, 3) * 0.55 + Math.max(0, noise2(time * 0.43, 9)) * 0.45, 0.05, 1.1);
    shared.uWind.value = wind;
    todShown += (tod - todShown) * (1 - Math.exp(-dt * 5));
    if (Math.abs(todShown - tod) < 0.0005) todShown = tod;
    atmosphere.apply(todShown);
    sky.uniforms.uPrevEye.value.copy(camera.position);
    rig.update(dt);
    camera.updateMatrixWorld();
    cullDetail();
    leaves.update(dt, time, camera);
    ripples.update(dt, camera);
    water.update(dt);
    audio.update(camera, wind, todShown, time);
  }
  const draw = () => pipeline.render();

  function frame(now) {
    const dt = Math.max(0, Math.min(0.05, (now - previous) / 1000));
    adapt((now - previous) / 1000);
    previous = now;
    step(dt);
    draw();
  }

  setTime(tod);
  step(0.016);
  await pipeline.precompile();
  sun.shadow.needsUpdate = true;
  draw();
  // The first picture waits for its shaders; lift the veil only once it is done.
  await renderer.backend.device?.queue.onSubmittedWorkDone();
  $('loading').hidden = true;
  veil.classList.add('clear');
  welcome.hidden = false;
  renderer.setAnimationLoop(frame);

  if (params.has('debug')) {
    // Hooks for inspecting particular moments without waiting for them.
    // The anti-aliasing builds up over several frames, so draw a run of them.
    const settle = async (count = 32) => {
      for (let i = 0; i < count; i++) {
        await new Promise(requestAnimationFrame);
        draw();
      }
    };
    window.__garden = {
      renderer, scene, camera, rig, leaves, ripples, audio, setTime, TOUR_LENGTH, pipeline,
      // Only in the development server, for `npm run light`.
      bakeLight: import.meta.env.DEV
        ? async () => (await import('./tools/bake.js')).bakeLight({ renderer, scene, atmosphere, sky })
        : undefined,
      advance(seconds, fps = 30) {
        for (let i = 0; i < Math.round(seconds * fps); i++) step(1 / fps);
        return settle();
      },
      view(name, t = tod) {
        welcome.hidden = true;
        controls.hidden = false;
        setTime(t);
        todShown = tod;
        rig.enter(name);
        return this.advance(0.5);
      },
      tour(seconds, t = tod) {
        welcome.hidden = true;
        controls.hidden = false;
        setTime(t);
        todShown = tod;
        leaves.reset();
        rig.startTour();
        for (let i = 0; i < 21; i++) step(1 / 30);
        leaves.begin();
        return this.advance(Math.max(0, seconds - 0.7));
      },
      async peek(from, to, fov = 52) {
        const usual = camera.fov;
        camera.position.fromArray(from);
        camera.lookAt(...to);
        camera.fov = fov;
        camera.updateProjectionMatrix();
        camera.updateMatrixWorld();
        cullDetail();
        await settle();
        camera.fov = usual;
        camera.updateProjectionMatrix();
      },
      stats() {
        renderer.info.autoReset = false;
        renderer.info.reset();
        draw();
        const { drawCalls: calls, triangles } = renderer.info.render;
        renderer.info.autoReset = true;
        const backend = renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2';
        return { calls, triangles, size: pipeline.size.toArray(), backend };
      },
    };
  }

  renderer.onDeviceLost = (info) => {
    console.warn('Graphics device lost', info);
    $('loading').textContent = 'The graphics context was lost. Reload the page to return to the garden.';
    $('loading').hidden = false;
  };
}

start().catch((error) => {
  console.error(error);
  $('loading').textContent = String(error?.message).startsWith('Missing asset')
    ? 'Some garden files did not load. Run the page through its server (npm run dev) rather than opening the file directly.'
    : 'The garden could not be drawn. This page needs a browser with WebGPU or WebGL 2 enabled.';
});
