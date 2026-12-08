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
const EXPLORATION_STD = 0.085
const PPO_CLIP = 0.2
const DISCOUNT = 0.99
const GAE_LAMBDA = 0.95
const REWARD_SCALE = 0.02
const MAX_DATASET_SIZE = 4096
const EXPERT_WEIGHTS = [0.24, 0.44, 1.47, 2.1, 0]
const INITIAL_WEIGHTS = [0.12, 0.24, 1.05, 1.54, 0]

interface CartPoleState {
  position: number
  velocity: number
  angle: number
  angularVelocity: number
}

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

interface Demonstration {
  features: number[]
  action: number
}

interface Transition {
  features: number[]
  latentAction: number
  logProbability: number
  value: number
  nextValue: number
  reward: number
  done: boolean
  terminal: boolean
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(Math.max(value, minimum), maximum)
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

function dot(features: number[], weights: number[]) {
  return features.reduce((value, feature, index) => value + feature * weights[index], 0)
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

function logProbability(action: number, mean: number) {
  const normalized = (action - mean) / EXPLORATION_STD
  return -0.5 * normalized ** 2 - Math.log(EXPLORATION_STD * Math.sqrt(2 * Math.PI))
}

function probabilityRatio(transition: Transition, mean: number) {
  // The same tanh transform applies to both policies, so its Jacobian cancels in the ratio.
  const logRatio = logProbability(transition.latentAction, mean) - transition.logProbability
  return Math.exp(clamp(logRatio, -20, 20))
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
  private demonstrations: Demonstration[] = []
  private demonstrationIndex = 0
  private transitions: Transition[] = []
  private returns: ReturnPoint[] = []

  constructor(algorithm: AlgorithmId = 'ppo') {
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

  reset(algorithm: AlgorithmId = this.algorithm) {
    this.algorithm = algorithm
    this.randomState = 21541
    this.actorWeights = [...(algorithm === 'ppo' ? EXPERT_WEIGHTS : INITIAL_WEIGHTS)]
    this.criticWeights = [0, 0, 0, 0, 1]
    this.demonstrations = []
    this.demonstrationIndex = 0
    this.transitions = []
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
      this.fitImitationPolicy(18)
      this.iteration = 1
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
    this.state = {
      ...this.state,
      velocity: this.state.velocity + 0.78 * magnitude,
      angularVelocity: this.state.angularVelocity - 0.74 * magnitude,
    }
  }

  step() {
    if (this.done) {
      this.recoveryTicks -= 1
      if (this.recoveryTicks === 0) {
        this.episode += 1
        this.startEpisode()
      }
      return
    }

    const features = observation(this.state)
    const mean = dot(features, this.actorWeights)
    const isPpo = this.algorithm === 'ppo'
    const latentAction = isPpo ? mean + this.normalRandom() * EXPLORATION_STD : mean
    this.learnerAction = Math.tanh(latentAction)
    this.expertAction = Math.tanh(dot(features, EXPERT_WEIGHTS))
    this.expertUsed = this.algorithm === 'dagger' && this.random() < this.expertMix
    this.action = this.expertUsed ? this.expertAction : this.learnerAction

    const time = this.totalSteps * STEP_SECONDS
    const wind = 0.42 * Math.sin(time * 2.6) + 0.19 * Math.sin(time * 6.3)
    this.state = integrate(this.state, this.action * PHYSICS_FORCE + wind)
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
        features,
        latentAction,
        logProbability: logProbability(latentAction, mean),
        value: dot(features, this.criticWeights),
        nextValue: dot(observation(this.state), this.criticWeights),
        reward: this.reward * REWARD_SCALE,
        done: this.done,
        terminal: failed,
      })
      if (this.transitions.length === PPO_BATCH_SIZE) this.fitPpoPolicy()
    } else if (this.algorithm === 'dagger') {
      this.addDemonstration({ features, action: this.expertAction })
      if (this.totalSteps % DAGGER_BATCH_SIZE === 0) {
        this.fitImitationPolicy(6)
        this.iteration += 1
      }
    }

    if (this.done) {
      this.bestReturn = Math.max(this.bestReturn, this.episodeReturn)
      this.returns.push({ episode: this.episode, iteration: this.iteration, reward: this.episodeReturn })
      this.recoveryTicks = 30
    }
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
    this.state = this.episode === 1
      ? { position: 0, velocity: 0, angle: 0.11, angularVelocity: 0 }
      : {
          position: (this.random() - 0.5) * 0.26,
          velocity: (this.random() - 0.5) * 0.2,
          angle: (this.random() < 0.5 ? -1 : 1) * (0.07 + this.random() * 0.12),
          angularVelocity: (this.random() - 0.5) * 0.18,
        }
    this.action = 0
    this.reward = 0
    this.episodeReturn = 0
    this.episodeStep = 0
    this.done = false
    this.expertUsed = false
    const features = observation(this.state)
    this.expertAction = Math.tanh(dot(features, EXPERT_WEIGHTS))
    this.learnerAction = Math.tanh(dot(features, this.actorWeights))
  }

  private collectExpertDemonstrations() {
    for (let rollout = 0; rollout < 12; rollout += 1) {
      let state = {
        position: (this.random() - 0.5) * 2.3,
        velocity: (this.random() - 0.5) * 1.8,
        angle: (this.random() - 0.5) * 0.58,
        angularVelocity: (this.random() - 0.5) * 3,
      }
      for (let step = 0; step < 20; step += 1) {
        const features = observation(state)
        const action = Math.tanh(dot(features, EXPERT_WEIGHTS))
        this.demonstrations.push({ features, action })
        state = integrate(state, action * PHYSICS_FORCE)
      }
    }
    this.demonstrationIndex = this.demonstrations.length
  }

  private addDemonstration(demonstration: Demonstration) {
    this.demonstrations[this.demonstrationIndex] = demonstration
    this.demonstrationIndex = (this.demonstrationIndex + 1) % MAX_DATASET_SIZE
  }

  private fitImitationPolicy(epochs: number) {
    for (let epoch = 0; epoch < epochs; epoch += 1) {
      const gradient = this.actorWeights.map(() => 0)
      let squaredError = 0

      for (const { features, action } of this.demonstrations) {
        const prediction = Math.tanh(dot(features, this.actorWeights))
        const error = prediction - action
        const derivative = 2 * error * (1 - prediction ** 2)
        squaredError += error ** 2

        for (let index = 0; index < gradient.length; index += 1) {
          gradient[index] += derivative * features[index]
        }
      }

      const count = this.demonstrations.length
      this.actorWeights = this.actorWeights.map((weight, index) => weight - (0.45 * gradient[index]) / count)
      this.loss = squaredError / count
    }
  }

  private fitPpoPolicy() {
    const count = this.transitions.length
    const advantages = Array<number>(count)
    const targets = Array<number>(count)
    let advantage = 0

    for (let index = count - 1; index >= 0; index -= 1) {
      const transition = this.transitions[index]
      // A time limit truncates the rollout. Only a physical failure makes the next value zero.
      const nextValue = transition.terminal ? 0 : transition.nextValue
      const delta = transition.reward + DISCOUNT * nextValue - transition.value
      advantage = delta + (transition.done ? 0 : DISCOUNT * GAE_LAMBDA * advantage)
      advantages[index] = advantage
      targets[index] = advantage + transition.value
    }

    const meanAdvantage = advantages.reduce((sum, value) => sum + value, 0) / count
    const variance = advantages.reduce((sum, value) => sum + (value - meanAdvantage) ** 2, 0) / count
    const deviation = Math.sqrt(variance + 1e-8)

    for (let epoch = 0; epoch < 4; epoch += 1) {
      const actorGradient = this.actorWeights.map(() => 0)
      const criticGradient = this.criticWeights.map(() => 0)

      for (let index = 0; index < count; index += 1) {
        const transition = this.transitions[index]
        const { features, latentAction } = transition
        const mean = dot(features, this.actorWeights)
        const ratio = probabilityRatio(transition, mean)
        const normalizedAdvantage = (advantages[index] - meanAdvantage) / deviation
        const clipped = normalizedAdvantage >= 0 ? ratio > 1 + PPO_CLIP : ratio < 1 - PPO_CLIP
        const score = (latentAction - mean) / EXPLORATION_STD ** 2
        const actorDerivative = clipped ? 0 : ratio * normalizedAdvantage * score
        const valueError = targets[index] - dot(features, this.criticWeights)

        for (let weight = 0; weight < actorGradient.length; weight += 1) {
          actorGradient[weight] += actorDerivative * features[weight]
          criticGradient[weight] += valueError * features[weight]
        }
      }

      this.actorWeights = this.actorWeights.map((weight, index) => weight + (0.0012 * actorGradient[index]) / count)
      this.criticWeights = this.criticWeights.map((weight, index) => weight + (0.1 * criticGradient[index]) / count)
    }

    let clippedCount = 0
    let ratioTotal = 0
    let squaredError = 0
    this.transitions.forEach((transition, index) => {
      const mean = dot(transition.features, this.actorWeights)
      const ratio = probabilityRatio(transition, mean)
      const valueError = targets[index] - dot(transition.features, this.criticWeights)
      clippedCount += Math.abs(ratio - 1) > PPO_CLIP ? 1 : 0
      ratioTotal += ratio
      squaredError += valueError ** 2
    })
    this.clipFraction = clippedCount / count
    this.policyRatio = ratioTotal / count
    this.loss = squaredError / count
    this.transitions = []
    this.iteration += 1
  }
}
