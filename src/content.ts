import type { AlgorithmId } from './simulation';

export const icons = {
  github: '<path d="M9 19c-4.3 1.5-4.3-2.5-6-3m12 6v-3.9a3.4 3.4 0 0 0-.9-2.6c3-.3 6.1-1.5 6.1-6.8A5.3 5.3 0 0 0 18.8 5 5 5 0 0 0 18.7 1S17.6.7 15 2.5a13 13 0 0 0-6 0C6.4.7 5.3 1 5.3 1A5 5 0 0 0 5.2 5a5.3 5.3 0 0 0-1.4 3.7c0 5.3 3.1 6.5 6.1 6.8A3.4 3.4 0 0 0 9 18.1V22"/>',
  arrowUpRight: '<path d="M7 17 17 7M7 7h10v10"/>',
  arrowRight: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
  chevron: '<path d="m9 6 6 6-6 6"/>',
  ppo: '<path d="M3 12h4l3-7 4 14 3-7h4"/>',
  dagger: '<circle cx="6" cy="6" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="18" r="2"/><path d="M6 8v2a2 2 0 0 0 2 2h8a2 2 0 0 0 2-2V8m-6 4v4"/>',
  bc: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  cube: '<path d="m12 3 8 4.5v9L12 21l-8-4.5v-9L12 3Zm0 9 8-4.5M12 12 4 7.5M12 12v9"/>',
  chart: '<path d="M3 4v16h17M7 15l4-4 3 2 5-6"/>',
  play: '<path d="m9 5 11 7-11 7V5Z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M9 5v14m6-14v14" stroke-width="2.6"/>',
  step: '<path d="m5 6 9 6-9 6V6Z" fill="currentColor" stroke="none"/><path d="M17 6v12"/>',
  reset: '<path d="M4 11a8 8 0 1 1 2.4 6.2M4 5v6h6"/>',
  bolt: '<path d="m13 2-9 12h7l-1 8 10-12h-7l1-8Z"/>',
  book: '<path d="M4 19V5a2 2 0 0 1 2-2h14v16H6a2 2 0 1 0 0 4h14M8 7h8m-8 4h6"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5m0-8h.01"/>',
  close: '<path d="m6 6 12 12M18 6 6 18"/>',
  sliders: '<path d="M4 7h5m4 0h7M4 17h9m4 0h3"/><circle cx="11" cy="7" r="2"/><circle cx="15" cy="17" r="2"/>',
  target: '<circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="3"/>',
  waveform: '<path d="M3 12h3l3-7 4 14 3-7h5"/>',
} as const;

export function icon(name: keyof typeof icons, size = 19) {
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[name]}</svg>`;
}

export const algorithms: Record<AlgorithmId, {
  name: string;
  short: string;
  family: string;
  description: string;
  paper: string;
  loop: [string, string][];
}> = {
  ppo: {
    name: 'Proximal Policy Optimization',
    short: 'PPO',
    family: 'Reinforcement learning',
    description: 'Learn to balance a pole from rewards. Watch the policy collect experience, estimate advantages, and update within a clipping bound.',
    paper: 'https://arxiv.org/abs/1707.06347',
    loop: [
      ['Collect rollouts', 'Sample actions from the current policy and record rewards.'],
      ['Estimate advantages', 'Use the critic to estimate which actions helped.'],
      ['Update the policy', 'Optimize the clipped objective to limit the incentive for large changes.'],
    ],
  },
  dagger: {
    name: 'Dataset Aggregation',
    short: 'DAgger',
    family: 'Imitation learning',
    description: 'Learn from an expert in the states your own policy visits. Add new expert labels each round and train on the growing dataset.',
    paper: 'https://proceedings.mlr.press/v15/ross11a.html',
    loop: [
      ['Roll out the learner', 'Let the policy act and visit states produced by its own decisions.'],
      ['Query the expert', 'Ask what action the expert would take in each visited state.'],
      ['Aggregate and refit', 'Add the new labels to the dataset and refit on the accumulated examples.'],
    ],
  },
  bc: {
    name: 'Behavior Cloning',
    short: 'BC',
    family: 'Imitation learning',
    description: 'Learn a policy by copying expert demonstrations. Push the cart to see how a policy trained on a fixed dataset responds to unfamiliar states.',
    paper: 'https://papers.nips.cc/paper_files/paper/1988/hash/812b4ba287f5ee0bc9d43bbf5bbe87fb-Abstract.html',
    loop: [
      ['Record demonstrations', 'Collect observations and actions during expert rollouts.'],
      ['Fit the learner', 'Train the policy to predict expert actions from observations.'],
      ['Roll out the learner', 'Run the fitted policy and observe how its decisions compound.'],
    ],
  },
};
