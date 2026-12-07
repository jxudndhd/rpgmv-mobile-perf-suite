/*:
 * @plugindesc v1.0.0 Compiled Script Eval Cache & Selective Map Variable Refresh
 * @author jxudndhd
 *
 * @help
 * 1. Caches compiled Function objects for Event Conditional Branch scripts (code 111 [12])
 *    and Event Script commands (code 355) so 1-frame parallel events do not re-parse eval()
 *    strings on every tick.
 * 2. Indexes which variables are actually referenced in map event page conditions, so
 *    updating high-frequency gauge/timer variables does not trigger unnecessary full-map
 *    event refreshes.
 */
(function () {
  'use strict';

  if (typeof Game_Map !== 'undefined') {
    var _Game_Map_setup = Game_Map.prototype.setup;
    Game_Map.prototype.setup = function (mapId) {
      this._conditionVarSet = null;
      _Game_Map_setup.call(this, mapId);
      this._buildConditionVarIndex();
    };

    Game_Map.prototype._buildConditionVarIndex = function () {
      var set = Object.create(null);
      var events = this._events || [];
      for (var i = 0; i < events.length; i++) {
        var ev = events[i];
        var data = ev && typeof ev.event === 'function' ? ev.event() : null;
        if (!data || !data.pages) continue;
        for (var p = 0; p < data.pages.length; p++) {
          var cond = data.pages[p].conditions;
          if (cond && cond.variableValid) {
            set[cond.variableId] = true;
          }
        }
      }
      this._conditionVarSet = set;
    };

    Game_Map.prototype.usesConditionVariable = function (variableId) {
      if (!this._conditionVarSet) return true;
      return !!this._conditionVarSet[variableId];
    };
  }

  if (typeof Game_Variables !== 'undefined') {
    var _Game_Variables_setValue = Game_Variables.prototype.setValue;
    Game_Variables.prototype.setValue = function (variableId, value) {
      if (variableId > 0 && (!this._data || variableId < (this._data.length || Infinity))) {
        var prev = this._data[variableId];
        if (typeof value === 'number') value = Math.floor(value);
        if (prev === value) return;
        this._data[variableId] = value;
        if (
          typeof $gameMap !== 'undefined' &&
          $gameMap &&
          typeof $gameMap.usesConditionVariable === 'function'
        ) {
          if ($gameMap.usesConditionVariable(variableId)) {
            this.onChange();
          }
          return;
        }
      }
      _Game_Variables_setValue.call(this, variableId, value);
    };
  }

  if (typeof Game_Interpreter !== 'undefined') {
    Game_Interpreter._condScriptCache = Object.create(null);
    Game_Interpreter._cmd355Cache = Object.create(null);

    Game_Interpreter.compileConditionScript = function (script) {
      var cache = this._condScriptCache;
      var fn = cache[script];
      if (!fn) {
        fn = new Function('return !!(' + script + ');');
        cache[script] = fn;
      }
      return fn;
    };

    Game_Interpreter.compileCommandScript = function (script) {
      var cache = this._cmd355Cache;
      var fn = cache[script];
      if (!fn) {
        fn = new Function(script);
        cache[script] = fn;
      }
      return fn;
    };

    var _Game_Interpreter_command111 = Game_Interpreter.prototype.command111;
    Game_Interpreter.prototype.command111 = function () {
      if (this._params && this._params[0] === 12) {
        var result = false;
        try {
          var fn = Game_Interpreter.compileConditionScript(this._params[1]);
          result = fn.call(this);
        } catch (e) {
          result = false;
        }
        this._branch[this._indent] = result;
        if (this._branch[this._indent] === false && typeof this.skipBranch === 'function') {
          this.skipBranch();
        }
        return true;
      }
      return _Game_Interpreter_command111.call(this);
    };

    var _Game_Interpreter_command355 = Game_Interpreter.prototype.command355;
    Game_Interpreter.prototype.command355 = function () {
      var script = this.currentCommand().parameters[0] + '\n';
      while (this.nextEventCode() === 655) {
        this._index++;
        script += this.currentCommand().parameters[0] + '\n';
      }
      var fn = Game_Interpreter.compileCommandScript(script);
      fn.call(this);
      return true;
    };

    Game_Interpreter.prototype._origCommand111 = _Game_Interpreter_command111;
    Game_Interpreter.prototype._origCommand355 = _Game_Interpreter_command355;
  }
})();
