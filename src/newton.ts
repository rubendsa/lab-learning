import type { CartPolePhysics, CartPoleState } from './learning-engine';

export interface CartpoleObservation {
  x: number;
  velocity: number;
  angle: number;
  angularVelocity: number;
}

interface DenseLayer {
  rows: number;
  columns: number;
  offset: number;
}

type BindingName = 'joint_q' | 'joint_qd' | 'force';

interface BundleManifest {
  bundleVersion: number;
  abiVersion: number;
  timestep: number;
  module: string;
  wasm: string;
  bindings: Record<BindingName, { byteLength: number }>;
  isaacLabDemo: {
    decimation: number;
    actionScale: number;
    perturbationLimit: number;
    maxCartPosition: number;
    policy: { file: string; layers: DenseLayer[] };
  };
}

interface CompiledNewton {
  HEAPF32: Float32Array;
  cwrap(name: string, result: 'number' | null, args: string[]): (...parameters: string[]) => number | bigint;
}

type NewtonFactory = (options: { wasmBinary: Uint8Array }) => Promise<CompiledNewton>;

export interface NewtonCartpole {
  timestep: number;
  policyDecimation: number;
  actionScale: number;
  perturbationLimit: number;
  maxCartPosition: number;
  trainingTimeStep: number;
  training: CartPolePhysics;
  observe(): CartpoleObservation;
  reset(angle?: number): CartpoleObservation;
  step(forceNewtons: number): CartpoleObservation;
  policyForce(): number;
  dispose(): void;
}

async function getAsset(url: URL): Promise<Response> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not load Newton asset ${url.pathname} (${response.status}).`);
  return response;
}

async function readWasm(response: Response): Promise<Uint8Array> {
  const bytes = await response.arrayBuffer();
  const header = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  // Fetch transparently decodes gzip when the static host sets Content-Encoding.
  if (header[0] !== 0x1f || header[1] !== 0x8b) return new Uint8Array(bytes);
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

export async function loadCartpole(): Promise<NewtonCartpole> {
  const manifestUrl = new URL(`${import.meta.env.BASE_URL}newton/manifest.json`, document.baseURI);
  const manifest: BundleManifest = await (await getAsset(manifestUrl)).json();
  if (manifest.bundleVersion !== 1 || manifest.abiVersion !== 1) {
    throw new Error('The Newton simulation bundle version is unsupported.');
  }

  const { policy, actionScale, decimation, perturbationLimit, maxCartPosition } = manifest.isaacLabDemo;
  const moduleUrl = new URL(manifest.module, manifestUrl);
  const [runtime, wasmResponse, policyResponse] = await Promise.all([
    import(/* @vite-ignore */ moduleUrl.href) as Promise<{ default: NewtonFactory }>,
    getAsset(new URL(manifest.wasm, manifestUrl)),
    getAsset(new URL(policy.file, manifestUrl)),
  ]);
  const [wasmBinary, policyData] = await Promise.all([readWasm(wasmResponse), policyResponse.arrayBuffer()]);
  const weights = new Float32Array(policyData);
  const outputLayer = policy.layers.at(-1);
  if (!outputLayer || weights.length !== outputLayer.offset + outputLayer.rows * (outputLayer.columns + 1)) {
    throw new Error('The Isaac Lab policy weights do not match their manifest.');
  }

  const simulation = await runtime.default({ wasmBinary });
  const init = simulation.cwrap('newton_init', 'number', []);
  const resetNative = simulation.cwrap('newton_reset', 'number', []);
  const stepNative = simulation.cwrap('newton_step', 'number', []);
  const dispose = simulation.cwrap('newton_dispose', null, []);
  const pointer = simulation.cwrap('newton_get_param_ptr', 'number', ['string']);
  const size = simulation.cwrap('newton_get_param_size', 'number', ['string']);
  let disposed = false;

  if (!init()) {
    dispose();
    throw new Error('Could not initialize the Newton simulation.');
  }

  function binding(name: BindingName): Float32Array {
    if (disposed) throw new Error('The Newton simulation has been disposed.');
    const offset = Number(pointer(name));
    const bytes = Number(size(name));
    if (!offset || bytes !== manifest.bindings[name].byteLength) {
      throw new Error(`Newton binding ${name} is invalid.`);
    }
    return new Float32Array(simulation.HEAPF32.buffer, offset, bytes / Float32Array.BYTES_PER_ELEMENT);
  }

  function observe(): CartpoleObservation {
    const jointPosition = binding('joint_q');
    const jointVelocity = binding('joint_qd');
    return { x: jointPosition[0], velocity: jointVelocity[0], angle: jointPosition[1], angularVelocity: jointVelocity[1] };
  }

  function resetState(): void {
    if (disposed) throw new Error('The Newton simulation has been disposed.');
    if (!resetNative()) throw new Error('Could not reset the Newton simulation.');
  }

  function advance(forceNewtons: number, steps: number): CartpoleObservation {
    if (!Number.isFinite(forceNewtons)) throw new Error('The Cartpole force must be finite.');
    binding('force')[0] = forceNewtons;
    for (let index = 0; index < steps; index++) {
      if (!stepNative()) throw new Error('Could not step the Newton simulation.');
    }
    return observe();
  }

  function trainingState(state: CartpoleObservation): CartPoleState {
    // Positive pole rotation about the Newton +X axis tilts toward negative cart displacement.
    return { position: state.x, velocity: state.velocity, angle: -state.angle, angularVelocity: -state.angularVelocity };
  }

  const training: CartPolePhysics = {
    controller: {
      // The warm controller comes from a discrete LQR fit to this bundle's 60 Hz dynamics.
      forceScale: 30,
      expertWeights: [0.235, 1.423, 1.254, 2.086, 0],
      initialWeights: [0.21, 1.32, 1.15, 1.88, 0],
    },
    reset({ position, velocity, angle, angularVelocity }) {
      if (![position, velocity, angle, angularVelocity].every(Number.isFinite)) {
        throw new Error('The Cartpole starting state must be finite.');
      }
      resetState();
      binding('joint_q').set([position, -angle]);
      binding('joint_qd').set([velocity, -angularVelocity]);
      return trainingState(observe());
    },
    step(forceNewtons, seconds) {
      const nativeSteps = seconds / manifest.timestep;
      const steps = Math.round(nativeSteps);
      if (!Number.isSafeInteger(steps) || steps <= 0 || Math.abs(steps - nativeSteps) > 1e-8) {
        throw new Error('Newton control steps must span a whole number of native physics steps.');
      }
      return trainingState(advance(forceNewtons, steps));
    },
    impulse(magnitude) {
      if (!Number.isFinite(magnitude)) throw new Error('The Cartpole impulse must be finite.');
      const velocity = binding('joint_qd');
      velocity[0] += 0.78 * magnitude;
      velocity[1] += 0.74 * magnitude;
      return trainingState(observe());
    },
  };

  function policyForce(): number {
    const { x, angle, velocity, angularVelocity } = observe();
    let input = new Float32Array([x, angle, velocity, angularVelocity]);
    for (const layer of policy.layers) {
      const { rows, columns, offset } = layer;
      const output = new Float32Array(rows);
      const bias = offset + rows * columns;
      for (let row = 0; row < rows; row++) {
        let value = weights[bias + row];
        for (let column = 0; column < columns; column++) {
          value += weights[offset + row * columns + column] * input[column];
        }
        // The Isaac Lab policy uses ELU for hidden layers and a linear output.
        output[row] = layer === outputLayer || value > 0 ? value : Math.expm1(value);
      }
      input = output;
    }
    const force = input[0] * actionScale;
    if (!Number.isFinite(force)) throw new Error('The Isaac Lab policy produced a nonfinite force.');
    return force;
  }

  return {
    timestep: manifest.timestep,
    policyDecimation: decimation,
    actionScale,
    perturbationLimit,
    maxCartPosition,
    trainingTimeStep: manifest.timestep * decimation,
    training,
    observe,
    policyForce,
    reset(angle) {
      if (angle !== undefined && !Number.isFinite(angle)) throw new Error('The Cartpole angle must be finite.');
      resetState();
      if (angle !== undefined) binding('joint_q')[1] = angle;
      return observe();
    },
    step(forceNewtons) {
      return advance(forceNewtons, 1);
    },
    dispose() {
      if (!disposed) dispose();
      disposed = true;
    },
  };
}
