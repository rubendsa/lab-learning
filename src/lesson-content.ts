import type { AlgorithmId } from './simulation';

interface Stage {
  name: string;
  summary: string;
  title: string;
  explanation: string;
  prompt: string;
}

export const lessons: Record<AlgorithmId, { title: string; intro: string; stages: [Stage, Stage, Stage] }> = {
  ppo: {
    title: 'Follow a PPO update',
    intro: 'Trace a batch from Isaac Lab physics to a new policy.',
    stages: [
      { name: 'Collect', summary: 'Rollout buffer', title: 'One square, one experience',
        explanation: 'The policy sees the cart and pole, chooses a force, and receives a reward when physics steps. PPO stores these transitions under the current policy.',
        prompt: 'Pick a square to put the cart back at the observation that produced it.' },
      { name: 'Estimate', summary: 'Advantages', title: 'Which actions helped?',
        explanation: 'The critic predicts future reward. Generalized advantage estimation combines the prediction errors over the rollout. PPO then centers and scales those estimates before training.',
        prompt: 'Compare the advantage colors in the same buffer. Positive normalized values encourage the sampled action; negative values discourage it.' },
      { name: 'Update', summary: 'Clipped objective', title: 'Change the policy a little',
        explanation: 'PPO compares how likely each stored action was under the old policy with how likely it is under the updated one. The clipped objective removes the incentive to push that ratio too far in the favorable direction.',
        prompt: 'Inspect a ratio on the rail. An action outside the band can still contribute an unclipped objective, depending on the sign of its advantage.' },
    ],
  },
  dagger: {
    title: 'Follow a DAgger round',
    intro: 'Let the learner visit states, ask the expert, and grow the dataset.',
    stages: [
      { name: 'Visit', summary: 'Mixed rollout', title: 'Let the learner drive',
        explanation: 'A mixture of learner and expert actions moves the cart. Early on the expert takes some turns. The expert’s share shrinks after each refit.',
        prompt: 'Push the cart during a rollout to collect labels on states caused by the disturbance.' },
      { name: 'Label', summary: 'Expert feedback', title: 'Ask the expert at the same state',
        explanation: 'The expert supplies a target action for every visited state, including steps where the learner actually drove.',
        prompt: 'Select a square and compare the action taken with the expert’s target. The selected state appears in the simulator.' },
      { name: 'Refit', summary: 'Growing dataset', title: 'Train on the combined dataset',
        explanation: 'New labels join the earlier examples. The learner refits on the combined dataset before starting the next rollout.',
        prompt: 'Compare the fit error before and after the update. This measures how closely the learner matches expert actions on the dataset.' },
    ],
  },
  bc: {
    title: 'Follow a behavior cloning run',
    intro: 'Learn from a fixed expert dataset, then hand control to the learner.',
    stages: [
      { name: 'Record', summary: 'Expert dataset', title: 'Watch what the expert did',
        explanation: 'Expert rollouts produce observation–action pairs. Each square records a state and the action the expert took there.',
        prompt: 'Inspect an example to see the source state and its target action.' },
      { name: 'Fit', summary: 'Supervised learning', title: 'Copy the expert action',
        explanation: 'The learner predicts a continuous force. Fitting reduces the mean squared difference between the learner’s prediction and the expert’s target.',
        prompt: 'Compare the predicted action before and after fitting on the same observation.' },
      { name: 'Roll out', summary: 'Frozen learner', title: 'Let the learner act on its own',
        explanation: 'The fitted policy now controls the cart. Its choices determine which states it sees next, and the expert dataset stays fixed.',
        prompt: 'Run the fitted learner and push the cart. Watch how it responds in states that may differ from the demonstrations.' },
    ],
  },
};
