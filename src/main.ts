import '@fontsource-variable/inter';
import './style.css';
import './lesson.css';
import { algorithms, icon } from './content';
import { CartPoleSimulation, STEP_SECONDS, type AlgorithmId } from './simulation';
import { drawCartPole } from './renderer';
import { createLesson, type LessonScene } from './lesson';
import type { loadCartpole } from './newton';

type NewtonRuntime = Awaited<ReturnType<typeof loadCartpole>>;
type Mode = 'learning' | 'newton';
type ChartMode = 'angle' | 'return';

const repo = 'https://github.com/rubendsa/lab-learning';
const upstream = 'https://isaac-sim.github.io/IsaacLab-Web-Demos/?demo=cartpole';
const algorithmIds = Object.keys(algorithms) as AlgorithmId[];

const app = document.querySelector<HTMLDivElement>('#app')!;
app.innerHTML = `
  <header class="topbar">
    <a class="brand" href="./">
      <img src="${import.meta.env.BASE_URL}favicon.svg" width="36" height="36" alt="" />
      <span>lab<span class="brand-hyphen">-</span>learning</span>
    </a>
    <span class="header-divider"></span>
    <span class="header-context">Robot Learning Workbench</span>
    <div class="header-actions">
      <button class="quiet-button about-button" id="open-about">${icon('info', 17)}<span>About</span></button>
      <a class="quiet-button github-button" href="${repo}" target="_blank" rel="noopener noreferrer">${icon('github', 17)}<span>GitHub</span>${icon('arrowUpRight', 13)}</a>
    </div>
  </header>

  <div class="shell">
    <aside class="sidebar" aria-label="Workbench navigation">
      <nav class="algo-nav" aria-label="Algorithms">
        <h2 class="overline">Algorithms</h2>
        ${algorithmIds.map(id => `
          <button class="algo-button" type="button" data-algorithm="${id}" aria-pressed="false">
            <span class="algo-icon">${icon(id, 18)}</span>
            <span class="algo-label"><strong>${id === 'bc' ? 'Behavior Cloning' : algorithms[id].short}</strong><small>${algorithms[id].family}</small></span>
            ${icon('chevron', 15)}
          </button>`).join('')}
      </nav>
      <div class="sidebar-footer">
        <div class="sidebar-runtime"><i></i><span>Runs in your browser</span></div>
        <a href="${upstream}" target="_blank" rel="noopener noreferrer">Isaac Lab Web Demos ${icon('arrowUpRight', 13)}</a>
      </div>
    </aside>

    <main class="main">
      <div class="breadcrumbs"><span>Workbench</span>${icon('chevron', 13)}<span id="breadcrumb-algorithm"></span></div>
      <section class="intro" aria-labelledby="algorithm-name">
        <div>
          <div class="family" id="family"></div>
          <h1 id="algorithm-name"></h1>
          <p id="algorithm-description"></p>
        </div>
        <a class="button paper-button" id="paper" target="_blank" rel="noopener noreferrer">${icon('book', 17)}<span>Read paper</span>${icon('arrowUpRight', 13)}</a>
      </section>

      <div class="workspace">
        <section class="panel simulation-panel" aria-labelledby="simulation-title">
          <header class="panel-header">
            <div class="panel-heading"><span class="section-icon">${icon('cube', 20)}</span><div><h2 id="simulation-title">Cart-pole</h2><p id="scene-description">Learning in Isaac Lab</p></div></div>
            <div class="segmented mode-switch" aria-label="Physics runtime">
              <button type="button" data-mode="learning" aria-pressed="true" title="Train a small policy on the Isaac Lab cart-pole">Learn</button>
              <button type="button" data-mode="newton" aria-pressed="false" title="Run the exported Isaac Lab policy">Pretrained</button>
            </div>
          </header>
          <div class="viewport" id="viewport">
            <canvas id="scene" role="img" aria-label="Cart-pole viewed on a three-dimensional grid. The cart slides on a track and the pole pivots from the cart."></canvas>
            <div class="viewport-shade"></div>
            <div class="viewport-top">
              <span class="status-chip"><i id="status-dot"></i><span id="status-label" role="status"></span></span>
              <span class="viewport-tag" id="runtime-label"></span>
            </div>
            <div class="viewport-bottom">
              <span class="viewport-tag" id="sim-time">t = 0.00 s</span>
              <span class="viewport-tag" id="angle-tag">θ = 0.0°</span>
            </div>
            <div class="runtime-message" id="runtime-message" hidden>
              <p id="runtime-detail" role="status"></p>
              <div class="runtime-actions" id="runtime-actions" hidden>
                <button class="button" id="retry-runtime" type="button">Retry Newton</button>
                <button class="button" id="fallback-runtime" type="button">Use browser physics</button>
              </div>
            </div>
          </div>
          <div class="scene-readout"><strong id="scene-readout-label"></strong><span id="scene-position"></span><span id="scene-force"></span></div>
          <div class="controls" aria-label="Simulation controls">
            <div class="control-group">
              <button class="button primary-button" id="play" type="button" title="Play or pause (Space)"></button>
              <button class="button square-button" id="step" type="button" title="Step one control tick" aria-label="Step one control tick">${icon('step', 18)}</button>
              <button class="button square-button" id="reset" type="button" title="Reset simulation (R)" aria-label="Reset simulation">${icon('reset', 19)}</button>
            </div>
            <div class="control-group control-right">
              <label class="speed-label">Speed
                <select id="speed" aria-label="Playback speed">
                  <option value="1">1×</option><option value="2">2×</option><option value="4">4×</option><option value="8">8×</option>
                </select>
              </label>
              <button class="button push-button" id="push" type="button" title="Apply a short force to the cart">${icon('bolt', 16)}<span>Push cart</span></button>
            </div>
          </div>
        </section>
        <section class="panel lesson" id="lesson" aria-labelledby="lesson-title"></section>

        <section class="panel telemetry" aria-labelledby="telemetry-title">
          <header class="panel-header">
            <div class="panel-heading"><span class="section-icon">${icon('chart', 20)}</span><div><h2 id="telemetry-title">Telemetry</h2><p id="telemetry-subtitle">Learning signals</p></div></div>
          </header>
          <div class="metric-grid">
            <div class="metric"><span id="metric-a-label"></span><strong id="metric-a"></strong><small id="metric-a-unit"></small></div>
            <div class="metric"><span id="metric-b-label"></span><strong id="metric-b"></strong><small id="metric-b-unit"></small></div>
          </div>
          <div class="chart-section">
            <div class="chart-top">
              <h3 id="chart-title">Pole angle</h3>
              <div class="segmented chart-switch" id="chart-switch" aria-label="Telemetry chart">
                <button type="button" data-chart="angle" aria-pressed="true">Angle</button>
                <button type="button" data-chart="return" aria-pressed="false">Return</button>
              </div>
            </div>
            <div class="plot-wrapper">
              <canvas id="plot" role="img" aria-labelledby="chart-title"></canvas>
              <p class="chart-empty" id="chart-empty" hidden>Complete an episode to plot its return.</p>
            </div>
          </div>
          <div class="telemetry-details">
            <div><span id="detail-a-label"></span><strong id="detail-a"></strong></div>
            <div><span id="detail-b-label"></span><strong id="detail-b"></strong></div>
            <div><span id="detail-c-label"></span><strong id="detail-c"></strong></div>
          </div>
        </section>
      </div>

      <footer class="workbench-footer">
        <span>lab-learning</span>
        <span>Cart-pole learning sandbox · Isaac Lab Newton WASM</span>
      </footer>
    </main>
  </div>

  <dialog id="about" aria-labelledby="about-title">
    <div class="dialog-top"><h2 id="about-title">About lab-learning</h2><form method="dialog"><button class="button square-button" aria-label="Close about">${icon('close', 19)}</button></form></div>
    <p>Learn mode trains small policies on Isaac Lab’s cart-pole physics in Newton WASM. The walkthroughs use short batches, simplified rewards, and small policies so you can inspect the actual training data.</p>
    <p>Pretrained runs the controller exported by Isaac Lab Web Demos. You can pause, step, and perturb the cart in both modes.</p>
    <p><kbd>Space</kbd> Play or pause &nbsp; <kbd>R</kbd> Reset</p>
    <a class="button" href="${upstream}" target="_blank" rel="noopener noreferrer">Open the upstream demo ${icon('arrowUpRight', 15)}</a>
  </dialog>
`;

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  return document.getElementById(id) as T;
}

function algorithmFromHash(): AlgorithmId {
  const choice = location.hash.slice(1);
  return algorithmIds.includes(choice as AlgorithmId) ? choice as AlgorithmId : 'ppo';
}

let algorithm = algorithmFromHash();
let mode: Mode = 'learning';
let chartMode: ChartMode = 'angle';
let playing = false;
let playbackSpeed = 1;
let newton: NewtonRuntime | undefined;
let newtonLoading: Promise<NewtonRuntime> | undefined;
let runtimeError = '';
let trainingNative: NewtonRuntime | undefined;
let trainingPending = false;
let trainingError = '';
let trainingFallback = false;
let guideCollection: 'ppo' | 'dagger' | undefined;
let guideStartIteration = 0;
let inspection: LessonScene | undefined;
let newtonTicks = 0;
let newtonForce = 0;
let pushTicks = 0;
let newtonPush = 0;
let pushDirection = 1;
let angleSamples: number[] = [];
let frameAccumulator = 0;
let lastFrame = 0;
let lastTelemetry = 0;
let dirty = true;

const scene = el<HTMLCanvasElement>('scene');
const plot = el<HTMLCanvasElement>('plot');
const simulator = new CartPoleSimulation(algorithm);
simulator.setGuided(true);
const playButton = el<HTMLButtonElement>('play');
const stepButton = el<HTMLButtonElement>('step');
const resetButton = el<HTMLButtonElement>('reset');
const pushButton = el<HTMLButtonElement>('push');
const speedInput = el<HTMLSelectElement>('speed');
const runtimeMessage = el('runtime-message');
const about = el<HTMLDialogElement>('about');
const lesson = createLesson(el('lesson'), { forward: advanceLesson, inspect: inspectScene, step: stepSimulation });
const lessonPreview = el<HTMLCanvasElement>('lesson-preview');

function text(id: string, value: string) {
  const node = el(id);
  if (node.textContent !== value) node.textContent = value;
}

function setButtons(selector: string, attribute: 'algorithm' | 'mode' | 'chart', active: string) {
  for (const button of document.querySelectorAll<HTMLButtonElement>(selector)) {
    button.setAttribute('aria-pressed', String(button.dataset[attribute] === active));
  }
}

function currentView() {
  if (mode === 'newton' && newton) {
    const state = newton.observe();
    return { position: state.x, angle: -state.angle, force: newtonForce, velocity: state.velocity };
  }
  if (mode === 'newton') return { position: 0, angle: 0, force: 0, velocity: 0 };
  const state = simulator.snapshot;
  return { position: state.position, angle: state.angle, force: state.action * simulator.forceScale, velocity: state.velocity };
}

function runtimeReady() {
  return mode === 'learning' ? Boolean(trainingNative || trainingFallback) : Boolean(newton);
}

function updateLesson() {
  lesson.render({
    algorithm,
    snapshot: simulator.snapshot,
    trace: simulator.trace,
    forceScale: simulator.forceScale,
    available: runtimeReady(),
    collecting: guideCollection !== undefined && playing,
    playing,
  });
}

function updateSelection() {
  const data = algorithms[algorithm];
  text('breadcrumb-algorithm', data.short);
  text('family', data.family);
  text('algorithm-name', data.name);
  text('algorithm-description', data.description);
  el<HTMLAnchorElement>('paper').href = data.paper;
  setButtons('[data-algorithm]', 'algorithm', algorithm);
  setButtons('[data-mode]', 'mode', mode);
  setButtons('[data-chart]', 'chart', chartMode);
  el('chart-switch').hidden = mode === 'newton';
  el('lesson').hidden = mode === 'newton';
  el('viewport').closest('.workspace')?.classList.toggle('pretrained-workspace', mode === 'newton');
  text('scene-description', mode === 'newton' ? 'Exported Isaac Lab policy'
    : trainingFallback ? 'Learning with browser physics' : 'Learning in Isaac Lab');
  if (mode === 'learning') updateLesson();
  dirty = true;
}

function updateControls() {
  const waiting = !runtimeReady();
  const error = mode === 'learning' ? trainingError : runtimeError;
  const trace = simulator.trace;
  const gated = mode === 'learning' && (trace.ppoPhase !== 'collect' || trace.bcFitReady);
  playButton.disabled = resetButton.disabled = pushButton.disabled = speedInput.disabled = waiting;
  stepButton.disabled = waiting || gated;
  stepButton.title = gated ? 'Continue the walkthrough to finish this batch' : 'Step one control tick';
  const label = playing ? 'Pause' : 'Free run';
  if (playButton.dataset.label !== label) {
    playButton.dataset.label = label;
    playButton.innerHTML = `${icon(playing ? 'pause' : 'play', 17)}<span>${label}</span>`;
  }
  el('status-dot').classList.toggle('running', playing && !waiting);
  text('status-label', waiting ? (error ? 'Unavailable' : 'Loading') : inspection ? 'Inspecting sample' : (playing ? 'Running' : 'Paused'));
  text('runtime-label', trainingFallback && mode === 'learning' ? 'BROWSER PHYSICS' : 'ISAAC LAB · NEWTON WASM');
  runtimeMessage.hidden = !waiting;
  text('runtime-detail', error || 'Loading Isaac Lab cart-pole physics…');
  el('runtime-actions').hidden = !error;
  el('fallback-runtime').hidden = mode !== 'learning';
}

function resetActive() {
  if (mode === 'learning') {
    playing = false;
    guideCollection = undefined;
    lesson.reset();
    simulator.reset(algorithm);
  }
  else {
    newton?.reset();
    newtonTicks = 0;
    newtonForce = 0;
    pushTicks = 0;
  }
  pushDirection = 1;
  frameAccumulator = 0;
  angleSamples = [degrees(currentView().angle)];
  dirty = true;
  updateControls();
  refresh();
}

async function loadLearningPhysics() {
  if (trainingPending || trainingNative || trainingFallback) return;
  trainingPending = true;
  trainingError = '';
  updateControls();
  let native: NewtonRuntime | undefined;
  try {
    const module = await import('./newton');
    native = await module.loadCartpole();
    simulator.setPhysics(native.training);
    trainingNative = native;
    if (mode === 'learning') angleSamples = [degrees(currentView().angle)];
  } catch (error) {
    console.error('Unable to initialize training physics', error);
    native?.dispose();
    simulator.setPhysics();
    trainingError = 'Newton could not load. Retry or continue with browser physics.';
  } finally {
    trainingPending = false;
    updateControls();
    refresh();
    dirty = true;
  }
}

async function selectMode(next: Mode) {
  if (mode === next && !runtimeError) return;
  playing = false;
  guideCollection = undefined;
  lesson.clearInspection();
  mode = next;
  runtimeError = '';
  frameAccumulator = 0;
  angleSamples = [degrees(currentView().angle)];
  updateSelection();
  updateControls();
  refresh();
  if (mode === 'newton' && !newton) {
    try {
      newtonLoading ??= import('./newton').then(module => module.loadCartpole());
      newton = await newtonLoading;
      if (mode === 'newton') resetActive();
    } catch (error) {
      console.error('Unable to initialize Newton WASM', error);
      newtonLoading = undefined;
      if (mode === 'newton') runtimeError = 'Newton could not load. Select its tab to retry.';
    }
    updateControls();
    refresh();
    dirty = true;
  }
}

function degrees(angle: number) {
  return angle * 180 / Math.PI;
}

function inspectScene(sample?: LessonScene) {
  inspection = sample;
  if (sample) {
    playing = false;
    guideCollection = undefined;
    frameAccumulator = 0;
  }
  dirty = true;
  updateControls();
  updateTelemetry();
}

function advanceLesson(stage: 0 | 1 | 2) {
  if (!runtimeReady()) return;
  const { trace, snapshot } = simulator;
  const wasPlaying = playing;
  playing = false;
  guideCollection = undefined;
  if (algorithm === 'ppo') {
    if (trace.ppoPhase === 'estimate') {
      simulator.estimatePpoAdvantages();
      lesson.chooseStage(1, false);
    } else if (trace.ppoPhase === 'update') {
      simulator.applyPpoUpdate();
      lesson.chooseStage(2, false);
    } else {
      lesson.clearInspection();
      lesson.chooseStage(0);
      guideCollection = 'ppo';
      playing = true;
    }
  } else if (algorithm === 'dagger') {
    if (stage === 1 && snapshot.iteration > 1) lesson.chooseStage(2);
    else {
      lesson.clearInspection();
      lesson.chooseStage(0);
      guideStartIteration = snapshot.iteration;
      guideCollection = 'dagger';
      playing = true;
    }
  } else if (trace.bcFitReady) {
    simulator.fitBehaviorCloning();
    lesson.chooseStage(1);
  } else if (stage === 0) {
    lesson.chooseStage(1);
  } else {
    lesson.clearInspection();
    lesson.chooseStage(2);
    playing = !wasPlaying;
  }
  frameAccumulator = 0;
  updateControls();
  refresh();
}

function showTrainingError(error: unknown) {
  console.error('Unable to step training physics', error);
  playing = false;
  guideCollection = undefined;
  trainingNative?.dispose();
  trainingNative = undefined;
  simulator.setPhysics();
  trainingFallback = false;
  trainingError = 'Newton stopped. Retry or continue with browser physics.';
  updateControls();
  refresh();
}

function advance() {
  if (mode === 'newton') {
    if (!newton) return;
    try {
      newtonForce = newton.policyForce() + (pushTicks > 0 ? newtonPush : 0);
      let state = newton.observe();
      for (let i = 0; i < newton.policyDecimation; i++) state = newton.step(newtonForce);
      pushTicks = Math.max(0, pushTicks - 1);
      newtonTicks += 1;
      if (Math.abs(state.x) > newton.maxCartPosition) {
        newton.reset();
        newtonForce = 0;
        pushTicks = 0;
      }
    } catch (error) {
      console.error('Newton WASM could not advance', error);
      newton.dispose();
      newton = undefined;
      newtonLoading = undefined;
      runtimeError = 'Newton stopped. Select its tab to reload.';
      updateControls();
    }
  } else {
    try {
      if (playing && simulator.trace.bcFitReady) {
        simulator.fitBehaviorCloning();
        updateControls();
      }
      if (playing && !guideCollection && algorithm === 'ppo') {
        if (simulator.trace.ppoPhase === 'estimate') simulator.estimatePpoAdvantages();
        if (simulator.trace.ppoPhase === 'update') {
          simulator.applyPpoUpdate();
          updateControls();
        }
      }
      simulator.step();
      const rolloutReady = algorithm === 'ppo' && simulator.trace.ppoPhase !== 'collect';
      const roundReady = guideCollection === 'dagger' && simulator.snapshot.iteration > guideStartIteration;
      if ((guideCollection === 'ppo' && rolloutReady) || roundReady) {
        guideCollection = undefined;
        playing = false;
        if (roundReady) lesson.chooseStage(1, false);
        refresh();
      }
      if (rolloutReady || roundReady) updateControls();
    } catch (error) {
      showTrainingError(error);
    }
  }
  const totalTicks = mode === 'newton' ? newtonTicks : simulator.snapshot.totalSteps;
  if (totalTicks % 4 === 0) {
    angleSamples.push(degrees(currentView().angle));
    if (angleSamples.length > 90) angleSamples.shift();
  }
  dirty = true;
}

function updateTelemetry() {
  const state = simulator.snapshot;
  const view = currentView();
  const isLearning = mode === 'learning';
  const clock = isLearning ? state.elapsed : newtonTicks * (newton ? newton.timestep * newton.policyDecimation : STEP_SECONDS);
  const angle = degrees(view.angle);
  const lastReturn = simulator.history.at(-1)?.reward;

  const shown = inspection ?? view;
  text('sim-time', inspection ? `Sample ${inspection.tick}` : `t = ${clock.toFixed(2)} s`);
  text('angle-tag', `θ = ${degrees(shown.angle).toFixed(1)}°`);
  text('scene-readout-label', inspection?.resulting ? 'Recorded next state' : inspection ? 'Recorded observation' : 'Live observation');
  text('scene-position', `Cart ${shown.position.toFixed(2)} m`);
  text('scene-force', `Action ${shown.force.toFixed(1)} N`);
  text('telemetry-subtitle', isLearning ? 'Learning signals' : 'Live physics state');
  text('metric-a-label', isLearning ? 'Episode return' : 'Pole angle');
  text('metric-a', isLearning ? state.episodeReturn.toFixed(1) : angle.toFixed(1));
  text('metric-a-unit', isLearning ? `Episode ${String(state.episode).padStart(2, '0')}` : 'Degrees from upright');
  text('metric-b-label', isLearning ? 'Policy updates' : 'Control ticks');
  text('metric-b', String(isLearning ? state.iteration : newtonTicks));
  text('metric-b-unit', isLearning ? 'Training iterations' : '60 Hz');
  text('detail-a-label', isLearning ? (algorithm === 'ppo' ? 'Transitions' : 'Demonstration samples') : 'Cart position');
  text('detail-a', isLearning ? state.samples.toLocaleString() : `${view.position.toFixed(3)} m`);
  text('detail-b-label', isLearning ? 'Last episode return' : 'Applied effort');
  text('detail-b', isLearning ? (lastReturn?.toFixed(1) ?? '—') : `${view.force.toFixed(1)} N`);
  const [detailLabel, detailValue] = !isLearning ? ['Cart velocity', `${view.velocity.toFixed(2)} m/s`]
    : algorithm === 'ppo' ? ['Clip fraction', state.iteration ? `${(state.clipFraction * 100).toFixed(1)}%` : '—']
    : algorithm === 'dagger' ? ['Expert action probability', `${(state.expertMix * 100).toFixed(1)}%`]
    : ['Imitation MSE', state.loss.toFixed(4)];
  text('detail-c-label', detailLabel);
  text('detail-c', detailValue);
  const isReturn = isLearning && chartMode === 'return';
  text('chart-title', isReturn ? 'Episode return history' : 'Pole angle');
  const values = isReturn ? simulator.history.slice(-50).map(point => point.reward) : angleSamples;
  el('chart-empty').hidden = !isReturn || values.length > 0;
  drawPlot(values, isReturn);
}

function refresh() {
  updateTelemetry();
  if (mode === 'learning') updateLesson();
}

function drawPlot(values: readonly number[], isReturn: boolean) {
  const { clientWidth: width, clientHeight: height } = plot;
  if (!width || !height) return;
  const dpr = Math.min(devicePixelRatio || 1, 2);
  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (plot.width !== pixelWidth || plot.height !== pixelHeight) {
    plot.width = pixelWidth;
    plot.height = pixelHeight;
  }
  const ctx = plot.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);
  const right = 8;
  const left = 40;
  const top = 10;
  const bottom = height - 22;
  const span = isReturn ? Math.max(10, Math.ceil(Math.max(...values, 0) / 10) * 10)
    : Math.max(12, Math.ceil(Math.max(...values.map(Math.abs), 0) / 6) * 6);
  const low = isReturn ? 0 : -span;
  const y = (value: number) => bottom - (value - low) / (span - low) * (bottom - top);
  const x = (index: number) => left + index / Math.max(1, values.length - 1) * (width - right - left);

  ctx.font = '10px ui-monospace, monospace';
  ctx.fillStyle = '#6b756b';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let row = 0; row < 5; row++) {
    const value = span - (span - low) * row / 4;
    const lineY = y(value);
    ctx.strokeStyle = row === 2 && !isReturn ? '#d8e0d1' : '#edf0eb';
    ctx.beginPath();
    ctx.moveTo(left, lineY);
    ctx.lineTo(width - right, lineY);
    ctx.stroke();
    if (row % 2 === 0) ctx.fillText(`${Math.round(value)}${isReturn ? '' : '°'}`, 0, lineY);
  }
  ctx.textAlign = 'right';
  ctx.fillText(isReturn ? 'Recent episodes' : 'Recent samples', width - right, height - 5);

  if (!values.length) return;
  if (values.length > 1) {
    ctx.beginPath();
    values.forEach((value, index) => {
      if (index === 0) ctx.moveTo(x(index), y(value));
      else ctx.lineTo(x(index), y(value));
    });
    ctx.lineTo(x(values.length - 1), bottom);
    ctx.lineTo(left, bottom);
    ctx.closePath();
    const fill = ctx.createLinearGradient(0, top, 0, bottom);
    fill.addColorStop(0, '#bcee6b65');
    fill.addColorStop(1, '#bcee6b0a');
    ctx.fillStyle = fill;
    ctx.fill();

    ctx.beginPath();
    values.forEach((value, index) => {
      if (index === 0) ctx.moveTo(x(index), y(value));
      else ctx.lineTo(x(index), y(value));
    });
    ctx.strokeStyle = '#5a9139';
    ctx.lineWidth = 1.8;
    ctx.lineJoin = 'round';
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.arc(x(values.length - 1), y(values.at(-1)!), 3, 0, Math.PI * 2);
  ctx.fillStyle = '#5a9139';
  ctx.fill();
}

function togglePlay() {
  if (playButton.disabled) return;
  lesson.clearInspection();
  guideCollection = undefined;
  playing = !playing;
  frameAccumulator = 0;
  updateControls();
  refresh();
}

for (const button of document.querySelectorAll<HTMLButtonElement>('[data-algorithm]')) {
  button.addEventListener('click', () => {
    const choice = button.dataset.algorithm as AlgorithmId;
    if (choice !== algorithm) location.hash = choice;
    else if (mode !== 'learning') void selectMode('learning');
  });
}
window.addEventListener('hashchange', () => {
  algorithm = algorithmFromHash();
  mode = 'learning';
  chartMode = 'angle';
  resetActive();
  updateSelection();
  updateControls();
});
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-mode]')) {
  button.addEventListener('click', () => void selectMode(button.dataset.mode as Mode));
}
for (const button of document.querySelectorAll<HTMLButtonElement>('[data-chart]')) {
  button.addEventListener('click', () => {
    chartMode = button.dataset.chart as ChartMode;
    setButtons('[data-chart]', 'chart', chartMode);
    updateTelemetry();
  });
}
playButton.addEventListener('click', togglePlay);
function stepSimulation() {
  if (stepButton.disabled) return;
  lesson.clearInspection();
  guideCollection = undefined;
  playing = false;
  frameAccumulator = 0;
  advance();
  updateControls();
  refresh();
}
stepButton.addEventListener('click', stepSimulation);
resetButton.addEventListener('click', resetActive);
pushButton.addEventListener('click', () => {
  lesson.clearInspection();
  if (mode === 'newton') {
    pushTicks = 9;
    newtonPush = pushDirection * Math.min(120, newton?.perturbationLimit ?? 120);
  } else {
    simulator.impulse(pushDirection);
  }
  pushDirection *= -1;
  dirty = true;
  refresh();
});
el('retry-runtime').addEventListener('click', () => {
  if (mode === 'learning') void loadLearningPhysics();
  else void selectMode('newton');
});
el('fallback-runtime').addEventListener('click', () => {
  trainingFallback = true;
  trainingError = '';
  simulator.setPhysics();
  resetActive();
  updateSelection();
});
speedInput.addEventListener('change', () => { playbackSpeed = Number(speedInput.value); });
el('open-about').addEventListener('click', () => about.showModal());
window.addEventListener('keydown', event => {
  if (about.open || event.target !== document.body || event.repeat || event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.code === 'Space') {
    event.preventDefault();
    togglePlay();
  }
  if (event.key.toLowerCase() === 'r' && !resetButton.disabled) resetActive();
});

function animate(now: number) {
  const seconds = lastFrame ? Math.min(0.05, (now - lastFrame) / 1000) : 0;
  lastFrame = now;
  if (playing && runtimeReady()) {
    frameAccumulator += seconds * playbackSpeed;
    while (playing && frameAccumulator >= STEP_SECONDS) {
      frameAccumulator -= STEP_SECONDS;
      advance();
    }
  }
  if (dirty) {
    drawCartPole(scene, inspection ?? currentView());
    if (inspection && lessonPreview.clientWidth > 0) drawCartPole(lessonPreview, inspection);
    dirty = false;
  }
  if (now - lastTelemetry > 90) {
    if (playing) refresh();
    lastTelemetry = now;
  }
  requestAnimationFrame(animate);
}

const resize = new ResizeObserver(() => {
  dirty = true;
  updateTelemetry();
});
resize.observe(el('viewport'));
resize.observe(plot);
resize.observe(lessonPreview);
resetActive();
updateSelection();
updateControls();
refresh();
void loadLearningPhysics();
requestAnimationFrame(animate);
