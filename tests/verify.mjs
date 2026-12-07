import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

console.log('=== Running rpgmv-mobile-perf-suite verification suite ===');

function loadPlugin(relPath, sandbox) {
  const code = fs.readFileSync(new URL(relPath, import.meta.url), 'utf8');
  vm.runInNewContext(code, sandbox, { filename: relPath });
}

// 1. Test MV_HighFPSRenderFix.js
{
  let renderCalls = 0;
  const sandbox = {
    Date,
    PluginManager: { parameters: () => ({ SkipThresholdMs: '60', MaxDeltaSec: '0.05' }) },
    Graphics: {
      _contextLost: false,
      _skipCount: 0,
      _rendered: false,
      frameCount: 0,
      _renderer: { render: () => { renderCalls++; } },
    },
    SceneManager: {
      _currentTime: 1000,
      _getTimeInMsWithoutMobileSafari: () => 5000, // 4s lag spike
      updateMain() {
        this._lastDelta = (5000 - this._currentTime) / 1000;
      },
    },
  };
  loadPlugin('../plugins/MV_HighFPSRenderFix.js', sandbox);

  // Normal render succeeds
  sandbox.Graphics.render({});
  assert.equal(renderCalls, 1);
  assert.equal(sandbox.Graphics._skipCount, 0);

  // Context lost blocks render safely
  sandbox.Graphics._contextLost = true;
  sandbox.Graphics.render({});
  assert.equal(renderCalls, 1);

  // Delta spike is clamped to <= 0.05s
  sandbox.SceneManager.updateMain();
  assert.ok(Math.abs(sandbox.SceneManager._lastDelta - 0.05) < 0.0001);
  console.log('[PASS] MV_HighFPSRenderFix (render guard, skip threshold, delta clamp)');
}

// 2. Test MV_ScriptEvalCache.js
{
  let mapRefreshCalls = 0;
  function Game_Map() {
    this._events = [
      { event: () => ({ pages: [{ conditions: { variableValid: true, variableId: 10 } }] }) },
    ];
  }
  Game_Map.prototype.setup = function () {};

  function Game_Variables() {
    this._data = new Array(100).fill(0);
  }
  Game_Variables.prototype.setValue = function () {};
  Game_Variables.prototype.onChange = function () { mapRefreshCalls++; };

  function Game_Interpreter() {
    this._list = [
      { code: 355, parameters: ['this._sum = (this._sum || 0) + 1;'] },
      { code: 0, parameters: [] },
    ];
    this._index = 0;
    this._indent = 0;
    this._branch = {};
    this._params = [];
    this._skipped = 0;
    this._orig111Calls = 0;
  }
  Game_Interpreter.prototype.currentCommand = function () { return this._list[this._index]; };
  Game_Interpreter.prototype.nextEventCode = function () { return this._list[this._index + 1]?.code ?? 0; };
  Game_Interpreter.prototype.skipBranch = function () { this._skipped++; };
  Game_Interpreter.prototype.command111 = function () { this._orig111Calls++; return true; };
  Game_Interpreter.prototype.command355 = function () { return true; };

  const gameMap = new Game_Map();
  const sandbox = {
    Game_Map,
    Game_Variables,
    Game_Interpreter,
    $gameMap: gameMap,
  };
  loadPlugin('../plugins/MV_ScriptEvalCache.js', sandbox);

  gameMap.setup(1);
  assert.equal(gameMap.usesConditionVariable(10), true);
  assert.equal(gameMap.usesConditionVariable(42), false);

  const vars = new Game_Variables();
  vars.setValue(42, 999); // Not used in any page condition -> 0 refreshes!
  assert.equal(mapRefreshCalls, 0);
  vars.setValue(10, 5); // Used in page condition -> triggers refresh!
  assert.equal(mapRefreshCalls, 1);

  const interp = new Game_Interpreter();
  interp.command355();
  interp._index = 0;
  interp.command355();
  assert.equal(interp._sum, 2);
  assert.equal(Object.keys(Game_Interpreter._cmd355Cache).length, 1);

  // Test command111 script condition cache + non-script fallback
  interp._params = [12, 'this._sum === 2'];
  interp.command111();
  assert.equal(interp._branch[0], true);
  assert.equal(interp._skipped, 0);
  interp._params = [12, 'this._sum === 999'];
  interp.command111();
  assert.equal(interp._branch[0], false);
  assert.equal(interp._skipped, 1);
  assert.equal(Object.keys(Game_Interpreter._condScriptCache).length, 2);
  // Non-script branch delegates to original command111
  interp._params = [0, 1, 0];
  interp.command111();
  assert.equal(interp._orig111Calls, 1);
  console.log('[PASS] MV_ScriptEvalCache (command111 + command355 compiled cache + selective variable refresh)');
}

// 3. Test MV_WebGLContextRecovery.js (LRU Audio Cache + SE Cleanup + Context Restore)
{
  const listeners = {};
  let btUpdated = 0;
  let seStopped = 0;
  let xhrLoads = 0;
  let playSeOrigCalls = 0;

  function WebAudio(url) {
    this._url = url;
    this._buffer = null;
    this._loaded = false;
  }
  WebAudio.prototype._load = function (url) {
    xhrLoads++;
    this._buffer = { id: url, duration: 1.5 };
    this._onLoad();
  };
  WebAudio.prototype._onLoad = function () {
    this._loaded = true;
  };

  const sandbox = {
    console,
    Map,
    PluginManager: { parameters: () => ({ AudioCacheSize: '2', TextureGCMaxIdle: '3600' }) },
    PIXI: {
      utils: {
        BaseTextureCache: {
          tex1: { _glTextures: { 1: {} }, update() { btUpdated++; } },
        },
      },
    },
    Graphics: {
      _canvas: { addEventListener(ev, fn) { listeners[ev] = fn; } },
      _renderer: { textureGC: { maxIdle: 600, checkCountMax: 600 } },
      _createRenderer() {},
    },
    WebAudio,
    AudioManager: {
      _seBuffers: [
        { isPlaying: () => true, stop() { seStopped++; } },
        { isPlaying: () => false, stop() { seStopped++; }, clear() {} },
      ],
      playSe() { playSeOrigCalls++; },
    },
  };
  loadPlugin('../plugins/MV_WebGLContextRecovery.js', sandbox);

  // Trigger renderer init + context lost/restored
  sandbox.Graphics._createRenderer();
  assert.equal(sandbox.Graphics._renderer.textureGC.maxIdle, 3600);
  listeners.webglcontextlost({ preventDefault() {} });
  assert.equal(sandbox.Graphics._contextLost, true);
  listeners.webglcontextrestored();
  assert.equal(sandbox.Graphics._contextLost, false);
  assert.equal(btUpdated, 1);

  // Test WebAudio._load LRU cache hit (2nd load skips XHR!)
  const wa1 = new WebAudio('audio/se/click.ogg');
  wa1._load('audio/se/click.ogg');
  assert.equal(xhrLoads, 1);
  const wa2 = new WebAudio('audio/se/click.ogg');
  wa2._load('audio/se/click.ogg');
  assert.equal(xhrLoads, 1, 'Second SE load should hit LRU cache without XHR');
  assert.equal(wa2._buffer.duration, 1.5);

  // Test LRU eviction (capacity = 2)
  sandbox.WebAudio.putCachedBuffer('audio/se/a.ogg', { id: 'a' });
  sandbox.WebAudio.putCachedBuffer('audio/se/b.ogg', { id: 'b' });
  assert.equal(sandbox.WebAudio.getCachedBuffer('audio/se/a.ogg').id, 'a');
  sandbox.WebAudio.putCachedBuffer('audio/se/c.ogg', { id: 'c' }); // Evicts 'b'
  assert.equal(sandbox.WebAudio.getCachedBuffer('audio/se/b.ogg'), null);
  assert.equal(sandbox.WebAudio.getCachedBuffer('audio/se/a.ogg').id, 'a');

  // Test AudioManager.playSe auto-cleanup
  sandbox.AudioManager.playSe({ name: 'click' });
  assert.equal(playSeOrigCalls, 1);
  assert.equal(sandbox.AudioManager._seBuffers.length, 1);
  assert.equal(seStopped, 1);
  console.log('[PASS] MV_WebGLContextRecovery (context restore, WebAudio._load LRU hook, playSe auto-cleanup)');
}

// 4. Test MV_HardwareScissorMask.js
{
  function GraphicsMock() {
    this.position = { copy() {} };
  }
  GraphicsMock.prototype.beginFill = function () {};
  GraphicsMock.prototype.drawRect = function (x, y, w, h) { this._rect = { x, y, w, h }; };
  GraphicsMock.prototype.endFill = function () {};
  GraphicsMock.prototype.destroy = function () {};

  function Scene_Map() {}
  const sandbox = {
    PluginManager: { parameters: () => ({ RectMasksJSON: '{"mask_zoom":{"x":0,"y":0,"w":277,"h":245}}' }) },
    PIXI: { Graphics: GraphicsMock },
    Scene_Map,
  };
  loadPlugin('../plugins/MV_HardwareScissorMask.js', sandbox);

  const scene = new Scene_Map();
  const target = { parent: { addChild() {}, removeChild() {} } };
  assert.equal(scene.applyFastPictureMask(target, 'mask_zoom', {}), 'scissor');
  assert.deepEqual(target._fastScissorMask._rect, { x: 0, y: 0, w: 277, h: 245 });
  assert.equal(scene.applyFastPictureMask(target, 'mask_circle', { kind: 'sprite' }), 'fbo');
  console.log('[PASS] MV_HardwareScissorMask (scissor fast path + FBO fallback)');
}

console.log('=== ALL rpgmv-mobile-perf-suite TESTS PASSED ===');
