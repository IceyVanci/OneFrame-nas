/**
 * ColorPhoto - 移动端 UI 交互
 *
 * 仅在 ColorPhotoUI.mode === 'mobile' 时初始化；桌面端直接返回，不做任何事。
 * 职责：底部抽屉的三档吸附（88px / 42dvh / 78dvh）、把手拖拽、遮罩收起。
 */
(function () {
  'use strict';

  if (!window.ColorPhotoUI || window.ColorPhotoUI.mode !== 'mobile') return;

  var root = document.documentElement;
  var SHEET_KEY = 'colorphoto.sheet';
  var STATES = ['collapsed', 'half', 'full'];
  var SNAP = { collapsed: 88, half: 0.42, full: 0.78 };

  // 与 mobile.css 的 --m-sheet-max 保持一致：抽屉最多占到这里，余下留给预览区（≥150px）
  function maxSheetHeight() {
    var raw = window.innerHeight - 52 - 56 - 150;
    return Math.max(88, Math.min(window.innerHeight * 0.78, raw));
  }

  function sheetHeightOf(state) {
    var ratio = SNAP[state];
    return ratio < 1 ? ratio * window.innerHeight : ratio;
  }

  function currentHeight() {
    var panel = document.querySelector('.control-panel');
    return panel ? panel.getBoundingClientRect().height : sheetHeightOf('collapsed');
  }

  function setSheet(state, persist) {
    if (STATES.indexOf(state) < 0) return;
    root.dataset.sheet = state;
    root.style.removeProperty('--m-sheet');   // 清掉拖拽时的临时内联值
    if (persist) {
      try { window.localStorage.setItem(SHEET_KEY, state); } catch (error) { /* 忽略 */ }
    }
  }

  function nearestState(height) {
    var best = STATES[0];
    var bestDelta = Infinity;
    STATES.forEach(function (state) {
      var delta = Math.abs(sheetHeightOf(state) - height);
      if (delta < bestDelta) { bestDelta = delta; best = state; }
    });
    return best;
  }

  // ---------- 初始化 ----------
  var saved = null;
  try { saved = window.localStorage.getItem(SHEET_KEY); } catch (error) { /* 忽略 */ }
  setSheet(STATES.indexOf(saved) >= 0 ? saved : 'collapsed', false);

  // ---------- 把手拖拽 ----------
  var handle = document.getElementById('mobileSheetHandle');
  var mask = document.getElementById('mobileSheetMask');
  var dragging = false;
  var startY = 0;
  var startHeight = 0;
  var moved = 0;

  if (handle) {
    handle.addEventListener('pointerdown', function (event) {
      dragging = true;
      moved = 0;
      startY = event.clientY;
      startHeight = currentHeight();
      try { handle.setPointerCapture(event.pointerId); } catch (error) { /* 忽略 */ }
    });

    handle.addEventListener('pointermove', function (event) {
      if (!dragging) return;
      var deltaY = startY - event.clientY;   // 上滑为正
      moved = Math.max(moved, Math.abs(deltaY));
      var next = Math.min(maxSheetHeight(), Math.max(88, startHeight + deltaY));
      root.style.setProperty('--m-sheet', next + 'px');
    });

    function endDrag() {
      if (!dragging) return;
      dragging = false;
      if (moved < 6) {
        // 轻点：在折叠与半开之间切换
        setSheet(root.dataset.sheet === 'collapsed' ? 'half' : 'collapsed', true);
      } else {
        setSheet(nearestState(currentHeight()), true);
      }
    }

    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
  }

  // ---------- 遮罩：点击收起 ----------
  if (mask) {
    mask.addEventListener('click', function () { setSheet('collapsed', true); });
  }

  // ---------- 对外 API ----------
  window.ColorPhotoUI.sheet = {
    get state() { return root.dataset.sheet || 'collapsed'; },
    set: function (state) { setSheet(state, true); },
    toggle: function () { setSheet(root.dataset.sheet === 'collapsed' ? 'half' : 'collapsed', true); }
  };
})();
