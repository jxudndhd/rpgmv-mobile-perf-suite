/*:
 * @plugindesc v1.0.0 High-FPS Mobile Render Fix (Eliminates 30fps halving + WebGL context loss guard + delta-time clamp)
 * @author jxudndhd
 *
 * @param SkipThresholdMs
 * @desc Only skip 1 render frame when a single frame render exceeds this duration in milliseconds.
 * @type number
 * @min 16
 * @default 60
 *
 * @param MaxDeltaSec
 * @desc Maximum delta time (seconds) allowed per tick to prevent animation spikes after app resume.
 * @type number
 * @decimals 3
 * @default 0.050
 *
 * @help
 * Prevents stock RPG Maker MV from locking mobile devices to 30 FPS via aggressive
 * frame skipping, guards Graphics.render() while WebGL context is lost, and clamps
 * SceneManager delta time after background/resume stalls.
 */
(function () {
  'use strict';

  var params =
    typeof PluginManager !== 'undefined'
      ? PluginManager.parameters('MV_HighFPSRenderFix')
      : {};
  var SKIP_THRESHOLD_MS = Number(params.SkipThresholdMs || 60);
  var MAX_DELTA_SEC = Number(params.MaxDeltaSec || 0.05);

  if (typeof Graphics !== 'undefined') {
    Graphics.render = function (stage) {
      if (this._contextLost) {
        return;
      }
      if (this._skipCount <= 0) {
        var startTime = Date.now();
        if (stage && this._renderer) {
          this._renderer.render(stage);
        }
        var elapsed = Date.now() - startTime;
        this._skipCount = elapsed > SKIP_THRESHOLD_MS ? 1 : 0;
        this._rendered = true;
      } else {
        this._skipCount--;
        this._rendered = false;
      }
      this.frameCount++;
    };
  }

  if (typeof SceneManager !== 'undefined' && typeof SceneManager.updateMain === 'function') {
    var _SceneManager_updateMain = SceneManager.updateMain;
    SceneManager.updateMain = function () {
      if (this._currentTime) {
        var now = this._getTimeInMsWithoutMobileSafari
          ? this._getTimeInMsWithoutMobileSafari()
          : Date.now();
        var delta = (now - this._currentTime) / 1000;
        if (delta > MAX_DELTA_SEC) {
          this._currentTime = now - MAX_DELTA_SEC * 1000;
        }
      }
      _SceneManager_updateMain.call(this);
    };
  }
})();
