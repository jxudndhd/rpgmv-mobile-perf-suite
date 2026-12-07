# rpgmv-mobile-perf-suite

[![CI](https://github.com/jxudndhd/rpgmv-mobile-perf-suite/actions/workflows/ci.yml/badge.svg)](https://github.com/jxudndhd/rpgmv-mobile-perf-suite/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

A drop-in suite of **4 lightweight, zero-dependency RPG Maker MV plugins** engineered to eliminate common CPU, GPU, audio, and WebGL stability bottlenecks when running RPG Maker MV projects on Android WebView and mobile browsers.

---

## Included Plugins

| Plugin | Bottleneck Addressed | Solution |
|---|---|---|
| `plugins/MV_HighFPSRenderFix.js` | Stock RPG Maker MV aggressively halves frame rate to 30 FPS on mobile whenever a frame exceeds ~16ms, and crashes/freezes during WebGL context loss. | Replaces aggressive frame skipping with an adaptive threshold (`>60ms -> skip 1 frame`), adds a `_contextLost` render guard, and clamps `SceneManager.updateMain` delta-time (`<= 0.05s`). |
| `plugins/MV_ScriptEvalCache.js` | Parallel events using Script Conditions (`code 111 [12]`) and Script Calls (`code 355`) call `eval()` every frame; changing any variable triggers `requestRefresh()` across all map events. | Compiles and caches script snippets into reusable `Function` instances (`_condScriptCache`, `_cmd355Cache`) and indexes variable-dependent map events via `Game_Map.prototype.usesConditionVariable()`. |
| `plugins/MV_WebGLContextRecovery.js` | Mobile app switching causes black screens (`webglcontextlost`); repeated SE/voice calls re-decode audio buffers and leak finished WebAudio nodes. | Automatically invalidates and re-uploads PixiJS/ImageManager textures on `webglcontextrestored`, tunes `textureGC`, adds a 64-entry **LRU WebAudio Buffer Cache**, and cleans up finished SE buffers. |
| `plugins/MV_HardwareScissorMask.js` | Using image sprites as picture masks triggers full-screen offscreen FBO `SpriteMaskFilter` passes in PixiJS v4. | Converts verified solid rectangular masks into `PIXI.Graphics` rectangles so PixiJS takes the hardware `gl.scissor()` fast path with zero offscreen FBO overhead. |

---

## Real-World Production Impact

Measured during a full Android optimization pass of a heavy 2D skeletal-animation RPG Maker MV project:
- **APK Size**: Reduced from `128.55 MB` to `83.04 MB` (**-35.4%**) alongside asset optimization (`180.18 MB -> 121.36 MB` image/atlas data).
- **Frame Stability**: Eliminated mobile 30 FPS lock-in and post-resume WebGL black screens.
- **CPU Overhead**: Removed repeated `eval()` parsing in 1-frame parallel loops and eliminated unnecessary map-wide event refreshes on gauge/timer ticks.

---

## Installation

1. Copy the desired `.js` files from `plugins/` into your RPG Maker MV project's `js/plugins/` folder.
2. Enable them in the RPG Maker MV **Plugin Manager** (recommended order: `MV_HighFPSRenderFix`, `MV_WebGLContextRecovery`, `MV_ScriptEvalCache`, `MV_HardwareScissorMask`).
3. Configure optional parameters per plugin in the Plugin Manager.

## Running Automated Tests

```bash
npm test
```

## License

MIT
