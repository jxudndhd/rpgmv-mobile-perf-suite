/*:
 * @plugindesc v1.0.0 Hardware gl.scissor() Fast Rectangular Picture Masking
 * @author jxudndhd
 *
 * @param RectMasksJSON
 * @desc JSON object mapping mask image names to verified 100%-solid rectangles: {"mask_cutin":{"x":0,"y":0,"w":280,"h":240}}
 * @type string
 * @default {"mask_cutin":{"x":0,"y":0,"w":280,"h":240}}
 *
 * @help
 * Replaces expensive full-screen offscreen FBO SpriteMaskFilter passes with
 * PIXI.Graphics rectangular masks for verified solid-rect mask images, allowing
 * PixiJS v4 to use hardware gl.scissor() clipping on mobile GPUs.
 */
(function () {
  'use strict';

  var params =
    typeof PluginManager !== 'undefined'
      ? PluginManager.parameters('MV_HardwareScissorMask')
      : {};
  var rectMasks = {};
  try {
    rectMasks = JSON.parse(params.RectMasksJSON || '{}');
  } catch (e) {
    rectMasks = {};
  }

  if (typeof Scene_Map !== 'undefined') {
    Scene_Map.prototype._cleanupFastMask = function (target) {
      if (!target || !target._fastScissorMask) return;
      var gfx = target._fastScissorMask;
      if (target.mask === gfx) target.mask = null;
      if (gfx.parent) gfx.parent.removeChild(gfx);
      if (typeof gfx.destroy === 'function') gfx.destroy();
      target._fastScissorMask = null;
    };

    Scene_Map.prototype.applyFastPictureMask = function (targetSprite, maskName, fallbackMaskSprite) {
      this._cleanupFastMask(targetSprite);
      var rect = rectMasks[maskName];
      if (rect && typeof PIXI !== 'undefined' && PIXI.Graphics) {
        var gfx = new PIXI.Graphics();
        gfx.beginFill(0xffffff, 1);
        gfx.drawRect(rect.x, rect.y, rect.w, rect.h);
        gfx.endFill();
        if (fallbackMaskSprite && fallbackMaskSprite.position) {
          gfx.position.copy(fallbackMaskSprite.position);
        }
        if (targetSprite.parent) targetSprite.parent.addChild(gfx);
        targetSprite.mask = gfx;
        targetSprite._fastScissorMask = gfx;
        return 'scissor';
      }
      targetSprite.mask = fallbackMaskSprite;
      return 'fbo';
    };
  }
})();
