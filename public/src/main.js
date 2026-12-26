import * as THREE from 'three';
import { createWorld } from './world.js';
import { ViewModel } from './viewmodel.js';
import { UI } from './ui.js';
import { AudioSystem } from './audio.js';
import { Network } from './net.js';
import { Game } from './game.js';
import { Recorder } from './recorder.js';

function boot() {
  const canvas = document.getElementById('scene');
  const bootError = document.getElementById('boot-error');

  const fail = (message) => {
    bootError.hidden = false;
    bootError.textContent = `NULLPOINT FAILED TO START\n\n${message}\n\nTry a recent desktop version of Chrome, Edge, Firefox or Safari with WebGL enabled.`;
  };

  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  } catch (err) {
    fail(`WebGL could not be initialised: ${err.message}`);
    return;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.02;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;

  const camera = new THREE.PerspectiveCamera(56, window.innerWidth / window.innerHeight, 0.06, 220);
  camera.rotation.order = 'YXZ';

  let world;
  try {
    world = createWorld(renderer);
  } catch (err) {
    console.error(err);
    fail(`The arena failed to build: ${err.message}`);
    return;
  }

  const ui = new UI();
  const audio = new AudioSystem();
  const viewmodel = new ViewModel();
  viewmodel.setSize(window.innerWidth, window.innerHeight);

  let game = null;
  const net = new Network({
    onSnapshot: (snapshot) => game?.handleSnapshot(snapshot),
    onError: (message) => {
      if (game?.active) showLostConnection(message);
      else ui.showMenuError(message);
    },
    onClose: () => {
      if (game?.active) showLostConnection('Connection to the arena was lost.');
    },
  });
  game = new Game({
    scene: world.scene,
    camera,
    renderer,
    ui,
    audio,
    viewmodel,
    network: net,
  });
  // In-game match recorder: V toggles it, and the pause/gate card has buttons.
  const recorder = new Recorder({
    canvas,
    onChange: (state) => {
      ui.setRecording(state);
      if (state.error === 'unsupported') ui.notify('RECORDING IS NOT SUPPORTED IN THIS BROWSER', { tone: 'warn' });
      else if (state.error === 'cancelled') ui.notify('RECORDING CANCELLED');
      else if (state.saved) {
        const secs = Math.round(state.seconds || 0);
        const mb = ((state.bytes || 0) / 1_048_576).toFixed(1);
        ui.notify(`RECORDING SAVED · ${state.saved} · ${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')} · ${mb} MB`, { tone: 'ok', duration: 6000 });
      } else if (state.recording) {
        ui.notify(state.tabCapture ? 'RECORDING STARTED · PRESS V TO STOP' : 'RECORDING STARTED (GAME VIEW ONLY)', { tone: 'rec', duration: 3200 });
      }
    },
  });
  ui.setRecording({
    micEnabled: recorder.micEnabled,
    recording: false,
    starting: false,
    micActive: false,
  });
  const toggleRecording = () => {
    if (recorder.busy) recorder.stop();
    else recorder.start();
  };
  ui.recBtn?.addEventListener('click', () => { audio.resume(); audio.ui(); toggleRecording(); });
  ui.micBtn?.addEventListener('click', () => { audio.resume(); audio.ui(); recorder.setMicEnabled(!recorder.micEnabled); });

  // Small debug handle used by the automated browser checks.
  window.__NULLPOINT__ = { game, net, ui, audio, world, camera, recorder };

  const params = new URLSearchParams(location.search);
  const roomParam = (params.get('room') || '').trim().toUpperCase();
  ui.configureMenu(roomParam || null);
  const savedName = localStorage.getItem('nullpoint.callsign');
  if (savedName) ui.setCallsign(savedName);

  let connecting = false;
  let lostConnection = false;

  function showInitialGate() {
    ui.showGate({
      eyebrow: 'CONNECTED // READY',
      title: 'ENTER THE ARENA',
      sub: 'Mouse is captured for aiming. Press ESC at any time to release it. Share the invite link to bring in a challenger.',
    });
    ui.engageBtn.disabled = false;
    ui.leaveBtn.hidden = false;
    ui.engageBtn.textContent = 'CLICK TO ENGAGE';
  }

  function showLostConnection(message) {
    if (lostConnection) return;
    lostConnection = true;
    ui.showGate({
      eyebrow: 'SIGNAL LOST',
      title: 'CONNECTION LOST',
      sub: `${message} Leave the room to reconnect.`,
    });
    ui.engageBtn.disabled = true;
    ui.engageBtn.textContent = 'OFFLINE';
    ui.leaveBtn.hidden = false;
  }

  async function connect(mode, room = '') {
    if (connecting) return;
    connecting = true;
    lostConnection = false;
    ui.showMenuError('');
    ui.setBusy(true);
    audio.resume();
    audio.ui();
    try {
      const welcome = await net.connect({ mode, room, name: ui.getCallsign(), primary: ui.getPrimary() });
      localStorage.setItem('nullpoint.callsign', welcome.name || ui.getCallsign());
      ui.setRoom(welcome.room);
      ui.setBusy(false);
      connecting = false;
      ui.showGame();
      game.activate(welcome.id);
      showInitialGate();
    } catch (err) {
      connecting = false;
      ui.setBusy(false);
      ui.showMenuError(err.message || 'Could not connect to the arena.');
      audio.error();
    }
  }

  ui.deployBtn.addEventListener('click', () => {
    if (roomParam) connect('join', roomParam);
    else connect('quick');
  });
  ui.createBtn.addEventListener('click', () => {
    if (roomParam) connect('quick');
    else connect('create');
  });
  ui.nameInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      ui.deployBtn.click();
    }
  });

  ui.engageBtn.addEventListener('click', () => {
    if (!game.active || lostConnection) return;
    audio.resume();
    audio.ui();
    try {
      const result = canvas.requestPointerLock();
      if (result && typeof result.catch === 'function') result.catch(() => {});
    } catch { /* the browser will surface pointer lock errors */ }
  });

  ui.leaveBtn.addEventListener('click', () => {
    const finish = () => {
      net.close();
      game.deactivate();
      location.href = location.pathname;
    };
    if (recorder.recording) {
      // Give the recorder a moment to finalise and save the clip before leaving.
      recorder.stop();
      setTimeout(finish, 350);
    } else {
      finish();
    }
  });

  ui.copyBtn.addEventListener('click', async () => {
    audio.ui();
    try {
      await navigator.clipboard.writeText(ui.inviteLink);
      ui.copyBtn.textContent = 'COPIED';
    } catch {
      // Fallback for browsers without clipboard permission.
      const tmp = document.createElement('textarea');
      tmp.value = ui.inviteLink;
      document.body.append(tmp);
      tmp.select();
      try { document.execCommand('copy'); ui.copyBtn.textContent = 'COPIED'; } catch { /* ignore */ }
      tmp.remove();
    }
    setTimeout(() => { ui.copyBtn.textContent = 'COPY'; }, 1600);
  });

  document.addEventListener('pointerlockchange', () => {
    if (!game.active) return;
    const locked = document.pointerLockElement === canvas;
    game.setPointerLocked(locked);
    if (locked) {
      ui.hideGate();
    } else if (!lostConnection) {
      ui.showGate({
        eyebrow: 'PAUSED',
        title: 'FEED PAUSED',
        sub: 'Click below to recapture the mouse. The relay keeps running while you are away.',
      });
      ui.engageBtn.textContent = 'RESUME FEED';
    }
  });

  document.addEventListener('pointerlockerror', () => {
    if (!game.active) return;
    ui.showGate({
      eyebrow: 'INPUT BLOCKED',
      title: 'MOUSE CAPTURE FAILED',
      sub: 'Your browser blocked pointer lock. Click the arena view once, then press ESC and try again.',
    });
    ui.engageBtn.textContent = 'TRY AGAIN';
  });

  window.addEventListener('keydown', (e) => {
    if (e.repeat) return;
    if (e.code === 'KeyM') {
      audio.resume();
      const muted = audio.toggleMuted();
      ui.setMuted(muted);
    } else if (e.code === 'KeyV' && game.active) {
      // Works while the mouse is captured: no need to leave pointer lock.
      e.preventDefault();
      audio.resume();
      audio.ui();
      toggleRecording();
    }
  });

  // Keep the on-screen clock ticking while recording.
  setInterval(() => {
    if (recorder.recording) ui.updateRecordingClock(recorder.elapsed());
  }, 250);

  // Best effort: end and save the clip if the page is closed mid-recording.
  window.addEventListener('pagehide', () => {
    if (recorder.recording) recorder.stop();
  });

  window.addEventListener('resize', () => {
    renderer.setSize(window.innerWidth, window.innerHeight);
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    viewmodel.setSize(window.innerWidth, window.innerHeight);
  });

  let last = performance.now() / 1000;
  let elapsed = 0;

  function menuCamera() {
    const a = 0.72 + elapsed * 0.045;
    const radius = 25.5;
    camera.position.set(Math.cos(a) * radius, 8.4 + Math.sin(elapsed * 0.18) * 1.1, Math.sin(a) * radius);
    camera.lookAt(0, 2.4, 0);
    if (Math.abs(camera.fov - 56) > 0.01) {
      camera.fov = 56;
      camera.updateProjectionMatrix();
    }
  }

  function frame(t) {
    requestAnimationFrame(frame);
    const now = t / 1000;
    const dt = Math.min(0.05, Math.max(0.0001, now - last));
    last = now;
    elapsed += dt;
    world.update(elapsed, dt);

    if (game.active) {
      game.update(dt, elapsed);
      game.render();
    } else {
      menuCamera();
      renderer.render(world.scene, camera);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game.active) {
      game.clearInput();
      game.pending = [];
    }
  });

  requestAnimationFrame(frame);
}

try {
  boot();
} catch (err) {
  console.error(err);
  const el = document.getElementById('boot-error');
  if (el) {
    el.hidden = false;
    el.textContent = `NULLPOINT FAILED TO START\n\n${err.message}`;
  }
}
