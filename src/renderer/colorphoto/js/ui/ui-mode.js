/**
 * ColorPhoto - UI 模式路由
 *
 * 决定使用「桌面 UI」还是「移动 UI」，结果写入 <html data-ui="desktop|mobile">。
 * mobile.css 中的全部规则以 html[data-ui="mobile"] 为前缀，因此桌面端不可能被影响。
 *
 * 判定顺序（优先级从高到低）：
 *   1. URL 参数 ?ui=desktop|mobile        强制，用于测试与用户兜底
 *   2. localStorage 中用户的手动选择        用户在「关于」里切换过
 *   3. 能力检测 pointer/hover + 触摸点      主判据：测的是"怎么操作"，而不是"什么浏览器"
 *   4. UA / UA-CH 兜底                     救 pointer 查询不可靠的老环境
 *   5. 默认 desktop                        不确定时绝不破坏现有桌面体验
 *
 * 为什么不用 UA 做主判据：
 *   - iPadOS 13+ 默认发送 Mac 桌面 UA，纯 UA 会判成桌面
 *   - 安卓手机「请求桌面版网站」后 UA 变成 X11/Linux
 *   - Surface 等二合一设备纯触控使用时 UA 仍是桌面
 */
(function () {
  var STORAGE_KEY = 'colorphoto.ui';
  var VALID = ['desktop', 'mobile'];

  function readForced() {
    try {
      var value = new URLSearchParams(location.search).get('ui');
      return VALID.indexOf(value) >= 0 ? value : null;
    } catch (error) {
      return null;
    }
  }

  function readSaved() {
    try {
      var value = window.localStorage.getItem(STORAGE_KEY);
      return VALID.indexOf(value) >= 0 ? value : null;
    } catch (error) {
      return null;
    }
  }

  // 主判据：主输入没有精确指针（手指），且设备确实支持触摸
  function detectByCapability() {
    if (typeof window.matchMedia !== 'function') return null;
    var coarse = window.matchMedia('(pointer: coarse)').matches;
    var noHover = window.matchMedia('(hover: none)').matches;
    var touchable = (navigator.maxTouchPoints || 0) > 0;
    return (coarse || noHover) && touchable ? 'mobile' : null;
  }

  // 兜底：UA-CH 优先，其次传统 UA 正则
  function detectByUserAgent() {
    var uaMobile = navigator.userAgentData && navigator.userAgentData.mobile === true;
    var uaMatch = /Android|iPhone|iPad|iPod|Mobile|Tablet/i.test(navigator.userAgent || '');
    return (uaMobile || uaMatch) ? 'mobile' : null;
  }

  function resolve() {
    var forced = readForced();
    if (forced) return { mode: forced, source: 'url' };

    var saved = readSaved();
    if (saved) return { mode: saved, source: 'saved' };

    var capability = detectByCapability();
    if (capability) return { mode: capability, source: 'capability' };

    var ua = detectByUserAgent();
    if (ua) return { mode: ua, source: 'ua' };

    return { mode: 'desktop', source: 'default' };
  }

  var resolved = resolve();
  var root = document.documentElement;
  root.dataset.ui = resolved.mode;
  root.dataset.uiSource = resolved.source;

  window.ColorPhotoUI = {
    get mode() {
      return root.dataset.ui || 'desktop';
    },
    get source() {
      return root.dataset.uiSource || 'default';
    },

    // 用户手动切换（写入 localStorage，下次访问沿用）
    set: function (next) {
      if (VALID.indexOf(next) < 0) return false;
      try {
        window.localStorage.setItem(STORAGE_KEY, next);
      } catch (error) {
        /* 隐私模式下忽略 */
      }
      root.dataset.ui = next;
      root.dataset.uiSource = 'manual';
      window.dispatchEvent(new CustomEvent('colorphoto:ui-change', { detail: { mode: next } }));
      return true;
    },

    // 清除手动选择，回到自动判定
    clear: function () {
      try {
        window.localStorage.removeItem(STORAGE_KEY);
      } catch (error) {
        /* 忽略 */
      }
      var auto = resolve();
      root.dataset.ui = auto.mode;
      root.dataset.uiSource = auto.source;
      window.dispatchEvent(new CustomEvent('colorphoto:ui-change', { detail: { mode: auto.mode } }));
      return auto.mode;
    }
  };
})();
