import {
  clamp, dot, estimatePpoBatch, EXPLORATION_STD, logProbability, optimizePpoBatch,
  type CartPolePhysics, type CartPoleState, type ImitationFitTrace, type ImitationSample,
  type LearningTrace, type PpoBatchTrace, type Transition,
} from './learning-engine'

export type {
  CartPolePhysics, CartPoleState, ImitationFitTrace, ImitationSample, LearningTrace,
  PpoBatchSample, PpoBatchStats, PpoBatchTrace, PpoPhase, PpoRolloutSample,
} from './learning-engine'

export type AlgorithmId = 'ppo' | 'dagger' | 'bc'

export const STEP_SECONDS = 1 / 60
export const EPISODE_STEPS = 600
export const TRACK_LIMIT = 2.4
export const ANGLE_LIMIT = (24 * Math.PI) / 180

const PHYSICS_FORCE = 10
const GRAVITY = 9.8
const CART_MASS = 1
const POLE_MASS = 0.1
const HALF_POLE_LENGTH = 0.5
const PPO_BATCH_SIZE = 120
const DAGGER_BATCH_SIZE = 90
const MAX_DATASET_SIZE = 4096
const RECENT_DEMONSTRATIONS = DAGGER_BATCH_SIZE
const EXPERT_WEIGHTS = [0.24, 0.44, 1.47, 2.1, 0]
const INITIAL_WEIGHTS = [0.12, 0.24, 1.05, 1.54, 0]

export interface SimulationSnapshot extends CartPoleState {
  algorithm: AlgorithmId
  action: number
  reward: number
  episodeReturn: number
  episode: number
  step: number
  totalSteps: number
  elapsed: number
  iteration: number
  bestReturn: number
  samples: number
  done: boolean
  expertAction: number
  learnerAction: number
  expertUsed: boolean
  expertMix: number
  loss: number
  clipFraction: number
  policyRatio: number
}

export interface ReturnPoint {
  episode: number
  iteration: number
  reward: number
}

interface Demonstration extends ImitationSample {
  features: number[]
}

function observation(state: CartPoleState) {
  return [
    state.position / TRACK_LIMIT,
    state.velocity / 2,
    state.angle / ANGLE_LIMIT,
    state.angularVelocity / 3,
    1,
  ]
}

function integrate(state: CartPoleState, force: number): CartPoleState {
  const { position, velocity, angle, angularVelocity } = state
  const sin = Math.sin(angle)
  const cos = Math.cos(angle)
  const totalMass = CART_MASS + POLE_MASS
  const poleMassLength = POLE_MASS * HALF_POLE_LENGTH
  const effectiveForce = (force + poleMassLength * angularVelocity ** 2 * sin) / totalMass
  const angularAcceleration =
    (GRAVITY * sin - cos * effectiveForce) /
    (HALF_POLE_LENGTH * (4 / 3 - (POLE_MASS * cos ** 2) / totalMass))
  const acceleration = effectiveForce - (poleMassLength * angularAcceleration * cos) / totalMass
  const nextVelocity = velocity + acceleration * STEP_SECONDS
  const nextAngularVelocity = angularVelocity + angularAcceleration * STEP_SECONDS

  return {
    position: position + nextVelocity * STEP_SECONDS,
    velocity: nextVelocity,
    angle: angle + nextAngularVelocity * STEP_SECONDS,
    angularVelocity: nextAngularVelocity,
  }
}

export class CartPoleSimulation {
  private algorithm: AlgorithmId = 'ppo'
  private state: CartPoleState = { position: 0, velocity: 0, angle: 0, angularVelocity: 0 }
  private action = 0
  private reward = 0
  private episodeReturn = 0
  private episode = 1
  private episodeStep = 0
  private totalSteps = 0
  private iteration = 0
  private bestReturn = 0
  private recoveryTicks = 0
  private done = false
  private expertAction = 0
  private learnerAction = 0
  private expertUsed = false
  private loss = 0
  private clipFraction = 0
  private policyRatio = 1
  private randomState = 21541
  private actorWeights = [...EXPERT_WEIGHTS]
  private criticWeights = [0, 0, 0, 0, 1]
  private physics: CartPolePhysics | undefined
  private guided = false
  private demonstrations: Demonstration[] = []
  private recentDemonstrations: Demonstration[] = []
  private demonstrationIndex = 0
  private demonstrationCount = 0
  private aggregationCount = 0
  private lastImitationFit: ImitationFitTrace | undefined
  private transitions: Transition[] = []
  private pendingPpoBatch: PpoBatchTrace | undefined
  private lastPpoBatch: PpoBatchTrace | undefined
  private returns: ReturnPoint[] = []

  constructor(algorithm: AlgorithmId = 'ppo', physics?: CartPolePhysics) {
    this.physics = physics
    this.reset(algorithm)
  }

  get snapshot(): SimulationSnapshot {
    return {
      ...this.state,
      algorithm: this.algorithm,
      action: this.action,
      reward: this.reward,
      episodeReturn: this.episodeReturn,
      episode: this.episode,
      step: this.episodeStep,
      totalSteps: this.totalSteps,
      elapsed: this.totalSteps * STEP_SECONDS,
      iteration: this.iteration,
      bestReturn: this.bestReturn,
      samples: this.algorithm === 'ppo' ? this.totalSteps : this.demonstrations.length,
      done: this.done,
      expertAction: this.expertAction,
      learnerAction: this.learnerAction,
      expertUsed: this.expertUsed,
      expertMix: this.expertMix,
      loss: this.loss,
      clipFraction: this.clipFraction,
      policyRatio: this.policyRatio,
    }
  }

  get history(): readonly ReturnPoint[] {
    return this.returns
  }

  get trace(): LearningTrace {
    return {
      ppoPhase: this.ppoPhase,
      ppoBatchSize: PPO_BATCH_SIZE,
      rollout: this.transitions,
      pendingPpoBatch: this.pendingPpoBatch,
      lastPpoBatch: this.lastPpoBatch,
      demonstrations: this.recentDemonstrations,
      lastImitationFit: this.lastImitationFit,
      daggerBatchSize: DAGGER_BATCH_SIZE,
      daggerPendingCount: this.aggregationCount % DAGGER_BATCH_SIZE,
      bcFitReady: this.bcFitReady,
    }
  }

  get forceScale() {
    return this.physics?.controller?.forceScale ?? PHYSICS_FORCE
  }

  setPhysics(physics?: CartPolePhysics) {
    if (this.physics === physics) return
    this.physics = physics
    this.reset()
  }

  setGuided(guided: boolean) {
    this.guided = guided
  }

  estimatePpoAdvantages(): boolean {
    if (this.algorithm !== 'ppo' || this.ppoPhase !== 'estimate') return false
    this.pendingPpoBatch = estimatePpoBatch(this.transitions, this.actorWeights, this.criticWeights, this.iteration + 1)
    return true
  }

  applyPpoUpdate(): boolean {
    if (this.algorithm !== 'ppo' || !this.pendingPpoBatch) return false
    const { actor, critic, batch } = optimizePpoBatch(
      this.transitions, this.pendingPpoBatch, this.actorWeights, this.criticWeights,
    )
    this.actorWeights = actor
    this.criticWeights = critic
    this.clipFraction = batch.stats.clipFraction
    this.policyRatio = batch.stats.meanRatio
    this.loss = batch.stats.valueLoss
    this.transitions = []
    this.pendingPpoBatch = undefined
    this.lastPpoBatch = batch
    this.iteration = batch.iteration
    return true
  }

  fitBehaviorCloning(): boolean {
    if (!this.bcFitReady) return false
    this.fitImitationPolicy(18)
    this.learnerAction = Math.tanh(dot(observation(this.state), this.actorWeights))
    return true
  }

  reset(algorithm: AlgorithmId = this.algorithm) {
    this.algorithm = algorithm
    this.randomState = 21541
    const initialWeights = this.physics?.controller?.initialWeights ?? INITIAL_WEIGHTS
    this.actorWeights = [...(algorithm === 'ppo' ? this.expertWeights : initialWeights)]
    this.criticWeights = [0, 0, 0, 0, 1]
    this.demonstrations = []
    this.recentDemonstrations = []
    this.demonstrationIndex = 0
    this.demonstrationCount = 0
    this.aggregationCount = 0
    this.lastImitationFit = undefined
    this.transitions = []
    this.pendingPpoBatch = undefined
    this.lastPpoBatch = undefined
    this.returns = []
    this.episode = 1
    this.totalSteps = 0
    this.iteration = 0
    this.bestReturn = 0
    this.loss = 0
    this.clipFraction = 0
    this.policyRatio = 1

    if (algorithm !== 'ppo') {
      this.collectExpertDemonstrations()
      if (algorithm === 'dagger') this.fitImitationPolicy(18)
      if (algorithm === 'bc' && !this.guided) this.fitBehaviorCloning()
    }

    this.startEpisode()
  }

  impulse(force: number) {
    if (!Number.isFinite(force)) return
    if (this.done) {
      this.episode += 1
      this.startEpisode()
    }

    const magnitude = clamp(force, -1, 1)
    this.state = this.physics?.impulse(magnitude) ?? {
      ...this.state,
      velocity: this.state.velocity + 0.78 * magnitude,
      angularVelocity: this.state.angularVelocity - 0.74 * magnitude,
    }
  }

  step() {
    if (this.bcFitReady) {
      if (this.guided) return
      this.fitBehaviorCloning()
    }
    if (this.ppoPhase !== 'collect') {
      if (this.guided) return
      this.estimatePpoAdvantages()
      this.applyPpoUpdate()
    }
    if (this.done) {
      this.recoveryTicks -= 1
      if (this.recoveryTicks === 0) {
        this.episode += 1
        this.startEpisode()
      }
      return
    }

    const current = this.state
    const features = observation(current)
    const mean = dot(features, this.actorWeights)
    const isPpo = this.algorithm === 'ppo'
    const latentAction = isPpo ? mean + this.normalRandom() * EXPLORATION_STD : mean
    this.learnerAction = Math.tanh(latentAction)
    this.expertAction = Math.tanh(dot(features, this.expertWeights))
    this.expertUsed = this.algorithm === 'dagger' && this.random() < this.expertMix
    this.action = this.expertUsed ? this.expertAction : this.learnerAction

    const time = this.totalSteps * STEP_SECONDS
    const wind = 0.42 * Math.sin(time * 2.6) + 0.19 * Math.sin(time * 6.3)
    this.state = this.advancePhysics(current, this.action * this.forceScale + wind)
    this.episodeStep += 1
    this.totalSteps += 1

    const failed = Math.abs(this.state.position) > TRACK_LIMIT || Math.abs(this.state.angle) > ANGLE_LIMIT
    this.done = failed || this.episodeStep >= EPISODE_STEPS
    const anglePenalty = 1.2 * this.state.angle ** 2
    const positionPenalty = 0.06 * this.state.position ** 2
    const effortPenalty = 0.012 * this.action ** 2
    this.reward = failed ? 0 : Math.max(0, 1 - anglePenalty - positionPenalty - effortPenalty)
    this.episodeReturn += this.reward

    if (isPpo) {
      this.transitions.push({
        ...current,
        features,
        latentAction,
        logProbability: logProbability(latentAction, mean),
        episode: this.episode,
        step: this.episodeStep,
        totalStep: this.totalSteps,
        action: this.action,
        reward: this.reward,
        nextPosition: this.state.position,
        nextAngle: this.state.angle,
        nextVelocity: this.state.velocity,
        nextAngularVelocity: this.state.angularVelocity,
        value: dot(features, this.criticWeights),
        nextValue: dot(observation(this.state), this.criticWeights),
        done: this.done,
        terminal: failed,
      })
      if (!this.guided && this.ppoPhase === 'estimate') {
        this.estimatePpoAdvantages()
        this.applyPpoUpdate()
      }
    } else if (this.algorithm === 'dagger') {
      this.aggregationCount += 1
      this.addDemonstration({
        ...current,
        features,
        id: this.demonstrationCount + this.aggregationCount,
        origin: 'dagger-rollout',
        episode: this.episode,
        step: this.episodeStep,
        totalStep: this.totalSteps,
        expertUsed: this.expertUsed,
        expertAction: this.expertAction,
        learnerAction: this.learnerAction,
        action: this.action,
      })
      if (this.aggregationCount % DAGGER_BATCH_SIZE === 0) this.fitImitationPolicy(6)
    }

    if (this.done) {
      this.bestReturn = Math.max(this.bestReturn, this.episodeReturn)
      this.returns.push({ episode: this.episode, iteration: this.iteration, reward: this.episodeReturn })
      this.recoveryTicks = 30
    }
  }

  private get ppoPhase() {
    if (this.pendingPpoBatch) return 'update'
    return this.transitions.length === PPO_BATCH_SIZE ? 'estimate' : 'collect'
  }

  private get bcFitReady() {
    return this.algorithm === 'bc' && this.lastImitationFit === undefined && this.demonstrations.length > 0
  }

  private get expertWeights() {
    return this.physics?.controller?.expertWeights ?? EXPERT_WEIGHTS
  }

  private advancePhysics(state: CartPoleState, forceNewtons: number) {
    return this.physics?.step(forceNewtons, STEP_SECONDS) ?? integrate(state, forceNewtons)
  }

  private get expertMix() {
    return this.algorithm === 'dagger' ? 0.4 * Math.exp(-(this.iteration - 1) / 7) : 0
  }

  private random() {
    this.randomState = (Math.imul(this.randomState, 1664525) + 1013904223) >>> 0
    return this.randomState / 4294967296
  }

  private normalRandom() {
    const radius = Math.sqrt(-2 * Math.log(Math.max(Number.EPSILON, this.random())))
    return radius * Math.cos(2 * Math.PI * this.random())
  }

  private startEpisode() {
    const initial = this.episode === 1
      ? { position: 0, velocity: 0, angle: 0.11, angularVelocity: 0 }
      : {
          position: (this.random() - 0.5) * 0.26,
          velocity: (this.random() - 0.5) * 0.2,
          angle: (this.random() < 0.5 ? -1 : 1) * (0.07 + this.random() * 0.12),
          angularVelocity: (this.random() - 0.5) * 0.18,
        }
    this.state = this.physics?.reset(initial) ?? initial
    this.action = 0
    this.reward = 0
    this.episodeReturn = 0
    this.episodeStep = 0
    this.done = false
    this.expertUsed = false
    const features = observation(this.state)
    this.expertAction = Math.tanh(dot(features, this.expertWeights))
    this.learnerAction = Math.tanh(dot(features, this.actorWeights))
  }

  private collectExpertDemonstrations() {
    for (let rollout = 0; rollout < 12; rollout += 1) {
      const initial = {
        position: (this.random() - 0.5) * 2.3,
        velocity: (this.random() - 0.5) * 1.8,
        angle: (this.random() - 0.5) * 0.58,
        angularVelocity: (this.random() - 0.5) * 3,
      }
      let state = this.physics?.reset(initial) ?? initial
      for (let step = 0; step < 20; step += 1) {
        const features = observation(state)
        const expertAction = Math.tanh(dot(features, this.expertWeights))
        this.demonstrationCount += 1
        this.addDemonstration({
          ...state,
          features,
          id: this.demonstrationCount,
          origin: 'expert-rollout',
          episode: rollout + 1,
          step: step + 1,
          totalStep: null,
          expertUsed: true,
          expertAction,
          learnerAction: Math.tanh(dot(features, this.actorWeights)),
          action: expertAction,
        })
        state = this.advancePhysics(state, expertAction * this.forceScale)
      }
    }
  }

  private addDemonstration(demonstration: Demonstration) {
    this.demonstrations[this.demonstrationIndex] = demonstration
    this.demonstrationIndex += 1
    // Keep the initial expert rollouts when the online buffer starts replacing older labels.
    if (this.demonstrationIndex === MAX_DATASET_SIZE) this.demonstrationIndex = this.demonstrationCount
    this.recentDemonstrations.push(demonstration)
    if (this.recentDemonstrations.length > RECENT_DEMONSTRATIONS) this.recentDemonstrations.shift()
  }

  private imitationMse(weights: number[]) {
    const squaredError = this.demonstrations.reduce((sum, sample) => {
      const prediction = Math.tanh(dot(sample.features, weights))
      return sum + (prediction - sample.expertAction) ** 2
    }, 0)
    return squaredError / this.demonstrations.length
  }

  private fitImitationPolicy(epochs: number) {
    const previousWeights = this.actorWeights
    const beforeMse = this.imitationMse(previousWeights)
    const count = this.demonstrations.length

    for (let epoch = 0; epoch < epochs; epoch += 1) {
      const gradient = this.actorWeights.map(() => 0)

      for (const { features, expertAction } of this.demonstrations) {
        const prediction = Math.tanh(dot(features, this.actorWeights))
        const error = prediction - expertAction
        const derivative = 2 * error * (1 - prediction ** 2)

        for (let index = 0; index < gradient.length; index += 1) {
          gradient[index] += derivative * features[index]
        }
      }

      this.actorWeights = this.actorWeights.map((weight, index) => weight - (0.45 * gradient[index]) / count)
    }

    this.iteration += 1
    this.loss = this.imitationMse(this.actorWeights)
    this.lastImitationFit = {
      iteration: this.iteration,
      datasetSize: count,
      demonstrationCount: this.demonstrationCount,
      aggregationCount: this.aggregationCount,
      retainedAggregationCount: count - this.demonstrationCount,
      beforeMse,
      afterMse: this.loss,
      epochs,
      examples: this.recentDemonstrations.map(({ features, ...sample }) => ({
        ...sample,
        predictionBefore: Math.tanh(dot(features, previousWeights)),
        predictionAfter: Math.tanh(dot(features, this.actorWeights)),
      })),
    }
  }
}
