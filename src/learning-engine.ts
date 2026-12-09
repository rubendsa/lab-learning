export interface CartPoleState {
  position: number
  velocity: number
  angle: number
  angularVelocity: number
}

export interface CartPolePhysics {
  controller?: {
    forceScale: number
    expertWeights: readonly number[]
    initialWeights: readonly number[]
  }
  reset(state: CartPoleState): CartPoleState
  step(forceNewtons: number, seconds: number): CartPoleState
  impulse(magnitude: number): CartPoleState
}

export type PpoPhase = 'collect' | 'estimate' | 'update'

export interface PpoRolloutSample extends CartPoleState {
  episode: number
  step: number
  totalStep: number
  action: number
  reward: number
  nextPosition: number
  nextAngle: number
  nextVelocity: number
  nextAngularVelocity: number
  value: number
  nextValue: number
  done: boolean
  terminal: boolean
}

export interface Transition extends PpoRolloutSample {
  features: number[]
  latentAction: number
  logProbability: number
}

interface AdvantageEstimate {
  delta: number
  advantage: number
  normalizedAdvantage: number
  target: number
}

export interface PpoBatchSample extends PpoRolloutSample, AdvantageEstimate {
  ratio: number
  clippedRatio: number
  clipped: boolean
  outsideClipRange: boolean
  objective: number
  unclippedObjective: number
  clippedObjective: number
  valueAfter: number
}

export interface PpoBatchStats {
  meanReward: number
  meanAdvantage: number
  advantageStdDev: number
  meanRatio: number
  clipFraction: number
  activeClipFraction: number
  valueLoss: number
  objective: number
  clipEpsilon: number
  discount: number
  gaeLambda: number
  rewardScale: number
}

export interface PpoBatchTrace {
  iteration: number
  samples: readonly PpoBatchSample[]
  stats: PpoBatchStats
  epochs: number
  epochStats: readonly PpoBatchStats[]
}

export interface ImitationSample extends CartPoleState {
  id: number
  origin: 'expert-rollout' | 'dagger-rollout'
  episode: number
  step: number
  totalStep: number | null
  learnerAction: number
  expertAction: number
  action: number
  expertUsed: boolean
}

interface ImitationFitExample extends ImitationSample {
  predictionBefore: number
  predictionAfter: number
}

export interface ImitationFitTrace {
  iteration: number
  datasetSize: number
  demonstrationCount: number
  aggregationCount: number
  retainedAggregationCount: number
  beforeMse: number
  afterMse: number
  epochs: number
  examples: readonly ImitationFitExample[]
}

export interface LearningTrace {
  ppoPhase: PpoPhase
  ppoBatchSize: number
  rollout: readonly PpoRolloutSample[]
  pendingPpoBatch: PpoBatchTrace | undefined
  lastPpoBatch: PpoBatchTrace | undefined
  demonstrations: readonly ImitationSample[]
  lastImitationFit: ImitationFitTrace | undefined
  daggerBatchSize: number
  daggerPendingCount: number
  bcFitReady: boolean
}

export const EXPLORATION_STD = 0.085
const PPO_CLIP = 0.2
const DISCOUNT = 0.99
const GAE_LAMBDA = 0.95
const REWARD_SCALE = 0.02
const PPO_EPOCHS = 4

export function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum)
}

export function dot(features: number[], weights: readonly number[]) {
  return features.reduce((value, feature, index) => value + feature * weights[index], 0)
}

export function logProbability(action: number, mean: number) {
  const normalized = (action - mean) / EXPLORATION_STD
  return -0.5 * normalized ** 2 - Math.log(EXPLORATION_STD * Math.sqrt(2 * Math.PI))
}

function probabilityRatio(transition: Transition, mean: number) {
  // The same tanh transform applies to both policies, so its Jacobian cancels in the ratio.
  const logRatio = logProbability(transition.latentAction, mean) - transition.logProbability
  return Math.exp(clamp(logRatio, -20, 20))
}

function clipChangesObjective(advantage: number, ratio: number) {
  return (advantage > 0 && ratio > 1 + PPO_CLIP) || (advantage < 0 && ratio < 1 - PPO_CLIP)
}

export function estimatePpoBatch(transitions: Transition[], actor: number[], critic: number[], iteration: number) {
  const estimates: AdvantageEstimate[] = Array(transitions.length)
  let advantage = 0

  for (let index = transitions.length - 1; index >= 0; index -= 1) {
    const transition = transitions[index]
    // A time limit truncates the rollout. Only a physical failure makes the next value zero.
    const nextValue = transition.terminal ? 0 : transition.nextValue
    const delta = transition.reward * REWARD_SCALE + DISCOUNT * nextValue - transition.value
    advantage = delta + (transition.done ? 0 : DISCOUNT * GAE_LAMBDA * advantage)
    estimates[index] = { delta, advantage, normalizedAdvantage: 0, target: advantage + transition.value }
  }

  const mean = estimates.reduce((sum, estimate) => sum + estimate.advantage, 0) / estimates.length
  const variance = estimates.reduce((sum, estimate) => sum + (estimate.advantage - mean) ** 2, 0) / estimates.length
  const deviation = Math.sqrt(variance + 1e-8)
  for (const estimate of estimates) estimate.normalizedAdvantage = (estimate.advantage - mean) / deviation

  return describeBatch(transitions, estimates, actor, critic, iteration, [])
}

export function optimizePpoBatch(transitions: Transition[], estimated: PpoBatchTrace, actor: number[], critic: number[]) {
  const count = transitions.length
  const epochStats: PpoBatchStats[] = []
  let batch = estimated

  for (let epoch = 0; epoch < PPO_EPOCHS; epoch += 1) {
    const actorGradient = actor.map(() => 0)
    const criticGradient = critic.map(() => 0)

    for (let index = 0; index < count; index += 1) {
      const transition = transitions[index]
      const { features, latentAction } = transition
      const { normalizedAdvantage, target } = estimated.samples[index]
      const mean = dot(features, actor)
      const ratio = probabilityRatio(transition, mean)
      const score = (latentAction - mean) / EXPLORATION_STD ** 2
      const actorDerivative = clipChangesObjective(normalizedAdvantage, ratio) ? 0 : ratio * normalizedAdvantage * score
      const valueError = target - dot(features, critic)

      for (let weight = 0; weight < actorGradient.length; weight += 1) {
        actorGradient[weight] += actorDerivative * features[weight]
        criticGradient[weight] += valueError * features[weight]
      }
    }

    actor = actor.map((weight, index) => weight + (0.0012 * actorGradient[index]) / count)
    critic = critic.map((weight, index) => weight + (0.1 * criticGradient[index]) / count)
    batch = describeBatch(transitions, estimated.samples, actor, critic, estimated.iteration, epochStats)
    epochStats.push(batch.stats)
  }

  return { actor, critic, batch: { ...batch, epochs: epochStats.length, epochStats } }
}

function describeBatch(
  transitions: Transition[], estimates: readonly AdvantageEstimate[], actor: number[], critic: number[],
  iteration: number, epochStats: readonly PpoBatchStats[],
): PpoBatchTrace {
  const samples = transitions.map((transition, index): PpoBatchSample => {
    const { features, latentAction: _latentAction, logProbability: _logProbability, ...rollout } = transition
    const { delta, advantage, normalizedAdvantage, target } = estimates[index]
    const ratio = probabilityRatio(transition, dot(features, actor))
    const clippedRatio = clamp(ratio, 1 - PPO_CLIP, 1 + PPO_CLIP)
    const unclippedObjective = ratio * normalizedAdvantage
    const clippedObjective = clippedRatio * normalizedAdvantage
    return {
      ...rollout,
      delta,
      advantage,
      normalizedAdvantage,
      target,
      ratio,
      clippedRatio,
      clipped: clipChangesObjective(normalizedAdvantage, ratio),
      outsideClipRange: ratio !== clippedRatio,
      objective: Math.min(unclippedObjective, clippedObjective),
      unclippedObjective,
      clippedObjective,
      valueAfter: dot(features, critic),
    }
  })

  const mean = (select: (sample: PpoBatchSample) => number) => (
    samples.reduce((sum, sample) => sum + select(sample), 0) / samples.length
  )
  const meanAdvantage = mean(sample => sample.advantage)
  const stats = {
    meanReward: mean(sample => sample.reward),
    meanAdvantage,
    advantageStdDev: Math.sqrt(mean(sample => (sample.advantage - meanAdvantage) ** 2)),
    meanRatio: mean(sample => sample.ratio),
    clipFraction: mean(sample => Number(sample.outsideClipRange)),
    activeClipFraction: mean(sample => Number(sample.clipped)),
    valueLoss: mean(sample => (sample.target - sample.valueAfter) ** 2),
    objective: mean(sample => sample.objective),
    clipEpsilon: PPO_CLIP,
    discount: DISCOUNT,
    gaeLambda: GAE_LAMBDA,
    rewardScale: REWARD_SCALE,
  }

  return { iteration, samples, stats, epochs: epochStats.length, epochStats }
}
