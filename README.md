# lab-learning

An interactive walkthrough for robot learning on the Isaac Lab cart-pole. [Open the workbench](https://rubendsa.me/lab-learning/).

| Lesson | What you can inspect |
| --- | --- |
| [PPO](https://rubendsa.me/lab-learning/#ppo) | Fill a 120-transition experience buffer. Select a transition to see its observation, action, reward, and next state. Estimate advantages, then apply a clipped PPO update and inspect the new-to-old action likelihood ratios on the same batch. |
| [DAgger](https://rubendsa.me/lab-learning/#dagger) | Roll out a learner and see who drove each step. Inspect the expert’s target at the same state, then compare the fit on the combined dataset before and after training. |
| [Behavior Cloning](https://rubendsa.me/lab-learning/#bc) | Inspect fixed expert demonstrations, fit the learner, and compare predictions against targets before handing the cart to the frozen policy. |

Start with **Collect one step** in PPO to see exactly what gets written to the buffer. **Collect rollout** pauses at the batch boundary. **Free run** executes the learning loop continuously. Use **Push cart** to change the states the policy encounters.

## Physics and training

**Learn** runs each lesson against the official Isaac Lab `Isaac-Cartpole-Direct` Newton/MJWarp WebAssembly physics at 120 Hz with 60 Hz control. The lesson trainer uses small linear policies, a warm controller calibrated to Newton’s dynamics, 30 N normalized action scaling, and a simplified learning reward and episode limits. These choices keep each individual update inspectable in the browser. PPO uses fixed Gaussian exploration, generalized advantage estimation, and four optimization passes per batch. DAgger decays expert control and keeps up to 4,096 labeled examples. Behavior Cloning fits the same 240 expert examples once.

**Pretrained** runs the exported Isaac Lab RSL-RL controller with the original demo’s action scale and physics. See [bundle provenance and licenses](public/newton/README.md).

## Run locally

Use Node.js 22.12 or newer.

```sh
npm ci
npm run dev
```

`npm run build` type-checks and builds into `dist/`. `npm run preview` serves that build. GitHub Pages deploys `main` through GitHub Actions.
