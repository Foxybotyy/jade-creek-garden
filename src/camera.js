// The opening glide, the three places to stand, and drag-to-look.
import * as THREE from 'three';
import { BRIDGE, TEAHOUSE } from './core/layout.js';
import { clamp, smoothstep } from './core/noise.js';

const V = (x, y, z) => new THREE.Vector3(x, y, z);

// time (s), camera position, point looked at
const TOUR = [
  [0, [0.1, 0.235, 5.2], [0.0, -0.15, 3.76]],
  [4.5, [0.1, 0.232, 5.05], [-0.03, -0.13, 3.6]],
  [9.5, [0.04, 0.24, 3.0], [-0.08, -0.03, 0.9]],
  [14, [0.02, 0.27, 0.0], [-0.04, 0.15, -3.2]],
  [18.5, [0.0, 0.265, -3.4], [0.05, 0.27, -7.0]],
  [22.5, [-0.05, 0.28, -5.95], [0.75, 0.55, -10.2]],
  [27.5, [-0.5, 0.86, -6.8], [3.0, 1.25, -11.8]],
  [34, [-1.45, 1.92, -6.95], [3.65, 1.42, -11.7]],
];
export const TOUR_LENGTH = TOUR[TOUR.length - 1][0];

function hermite(index, t, out) {
  let i = 0;
  while (i < TOUR.length - 2 && t > TOUR[i + 1][0]) i++;
  const k0 = TOUR[Math.max(0, i - 1)], k1 = TOUR[i], k2 = TOUR[i + 1], k3 = TOUR[Math.min(TOUR.length - 1, i + 2)];
  const h = k2[0] - k1[0];
  const s = clamp((t - k1[0]) / h, 0, 1);
  const s2 = s * s, s3 = s2 * s;
  for (let c = 0; c < 3; c++) {
    const p1 = k1[index][c], p2 = k2[index][c];
    const m1 = i === 0 ? 0 : ((p2 - k0[index][c]) / (k2[0] - k0[0])) * h;
    const m2 = i + 2 > TOUR.length - 1 ? 0 : ((k3[index][c] - p1) / (k3[0] - k1[0])) * h;
    out.setComponent(c, (2 * s3 - 3 * s2 + 1) * p1 + (s3 - 2 * s2 + s) * m1 + (-2 * s3 + 3 * s2) * p2 + (s3 - s2) * m2);
  }
  return out;
}

const angles = (from, to) => {
  const d = new THREE.Vector3().subVectors(to, from).normalize();
  return { yaw: Math.atan2(-d.x, -d.z), pitch: Math.asin(d.y) };
};

const line = (points) => new THREE.CatmullRomCurve3(points, false, 'centripetal');

function makeSpots() {
  const spot = (curve, point, target) => {
    // Find the parameter closest to the preferred standing point.
    let best = 0, dist = 1e9;
    for (let i = 0; i <= 200; i++) {
      const d = curve.getPointAt(i / 200).distanceTo(point);
      if (d < dist) {
        dist = d;
        best = i / 200;
      }
    }
    return { curve, home: best, ...angles(point, target) };
  };
  const bridgeLine = [];
  for (let x = -1.75; x <= 1.76; x += 0.35) bridgeLine.push(V(x, BRIDGE.deckY(x) + 1.08, BRIDGE.z - 0.5 + 0.95));
  return {
    creek: spot(
      line([V(0.1, 0.22, 6.0), V(0.08, 0.22, 4.7), V(-0.02, 0.24, 2.9), V(0.0, 0.27, 1.2), V(0.02, 0.28, -0.8), V(0.02, 0.27, -3.2), V(0.0, 0.26, -5.0), V(-0.08, 0.3, -6.9), V(-0.25, 0.3, -8.9), V(-0.15, 0.3, -11.0), V(0.1, 0.3, -13.6)]),
      V(0.08, 0.23, 4.7), V(-0.05, -0.12, 2.9),
    ),
    bridge: spot(line(bridgeLine), V(-0.35, BRIDGE.deckY(-0.35) + 1.08, -4.55), V(2.5, 0.65, -11.2)),
    veranda: spot(
      line([V(3.12, TEAHOUSE.floorY + 0.74, -13.9), V(3.1, TEAHOUSE.floorY + 0.74, -12.3), V(3.05, TEAHOUSE.floorY + 0.74, -10.7), V(3.12, TEAHOUSE.floorY + 0.74, -9.85)]),
      V(3.05, TEAHOUSE.floorY + 0.74, -10.55), V(-0.5, 0.35, -6.8),
    ),
    reveal: spot(line([V(-1.45, 1.92, -6.95), V(-0.5, 1.74, -7.75), V(0.4, 1.55, -8.6)]), V(-1.45, 1.92, -6.95), V(3.65, 1.42, -11.7)),
  };
}

export function createCameraRig(camera, element, { onSpot, onFade, onTourEnd }) {
  const spots = makeSpots();
  const state = { mode: 'intro', spot: 'creek', tourTime: 0, s: spots.creek.home, sGoal: spots.creek.home, yaw: 0, pitch: 0, yawGoal: 0, pitchGoal: 0, clock: 0 };
  const look = { yaw: 0, pitch: 0 }; // free glance during the glide
  let pending = null;
  const pos = new THREE.Vector3(), target = new THREE.Vector3();

  function enter(name, at = null) {
    const sp = spots[name];
    state.mode = 'explore';
    state.spot = name;
    state.s = state.sGoal = at ?? sp.home;
    state.yaw = state.yawGoal = sp.yaw;
    state.pitch = state.pitchGoal = sp.pitch;
    onSpot(name);
  }

  /** Dissolve to another place. */
  function goTo(name) {
    pending = { name, t: 0, done: false };
    onFade(true);
    onSpot(name);
  }

  function startTour() {
    state.mode = 'tour';
    state.tourTime = 0;
    state.spot = null;
    look.yaw = look.pitch = 0;
    pending = null;
    onFade(false);
    onSpot(null);
  }

  function skipTour() {
    if (state.mode !== 'tour') return;
    goTo('reveal');
  }

  const pointers = new Map();
  let pinch = 0;
  element.addEventListener('pointerdown', (e) => {
    element.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    element.classList.add('dragging');
    pinch = 0;
  });
  const release = (e) => {
    pointers.delete(e.pointerId);
    if (!pointers.size) element.classList.remove('dragging');
    pinch = 0;
  };
  element.addEventListener('pointerup', release);
  element.addEventListener('pointercancel', release);
  element.addEventListener('pointermove', (e) => {
    const p = pointers.get(e.pointerId);
    if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    p.x = e.clientX;
    p.y = e.clientY;
    if (pointers.size === 2) {
      const [a, b] = [...pointers.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) travel((d - pinch) * 0.012);
      pinch = d;
      return;
    }
    const k = ((camera.fov * Math.PI) / 180 / element.clientHeight) * 1.35;
    if (state.mode === 'tour') {
      look.yaw = clamp(look.yaw + dx * k, -1.6, 1.6);
      look.pitch = clamp(look.pitch + dy * k, -0.6, 0.6);
    } else if (state.mode === 'explore') {
      state.yawGoal += dx * k;
      state.pitchGoal = clamp(state.pitchGoal + dy * k, -1.05, 0.85);
    }
  });

  /** Move along the current place; positive metres go the way you are facing. */
  function travel(metres) {
    if (state.mode !== 'explore') return;
    const curve = spots[state.spot].curve;
    const tangent = curve.getTangentAt(state.sGoal);
    const facing = tangent.x * -Math.sin(state.yaw) + tangent.z * -Math.cos(state.yaw);
    const sign = facing >= 0 ? 1 : -1;
    state.sGoal = clamp(state.sGoal + (sign * metres) / curve.getLength(), 0, 1);
  }

  element.addEventListener('wheel', (e) => {
    e.preventDefault();
    travel(clamp(-e.deltaY * (e.deltaMode === 1 ? 16 : 1), -160, 160) * 0.004);
  }, { passive: false });

  const keys = new Set();
  const MOVE = { KeyW: 1, ArrowUp: 1, KeyS: -1, ArrowDown: -1 };
  const TURN = { KeyA: 1, ArrowLeft: 1, KeyD: -1, ArrowRight: -1 };
  window.addEventListener('keydown', (e) => {
    // The time slider keeps its own arrow keys; focused buttons don't need them.
    if (e.target.closest?.('input')) return;
    if (e.code in MOVE || e.code in TURN) {
      keys.add(e.code);
      e.preventDefault();
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());

  function update(dt) {
    state.clock += dt;
    if (pending) {
      pending.t += dt;
      if (!pending.done && pending.t > 0.45) {
        enter(pending.name);
        pending.done = true;
        onFade(false);
      }
      if (pending.t > 1) pending = null;
    }

    if (state.mode === 'intro' || state.mode === 'tour') {
      if (state.mode === 'tour' && !pending) state.tourTime = Math.min(TOUR_LENGTH, state.tourTime + dt);
      const t = state.mode === 'intro' ? 0 : state.tourTime;
      hermite(1, t, pos);
      hermite(2, t, target);
      const a = angles(pos, target);
      if (!pointers.size) {
        const back = Math.exp(-dt * 0.5);
        look.yaw *= back;
        look.pitch *= back;
      }
      camera.position.copy(pos);
      // A slow breath, like crouching at the water's edge.
      const breath = 1 - smoothstep(5, 12, t);
      camera.position.x += Math.sin(state.clock * 0.43) * 0.006 * breath;
      camera.position.y += Math.sin(state.clock * 0.77) * 0.003 * breath;
      camera.rotation.set(a.pitch + look.pitch, a.yaw + look.yaw, 0, 'YXZ');
      if (state.mode === 'tour' && state.tourTime >= TOUR_LENGTH) {
        // Hand over seamlessly: the glide ends where the "reveal" place begins.
        const yaw = a.yaw + look.yaw, pitch = a.pitch + look.pitch;
        enter('reveal', 0);
        state.yaw = state.yawGoal = yaw;
        state.pitch = state.pitchGoal = pitch;
        onTourEnd();
      }
    } else {
      const sp = spots[state.spot];
      let move = 0, turn = 0;
      for (const k of keys) {
        move += MOVE[k] || 0;
        turn += TURN[k] || 0;
      }
      if (move) travel(move * dt * 1.1);
      state.yawGoal += turn * dt * 1.1;
      const ease = 1 - Math.exp(-dt * 9);
      state.yaw += (state.yawGoal - state.yaw) * ease;
      state.pitch += (state.pitchGoal - state.pitch) * ease;
      state.s += (state.sGoal - state.s) * (1 - Math.exp(-dt * 4));
      sp.curve.getPointAt(clamp(state.s, 0, 1), camera.position);
      camera.position.y += Math.sin(state.clock * 0.8) * 0.0025;
      camera.rotation.set(state.pitch, state.yaw, 0, 'YXZ');
    }
  }

  return {
    state,
    spots,
    update,
    goTo,
    enter,
    startTour,
    skipTour,
    endIntro: () => enter('creek'),
  };
}
