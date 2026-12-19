/**
 * 可见性感知轮询：页面隐藏时降频，重新可见时立刻补跑一次。
 *
 * 取材于 ZiDuNet/dsh-purge v1.3.1
 * （commit 752e66481f7fb3cfff846da2055dd2f9c0ebab4c，Apache-2.0）
 * client.js:8987–9025 的 stopTimer / visibleInterval 行为。
 * 本实现独立改写为无 React 依赖的 ES 模块，允许注入 window/document，
 * 供健康徽标的后台刷新和纯 Node 计时回归测试共用。
 */

function nowDocument(options) {
  return options?.document || globalThis.document;
}

function nowWindow(options) {
  return options?.window || globalThis.window || globalThis;
}

/** 兼容停止函数与旧式数字定时器句柄。 */
export function stopTimer(handle) {
  if (typeof handle === "function") {
    try {
      handle();
    } catch {
      /* 清理不得覆盖调用方结果。 */
    }
    return;
  }
  if (handle != null) {
    try {
      globalThis.clearInterval(handle);
    } catch {
      /* ignore */
    }
  }
}

/**
 * @param {() => void} fn 每次轮询执行的回调；异常不会终止后续轮询。
 * @param {number} ms 可见时的间隔（毫秒）。
 * @param {{idleFactor?: number, window?: any, document?: any}} [options]
 * @returns {() => void} 幂等停止函数，同时清理定时器与 visibilitychange 监听。
 */
export function visibleInterval(fn, ms, options = {}) {
  if (typeof fn !== "function") throw new TypeError("fn must be a function");
  const visibleDelay = Number(ms);
  if (!Number.isFinite(visibleDelay) || visibleDelay <= 0)
    throw new TypeError("ms must be a positive number");
  const rawFactor = Number(options?.idleFactor ?? 5);
  const idleFactor =
    Number.isFinite(rawFactor) && rawFactor >= 1 ? rawFactor : 5;
  const win = nowWindow(options);
  const doc = nowDocument(options);
  const setTimer = (callback, delay) =>
    typeof win.setTimeout === "function"
      ? win.setTimeout(callback, delay)
      : globalThis.setTimeout(callback, delay);
  const clearTimer = (handle) => {
    try {
      if (typeof win.clearTimeout === "function") win.clearTimeout(handle);
      else globalThis.clearTimeout(handle);
    } catch {
      /* ignore */
    }
  };
  const isHidden = () => {
    try {
      return doc?.visibilityState === "hidden" || doc?.hidden === true;
    } catch {
      return false;
    }
  };

  let stopped = false;
  let timer = null;
  let current = visibleDelay;

  const schedule = () => {
    if (stopped) return;
    timer = setTimer(tick, current);
  };
  const tick = () => {
    if (stopped) return;
    timer = null;
    current = isHidden() ? visibleDelay * idleFactor : visibleDelay;
    try {
      fn();
    } catch {
      /* 单次 UI 刷新失败不应终止后续轮询。 */
    }
    schedule();
  };
  const onVisibility = () => {
    if (stopped || isHidden()) return;
    try {
      fn();
    } catch {
      /* ignore */
    }
    if (stopped) return;
    current = visibleDelay;
    if (timer != null) clearTimer(timer);
    timer = null;
    schedule();
  };

  try {
    doc?.addEventListener?.("visibilitychange", onVisibility);
  } catch {
    /* 无事件接口时退化为普通轮询。 */
  }
  schedule();

  return () => {
    if (stopped) return;
    stopped = true;
    if (timer != null) clearTimer(timer);
    timer = null;
    try {
      doc?.removeEventListener?.("visibilitychange", onVisibility);
    } catch {
      /* ignore */
    }
  };
}
