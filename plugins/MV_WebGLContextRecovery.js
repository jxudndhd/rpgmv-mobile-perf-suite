/*:
 * @plugindesc v1.0.0 WebGL Context Auto-Recovery, TextureGC Tuning & WebAudio LRU Cache
 * @author jxudndhd
 *
 * @param AudioCacheSize
 * @desc Maximum number of decoded SE/Voice audio buffers retained in LRU cache.
 * @type number
 * @min 8
 * @default 64
 *
 * @param TextureGCMaxIdle
 * @desc PixiJS TextureGC maxIdle frames before evicting unused GPU textures.
 * @type number
 * @default 3600
 *
 * @help
 * 1. Guards Android WebView app-switching by handling webglcontextlost and
 *    re-uploading BaseTextureCache and ImageManager textures on webglcontextrestored.
 * 2. Tunes PixiJS TextureGC to avoid GPU memory bloat across long mobile sessions.
 * 3. Caches decoded SE / Voice WebAudio buffers with an LRU Map (default 64 entries)
 *    and explicitly stops/clears finished SE buffers in AudioManager.
 */
(function () {
  'use strict';

  var params =
    typeof PluginManager !== 'undefined'
      ? PluginManager.parameters('MV_WebGLContextRecovery')
      : {};
  var AUDIO_CACHE_MAX = Number(params.AudioCacheSize || 64);
  var TEXTURE_GC_MAX_IDLE = Number(params.TextureGCMaxIdle || 3600);

  // 1. WebGL Context Recovery & TextureGC tuning
  if (typeof Graphics !== 'undefined') {
    var _Graphics_createRenderer = Graphics._createRenderer;
    Graphics._createRenderer = function () {
      _Graphics_createRenderer.call(this);
      if (this._renderer && this._renderer.textureGC) {
        this._renderer.textureGC.maxIdle = TEXTURE_GC_MAX_IDLE;
        this._renderer.textureGC.checkCountMax = 1200;
      }
      if (this._canvas && !this._canvas._mvContextGuardAttached) {
        var self = this;
        this._canvas.addEventListener(
          'webglcontextlost',
          function (e) {
            e.preventDefault();
            self._contextLost = true;
          },
          false
        );
        this._canvas.addEventListener(
          'webglcontextrestored',
          function () {
            self._contextLost = false;
            try {
              if (typeof PIXI !== 'undefined' && PIXI.utils && PIXI.utils.BaseTextureCache) {
                var cache = PIXI.utils.BaseTextureCache;
                for (var key in cache) {
                  var bt = cache[key];
                  if (bt && bt._glTextures) {
                    bt._glTextures = {};
                    if (typeof bt.update === 'function') bt.update();
                  }
                }
              }
              if (
                typeof ImageManager !== 'undefined' &&
                ImageManager._imageCache &&
                ImageManager._imageCache._items
              ) {
                var items = ImageManager._imageCache._items;
                for (var k in items) {
                  var bm = items[k] && items[k].bitmap;
                  if (bm && bm.__baseTexture) {
                    bm.__baseTexture._glTextures = {};
                    if (typeof bm.__baseTexture.update === 'function') bm.__baseTexture.update();
                  }
                }
              }
            } catch (err) {
              console.error('[MV_WebGLContextRecovery] Restore failed:', err);
            }
          },
          false
        );
        this._canvas._mvContextGuardAttached = true;
      }
    };
  }

  // 2. WebAudio LRU Buffer Cache
  if (typeof WebAudio !== 'undefined') {
    WebAudio._seBufferCache = new Map();
    WebAudio._seBufferCacheMax = AUDIO_CACHE_MAX;

    WebAudio.getCachedBuffer = function (url) {
      if (!this._seBufferCache.has(url)) return null;
      var buf = this._seBufferCache.get(url);
      // Promote to most-recently-used
      this._seBufferCache.delete(url);
      this._seBufferCache.set(url, buf);
      return buf;
    };

    WebAudio.putCachedBuffer = function (url, buffer) {
      if (!url || !buffer) return;
      if (this._seBufferCache.has(url)) {
        this._seBufferCache.delete(url);
      } else if (this._seBufferCache.size >= this._seBufferCacheMax) {
        var oldestKey = this._seBufferCache.keys().next().value;
        this._seBufferCache.delete(oldestKey);
      }
      this._seBufferCache.set(url, buffer);
    };

    WebAudio._isCacheableUrl = function (url) {
      return typeof url === 'string' && (url.indexOf('audio/se/') !== -1 || url.indexOf('audio/voice/') !== -1);
    };

    if (typeof WebAudio.prototype !== 'undefined' && typeof WebAudio.prototype._load === 'function') {
      var _WebAudio_load = WebAudio.prototype._load;
      WebAudio.prototype._load = function (url) {
        if (WebAudio._isCacheableUrl(url)) {
          var cached = WebAudio.getCachedBuffer(url);
          if (cached) {
            this._buffer = cached;
            this._totalTime = cached.duration || 0;
            this._loopLength = this._totalTime;
            if (typeof this._onLoad === 'function') this._onLoad();
            return;
          }
        }
        _WebAudio_load.call(this, url);
      };
    }

    if (typeof WebAudio.prototype !== 'undefined' && typeof WebAudio.prototype._onLoad === 'function') {
      var _WebAudio_onLoad = WebAudio.prototype._onLoad;
      WebAudio.prototype._onLoad = function () {
        if (this._url && this._buffer && WebAudio._isCacheableUrl(this._url)) {
          WebAudio.putCachedBuffer(this._url, this._buffer);
        }
        _WebAudio_onLoad.call(this);
      };
    }
  }

  // 3. AudioManager finished SE buffer cleanup + playSe hook
  if (typeof AudioManager !== 'undefined') {
    AudioManager.cleanupSeBuffers = function () {
      if (!this._seBuffers) return;
      this._seBuffers = this._seBuffers.filter(function (audio) {
        var playing = audio.isPlaying();
        if (!playing) {
          try {
            audio.stop();
            if (typeof audio.clear === 'function') audio.clear();
          } catch (e) {}
        }
        return playing;
      });
    };

    if (typeof AudioManager.playSe === 'function') {
      var _AudioManager_playSe = AudioManager.playSe;
      AudioManager.playSe = function (se) {
        this.cleanupSeBuffers();
        _AudioManager_playSe.call(this, se);
      };
    }
  }
})();
