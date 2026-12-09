import { icon } from './content';
import { lessons } from './lesson-content';
import type { AlgorithmId, CartPoleSimulation, SimulationSnapshot } from './simulation';

type Trace = CartPoleSimulation['trace'];
type PpoSample = Trace['rollout'][number];
type PpoResult = NonNullable<Trace['lastPpoBatch']>['samples'][number];
type Demonstration = Trace['demonstrations'][number];
type FitExample = NonNullable<Trace['lastImitationFit']>['examples'][number];
type StageIndex = 0 | 1 | 2;
type Sample = PpoSample | PpoResult | Demonstration | FitExample;
type Metric = [string, string];

export interface LessonScene {
  position: number;
  angle: number;
  force: number;
  tick: number;
  resulting?: boolean;
}

interface LessonState {
  algorithm: AlgorithmId;
  trace: Trace;
  snapshot: SimulationSnapshot;
  forceScale: number;
  available: boolean;
  collecting: boolean;
  playing: boolean;
}

const deg = (rad: number) => `${(rad * 180 / Math.PI).toFixed(1)}°`;
const signed = (value: number, digits = 2) => `${value >= 0 ? '+' : '−'}${Math.abs(value).toFixed(digits)}`;
const percent = (value: number) => `${(value * 100).toFixed(0)}%`;
const readyWord = (available: boolean, label: string) => available ? label : 'Waiting for physics';
const identifier = (sample: Sample) => 'id' in sample ? sample.id : sample.totalStep;
const learningValue = (value: number) => value.toFixed(3);
const exampleCap = 60;

function metrics(items: Metric[]) {
  return `<div class="lesson-metrics">${items.map(([label, value]) =>
    `<div class="lesson-metric"><span>${label}</span><strong>${value}</strong></div>`).join('')}</div>`;
}

function legend(items: Metric[]) {
  return `<div class="buffer-legend">${items.map(([state, label]) =>
    `<span><i data-state="${state}"></i>${label}</span>`).join('')}</div>`;
}

function transitionFlow(sample: PpoSample, resultSelected: boolean) {
  const blocks = [
    ['Observation', deg(sample.angle), `x ${signed(sample.position)} m`],
    ['Action', signed(sample.action), 'Normalized force'],
    ['Reward', sample.reward.toFixed(3), sample.terminal ? 'Failure' : 'This step'],
    ['Next state', deg(sample.nextAngle), `x ${signed(sample.nextPosition)} m`],
  ];
  return `<div class="lesson-flow">${blocks.map(([label, value, detail], index) => {
    const contents = `<span>${label}</span><strong>${value}</strong><small>${detail}</small>`;
    if (index === 0 || index === 3) {
      const after = index === 3;
      return `<button type="button" class="lesson-state" data-resulting="${after}" aria-pressed="${after === resultSelected}" title="Show ${label.toLowerCase()} in simulator">${contents}</button>`;
    }
    return `<div>${contents}</div>`;
  }).join('')}</div>
    <p class="inspector-note">Observation also includes cart velocity ${signed(sample.velocity)} m/s and pole velocity ${signed(sample.angularVelocity)} rad/s.</p>`;
}

function ratioRail(sample: PpoResult, epsilon: number) {
  const low = 1 - epsilon;
  const high = 1 + epsilon;
  const start = Math.min(low - 0.13, sample.ratio - 0.06);
  const end = Math.max(high + 0.13, sample.ratio + 0.06);
  const position = (value: number) => percent((value - start) / (end - start));
  return `<div class="lesson-ratio" aria-label="Probability ratio ${sample.ratio.toFixed(3)}, clip band ${low} to ${high}">
    <div class="ratio-track"><div class="ratio-band" style="left:${position(low)};right:calc(100% - ${position(high)})"></div>
      <i class="ratio-one" style="left:${position(1)}"></i>
      <i class="ratio-marker" data-outside="${sample.outsideClipRange}" style="left:${position(sample.ratio)}"></i></div>
    <div class="ratio-labels"><span style="left:${position(low)}">${low.toFixed(2)}</span><span style="left:${position(1)}">1.00</span><span style="left:${position(high)}">${high.toFixed(2)}</span></div>
  </div>`;
}

function actionBars(items: [string, number, string][]) {
  return items.map(([label, value, color]) => {
    const magnitude = Math.min(1, Math.abs(value)) * 50;
    const left = value < 0 ? 50 - magnitude : 50;
    return `<div class="lesson-action"><div class="action-label"><span>${label}</span><strong>${signed(value, 3)}</strong></div>
      <div class="action-track"><i class="action-half" data-state="${color}" style="left:${left}%;width:${magnitude}%"></i></div></div>`;
  }).join('');
}

function ppoInspector(stage: StageIndex, sample: PpoSample | PpoResult, trace: Trace, resultSelected: boolean) {
  const header = `<h4>Transition ${sample.totalStep} <small>Episode ${sample.episode} · step ${sample.step}</small></h4>`;
  if (stage === 0 || !('advantage' in sample)) return header + transitionFlow(sample, resultSelected);
  if (stage === 1) {
    return header + metrics([
      ['Reward', sample.reward.toFixed(3)],
      ['Critic estimate', learningValue(sample.value)],
      ['One-step error', signed(sample.delta, 3)],
      ['GAE advantage', signed(sample.advantage, 3)],
      ['Normalized advantage', signed(sample.normalizedAdvantage, 3)],
    ]) + `<p class="inspector-note">Critic target = estimate + GAE advantage = <strong>${learningValue(sample.target)}</strong>. The estimator scales the reward to ${percent((trace.pendingPpoBatch ?? trace.lastPpoBatch)?.stats.rewardScale ?? 1)}.</p>`;
  }
  const batch = trace.pendingPpoBatch ?? trace.lastPpoBatch;
  return header + ratioRail(sample, batch?.stats.clipEpsilon ?? 0.2) + metrics([
    ['New / old likelihood', learningValue(sample.ratio)],
    ['Normalized advantage', signed(sample.normalizedAdvantage, 3)],
    ['Clipped ratio', learningValue(sample.clippedRatio)],
  ]) + `<p class="inspector-note">PPO uses the smaller of ${signed(sample.unclippedObjective, 3)} (original) and ${signed(sample.clippedObjective, 3)} (clipped) for this action. Selected contribution <strong>${signed(sample.objective, 3)}</strong>.</p>`;
}

function imitationInspector(sample: Demonstration | FitExample, stage: StageIndex) {
  const origin = sample.origin === 'expert-rollout' ? 'Expert demonstration' : 'DAgger rollout';
  const inspected = `<h4>Example ${sample.id} <small>${origin} · ${deg(sample.angle)} · ${signed(sample.position)} m</small></h4>`;
  if (stage === 0) {
    return inspected + metrics([
      ['Pole angle', deg(sample.angle)],
      ['Cart velocity', `${signed(sample.velocity)} m/s`],
      ['Driver', sample.expertUsed ? 'Expert' : 'Learner'],
    ]) + actionBars([['Action applied', sample.action, sample.expertUsed ? 'expert' : 'learner']]);
  }
  return inspected + (stage > 0 && 'predictionBefore' in sample
    ? actionBars([['Expert target', sample.expertAction, 'expert'], ['Learner before fit', sample.predictionBefore, 'negative'], ['Learner after fit', sample.predictionAfter, 'learner']])
    : actionBars([['Expert target', sample.expertAction, 'expert'], ['Learner prediction', sample.learnerAction, 'learner'],
      ['Action applied', sample.action, sample.expertUsed ? 'expert' : 'learner']]))
    + `<p class="inspector-note">Bars show normalized forces. Center is no force, left is negative, right is positive.</p>`;
}

interface LessonView {
  samples: readonly Sample[];
  capacity: number;
  title: string;
  count: string;
  stats: Metric[];
  key: Metric[];
  empty: string;
  illustration?: string;
  defaultSample?: Sample;
  color(sample: Sample): string;
  inspect(sample: Sample, resultSelected: boolean): string;
}

function ppoView(state: LessonState, stage: StageIndex): LessonView {
  const { trace } = state;
  const batch = trace.pendingPpoBatch ?? trace.lastPpoBatch;
  const collecting = stage === 0;
  const previous = collecting && !trace.rollout.length ? trace.lastPpoBatch : undefined;
  const samples = collecting ? previous?.samples ?? trace.rollout : batch?.samples ?? [];
  const phase = trace.pendingPpoBatch ? 'before update' : 'after update';
  const stats: Metric[] = collecting ? [
    ['Stored transitions', `${samples.length} / ${trace.ppoBatchSize}`], ['Policy version', String(previous ? previous.iteration - 1 : state.snapshot.iteration)],
  ] : stage === 1 ? [
    ['Transitions scored', String(samples.length)], ['Mean GAE advantage', batch ? signed(batch.stats.meanAdvantage, 3) : '—'],
  ] : [
    ['Ratios outside the band', batch ? percent(batch.stats.clipFraction) : '—'],
    ['Clipped objective branch', batch ? percent(batch.stats.activeClipFraction) : '—'],
  ];
  return {
    samples, capacity: trace.ppoBatchSize, stats,
    title: collecting ? 'Experience buffer' : stage === 1 ? 'Same buffer, with advantages' : 'Policy ratios by transition',
    count: collecting ? `Rollout ${previous?.iteration ?? state.snapshot.iteration + 1}` : batch ? `Batch ${batch.iteration} · ${phase}` : 'Awaiting estimates',
    key: collecting ? [['filled', 'Recorded'], ['empty', 'Open slot']]
      : stage === 1 ? [['positive', 'Encourage action'], ['negative', 'Discourage action']]
      : [['filled', 'Within the band'], ['clipped', 'Outside the band']],
    empty: collecting ? 'Collect one step to see the first observation, action, reward, and next state.'
      : 'Complete a rollout and estimate its advantages to inspect this stage.',
    defaultSample: stage === 2 ? batch?.samples.find(sample => sample.clipped) : undefined,
    color(sample) {
      if (!('normalizedAdvantage' in sample) || collecting) return 'filled';
      if (stage === 1) return sample.normalizedAdvantage >= 0 ? 'positive' : 'negative';
      return sample.outsideClipRange ? 'clipped' : 'filled';
    },
    inspect: (sample, resultSelected) => ppoInspector(stage, sample as PpoSample | PpoResult, trace, resultSelected),
  };
}

function imitationView(state: LessonState, stage: StageIndex): LessonView {
  const { snapshot, trace } = state;
  const fit = trace.lastImitationFit;
  const isDagger = state.algorithm === 'dagger';
  if (!isDagger && stage === 2) {
    return {
      samples: [], capacity: 0, key: [], title: 'Live policy output', count: fit ? 'Policy frozen' : 'Awaiting fit',
      stats: [['Expert dataset', `${snapshot.samples} fixed examples`], ['Learner rollout steps', snapshot.totalSteps.toLocaleString()]],
      empty: fit ? 'Run the learner to compare its action with what the expert would have done.' : 'Fit the learner to start its rollout.',
      illustration: fit && snapshot.totalSteps ? '<h4>Most recent decision</h4>' +
        actionBars([['Learner action applied', snapshot.action, 'learner'], ['Expert would apply', snapshot.expertAction, 'expert']]) +
        '<p class="inspector-note">The expert comparison is for inspection. The learner’s policy stays fixed throughout the rollout.</p>' : undefined,
      color: () => 'empty', inspect: () => '',
    };
  }
  const showFit = isDagger ? stage === 2 : stage === 1;
  const online = isDagger && !showFit;
  const capacity = online ? trace.daggerBatchSize : exampleCap;
  const shown = online ? trace.daggerPendingCount || capacity : capacity;
  const samples = (showFit ? fit?.examples ?? [] : trace.demonstrations
    .filter(sample => sample.origin === (online ? 'dagger-rollout' : 'expert-rollout'))).slice(-shown);
  const stats: Metric[] = showFit && fit ? [
    ['Before fit MSE', fit.beforeMse.toFixed(5)], ['After fit MSE', fit.afterMse.toFixed(5)],
    ['Examples in fit', fit.datasetSize.toLocaleString()],
  ] : online ? [
    ['Labels in dataset', snapshot.samples.toLocaleString()], ['Expert control chance', percent(snapshot.expertMix)],
    ['Labels in shown round', `${samples.length} / ${capacity}`],
  ] : [
    ['Fixed examples', snapshot.samples.toLocaleString()], ['Learner rollout steps', snapshot.totalSteps.toLocaleString()],
  ];
  return {
    samples, capacity, stats,
    title: showFit ? 'Same states, before and after fitting' : online ? 'Rollout states with expert labels' : 'Expert demonstrations',
    count: showFit && fit ? `Fit ${fit.iteration} · ${fit.epochs} epochs` : `${samples.length} shown`,
    key: online ? [['learner', 'Learner drove'], ['expert', 'Expert drove'], ['empty', 'Open slot']]
      : [['expert', 'Expert demonstration'], ['learner', 'Aggregated state']],
    empty: online ? 'Run the learner to collect expert labels on states it visits.'
      : showFit ? 'Fit the learner to compare its predictions with the expert’s targets.' : 'Preparing the expert dataset…',
    illustration: isDagger && showFit && fit ? datasetBar(fit.demonstrationCount, fit.retainedAggregationCount) : undefined,
    color: sample => (sample as Demonstration).expertUsed ? 'expert' : 'learner',
    inspect: sample => imitationInspector(sample as Demonstration | FitExample, stage),
  };
}

function datasetBar(expert: number, aggregated: number) {
  const initial = expert * 100 / (expert + aggregated);
  return `<div class="dataset-growth"><div class="dataset-bar" aria-hidden="true"><i style="flex-basis:${initial}%"></i><i></i></div>
    ${legend([['expert', `${expert.toLocaleString()} expert seeds`], ['learner', `${aggregated.toLocaleString()} added labels`]])}</div>`;
}

export function createLesson(root: HTMLElement, actions: {
  forward(stage: StageIndex): void;
  inspect(scene?: LessonScene): void;
  step(): void;
}) {
  root.innerHTML = `
    <header class="lesson-header">
      <div><span class="lesson-kicker">Interactive walkthrough</span><h2 id="lesson-title" class="lesson-title"></h2><p class="lesson-intro"></p></div>
    </header>
    <div class="lesson-stages" role="tablist" aria-label="Learning stages"></div>
    <div class="lesson-body" id="lesson-body" role="tabpanel" tabindex="0">
      <div class="lesson-narrative">
        <h3></h3><p></p>
        <div class="lesson-controls"><button class="button primary-button lesson-forward" type="button"></button><button class="button lesson-step" type="button">Collect one step</button><button class="button lesson-live" type="button" hidden>Return to live scene</button></div>
        <p class="lesson-callout"></p>
      </div>
      <section class="lesson-data" aria-labelledby="lesson-data-title">
        <div class="lesson-data-head"><h4 id="lesson-data-title"></h4><span class="lesson-count"></span></div>
        <div class="lesson-data-stats"></div>
        <div class="lesson-illustration" hidden></div>
        <div class="buffer-grid" aria-label="Select a recorded sample"></div>
        <div class="lesson-legend"></div>
        <figure class="lesson-scene-preview" hidden>
          <canvas id="lesson-preview" role="img" aria-labelledby="lesson-preview-label"></canvas>
          <figcaption id="lesson-preview-label"></figcaption>
        </figure>
        <div class="lesson-inspector"></div>
      </section>
    </div>`;
  const node = <T extends HTMLElement = HTMLElement>(selector: string) => root.querySelector<T>(selector)!;
  const tabs = node('.lesson-stages');
  const buffer = node('.buffer-grid');
  const inspector = node('.lesson-inspector');
  const forward = node<HTMLButtonElement>('.lesson-forward');
  const live = node<HTMLButtonElement>('.lesson-live');
  const step = node<HTMLButtonElement>('.lesson-step');
  const write = (selector: string, value: string) => {
    const target = node(selector);
    if (target.textContent !== value) target.textContent = value;
  };
  const writeHtml = (target: HTMLElement, html: string) => {
    if (target.dataset.html !== html) {
      target.innerHTML = html;
      target.dataset.html = html;
    }
  };

  let stage: StageIndex = 0;
  let displayedAlgorithm: AlgorithmId | undefined;
  let selectedId: number | undefined;
  let resultSelected = false;
  let samples: readonly Sample[] = [];
  let current: LessonState | undefined;
  let cells: HTMLButtonElement[] = [];

  function clearInspection() {
    if (selectedId === undefined) return;
    selectedId = undefined;
    resultSelected = false;
    actions.inspect();
  }

  function chooseStage(next: StageIndex, renderNow = true) {
    if (stage !== next && (current?.algorithm !== 'ppo' || resultSelected)) clearInspection();
    stage = next;
    if (current && renderNow) render(current);
  }

  function render(state: LessonState) {
    current = state;
    const { algorithm, trace, available, collecting, playing, snapshot } = state;
    const lesson = lessons[algorithm];
    if (displayedAlgorithm !== algorithm) {
      displayedAlgorithm = algorithm;
      tabs.innerHTML = lesson.stages.map((item, index) => `
        <button type="button" class="lesson-stage" role="tab" id="lesson-stage-${index}" aria-controls="lesson-body" data-stage="${index}">
          <span class="stage-number">${index + 1}</span><span class="stage-text"><strong class="stage-name">${item.name}</strong><small class="stage-summary">${item.summary}</small></span>
        </button>`).join('');
    }
    const stageButtons = Array.from(tabs.querySelectorAll<HTMLButtonElement>('button'));
    stageButtons.forEach((button, index) => {
      button.setAttribute('aria-selected', String(index === stage));
      button.tabIndex = index === stage ? 0 : -1;
    });
    node('#lesson-body').setAttribute('aria-labelledby', `lesson-stage-${stage}`);

    const copy = lesson.stages[stage];
    write('.lesson-title', lesson.title);
    write('.lesson-intro', lesson.intro);
    write('.lesson-narrative h3', copy.title);
    write('.lesson-narrative > p', copy.explanation);
    write('.lesson-callout', copy.prompt);
    const nextLabel = algorithm === 'ppo' ? ({
      collect: trace.lastPpoBatch && !trace.rollout.length ? 'Collect next rollout' : 'Collect rollout',
      estimate: 'Estimate advantages',
      update: 'Apply policy update',
    } as const)[trace.ppoPhase]
      : algorithm === 'dagger' ? (snapshot.iteration === 1 || stage === 0 ? 'Collect a round' : stage === 1 ? 'Inspect the refit' : 'Collect next round')
      : trace.bcFitReady ? 'Fit the learner' : stage === 0 ? 'Inspect the fit' : playing ? 'Pause the learner' : 'Run the learner';
    forward.disabled = !available || collecting;
    writeHtml(forward, collecting ? 'Collecting…' : `${readyWord(available, nextLabel)} ${available ? icon('arrowRight', 15) : ''}`);
    step.hidden = !available || playing || stage !== 0 || algorithm === 'bc' || trace.ppoPhase !== 'collect';

    const view = algorithm === 'ppo' ? ppoView(state, stage) : imitationView(state, stage);
    samples = available ? view.samples : [];
    write('#lesson-data-title', view.title);
    write('.lesson-count', available ? view.count : 'Loading');
    writeHtml(node('.lesson-data-stats'), metrics(available ? view.stats : view.stats.map(([label]) => [label, '—'])));
    node('.lesson-legend').hidden = !view.capacity;
    buffer.hidden = !view.capacity;
    writeHtml(node('.lesson-legend'), view.capacity ? legend(view.key) : '');
    const illustration = node('.lesson-illustration');
    illustration.hidden = !available || !view.illustration || !view.capacity;
    writeHtml(illustration, illustration.hidden ? '' : view.illustration!);
    if (cells.length !== view.capacity) {
      buffer.style.setProperty('--buffer-columns', view.capacity === 120 ? '20' : '15');
      buffer.replaceChildren(...Array.from({ length: view.capacity }, (_, index) => {
        const cell = document.createElement('button');
        cell.type = 'button';
        cell.className = 'buffer-cell';
        cell.dataset.index = String(index);
        return cell;
      }));
      cells = Array.from(buffer.querySelectorAll('button'));
    }
    const chosenIndex = samples.findIndex(item => identifier(item) === selectedId);
    if (chosenIndex === -1) clearInspection();
    const item = samples[chosenIndex] ?? (available ? view.defaultSample : undefined) ?? samples.at(-1);
    cells.forEach((cell, index) => {
      const sample = samples[index];
      const color = sample ? view.color(sample) : 'empty';
      const isSelected = chosenIndex === index;
      cell.disabled = !sample;
      cell.tabIndex = sample && (isSelected || (chosenIndex === -1 && index === 0)) ? 0 : -1;
      cell.dataset.state = color;
      cell.dataset.previewed = String(Boolean(sample && sample === item));
      cell.setAttribute('aria-pressed', String(isSelected));
      if (sample) {
        const label = `${'id' in sample ? 'Example' : 'Transition'} ${identifier(sample)} · pole angle ${deg(sample.angle)}`;
        cell.setAttribute('aria-label', label);
        cell.title = label;
      } else {
        cell.setAttribute('aria-label', 'Open buffer slot');
        cell.removeAttribute('title');
      }
    });
    live.hidden = chosenIndex === -1;
    node('.lesson-scene-preview').hidden = chosenIndex === -1;
    if (chosenIndex !== -1) {
      write('#lesson-preview-label', `${resultSelected ? 'Recorded next state' : 'Recorded observation'} · sample ${selectedId}`);
    }
    const empty = available ? view.empty : 'Connecting the lesson to the cart-pole scene…';
    writeHtml(inspector, item ? view.inspect(item, resultSelected)
      : (!view.capacity && available ? view.illustration : undefined) ?? `<p class="lesson-empty">${empty}</p>`);
  }

  function showSample(sample: Sample, resulting = false) {
    if (!current) return;
    selectedId = identifier(sample);
    resultSelected = resulting && 'nextPosition' in sample;
    actions.inspect(resulting && 'nextPosition' in sample
      ? { position: sample.nextPosition, angle: sample.nextAngle, force: sample.action * current.forceScale, tick: selectedId, resulting: true }
      : { position: sample.position, angle: sample.angle, force: sample.action * current.forceScale, tick: selectedId });
    render({ ...current, playing: false, collecting: false });
  }

  function activateCell(button: HTMLButtonElement) {
    const sample = samples[Number(button.dataset.index)];
    if (sample) showSample(sample);
  }

  tabs.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('button[data-stage]');
    if (button) chooseStage(Number(button.dataset.stage) as StageIndex);
  });
  tabs.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    const target = event.key === 'Home' ? 0 : event.key === 'End' ? 2 : (stage + (event.key === 'ArrowLeft' ? 2 : 1)) % 3;
    event.preventDefault();
    chooseStage(target as StageIndex);
    tabs.querySelector<HTMLButtonElement>(`[data-stage="${target}"]`)?.focus();
  });
  buffer.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('.buffer-cell');
    if (button) activateCell(button);
  });
  buffer.addEventListener('keydown', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('.buffer-cell');
    if (!button) return;
    const columns = getComputedStyle(buffer).gridTemplateColumns.split(' ').length;
    const moves: Record<string, number> = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns };
    const move = moves[event.key];
    if (move === undefined) return;
    event.preventDefault();
    const target = cells[Math.max(0, Math.min(samples.length - 1, Number(button.dataset.index) + move))];
    if (target) {
      activateCell(target);
      target.focus();
    }
  });
  live.addEventListener('click', () => {
    clearInspection();
    forward.focus();
    if (current) render(current);
  });
  inspector.addEventListener('click', event => {
    const button = (event.target as Element).closest<HTMLButtonElement>('[data-resulting]');
    if (!button) return;
    const sample = samples.find(item => identifier(item) === selectedId) ?? samples.at(-1);
    if (!sample) return;
    showSample(sample, button.dataset.resulting === 'true');
    inspector.querySelector<HTMLButtonElement>(`[data-resulting="${button.dataset.resulting}"]`)?.focus();
  });
  step.addEventListener('click', actions.step);
  forward.addEventListener('click', () => actions.forward(stage));

  return { render, chooseStage, clearInspection, reset() { clearInspection(); stage = 0; } };
}
