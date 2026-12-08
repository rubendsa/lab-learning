# lab-learning

An interactive robot learning workbench. Train small policies on a cart-pole, perturb the cart, and inspect what changes. [Open the workbench](https://rubendsa.github.io/lab-learning/).

## Experiments

| Experiment | What runs |
| --- | --- |
| [PPO](https://rubendsa.github.io/lab-learning/#ppo) | A warm-started linear actor and critic learn from rewards with generalized advantage estimation and the PPO clipped objective. The actor has fixed Gaussian exploration. |
| [DAgger](https://rubendsa.github.io/lab-learning/#dagger) | An analytic expert labels states visited by a mixture of learner and expert actions. Expert control decays as the learner refits on a growing dataset, capped at 4,096 examples. |
| [Behavior Cloning](https://rubendsa.github.io/lab-learning/#bc) | The same learner fits 240 expert-labeled observations once and then rolls out the frozen policy. |

**Learning** mode trains in the browser on a compact TypeScript cart-pole model. Follow the policy updates, pole angle, and completed episode returns. Run at up to 8× speed, step one tick, apply a push, or reset the seeded run. The examples use simplified policies and warm starts so the dynamics and updates are visible immediately.

**Newton WASM** mode runs the official Isaac Lab `Isaac-Cartpole-Direct` Newton/MJWarp bundle. Its exported pretrained RSL-RL policy predicts an action at 60 Hz, and Newton integrates at 120 Hz. The policy stays fixed in this mode. Both physics modes share the workbench renderer and controls. See [bundle provenance and licenses](public/newton/README.md).

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

`npm run build` type-checks and builds the static site into `dist/`. `npm run preview` serves the production build locally. GitHub Pages deploys `main` through the repository’s Actions workflow.
