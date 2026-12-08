# Isaac Lab Cartpole bundle

These Cartpole assets come from the [Isaac Lab interactive demos release](https://github.com/isaac-sim/IsaacLab/releases/tag/interactive-demos). See the accompanying [BSD 3-Clause license](LICENSE). The release archive is [`isaaclab-browser-demos-1c3fdc57043a60d3c1b65d8d682ce85c0e544ca2.tar.gz`](https://github.com/isaac-sim/IsaacLab/releases/download/interactive-demos/isaaclab-browser-demos-1c3fdc57043a60d3c1b65d8d682ce85c0e544ca2.tar.gz) with SHA-256 `9577928fabc0115a5f60856c4dc80da266e489136ad6efe2dc5e2d70b701666f`.

The manifest, policy weights, Emscripten loader, and compressed WebAssembly physics are from `site/interactive/demos/cartpole/` in that archive. The standalone [Cartpole balancing demo](https://isaac-sim.github.io/IsaacLab-Web-Demos/?demo=cartpole) provides additional context and the original viewer.

The exporter documents the `Isaac-Cartpole-Direct` MJWarp scene, the 120 Hz physics timestep, and the published RSL-RL checkpoint used for policy inference. [Isaac Lab exporter notes](https://github.com/maxkra15/IsaacLab/blob/interactive-releases/exporters/README.md)

The runtime includes components from [Newton 1.6.0](licenses/Newton.txt), [Warp 1.17.0](licenses/Warp.txt), [MuJoCo Warp 3.12.0](licenses/MuJoCo-Warp.txt), and [Emscripten 5.0.3](licenses/Emscripten.txt).
