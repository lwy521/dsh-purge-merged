import { test } from "node:test";
import assert from "node:assert/strict";
import { visibleInterval, stopTimer } from "../src/shared/polling.js";

function harness() {
  let now = 0;
  let nextId = 1;
  const timers = new Map();
  const listeners = new Map();
  let visibilityState = "visible";
  const window = {
    setTimeout(fn, ms) {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout(id) {
      timers.delete(id);
    },
  };
  const document = {
    get visibilityState() {
      return visibilityState;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
  };
  const advance = (ms) => {
    const until = now + ms;
    for (;;) {
      let pick = null;
      for (const [id, item] of timers) {
        if (item.at <= until && (!pick || item.at < pick.item.at))
          pick = { id, item };
      }
      if (!pick) break;
      timers.delete(pick.id);
      now = pick.item.at;
      pick.item.fn();
    }
    now = until;
  };
  const setVisibility = (value) => {
    visibilityState = value;
    for (const fn of [...(listeners.get("visibilitychange") || [])]) fn();
  };
  return { window, document, timers, advance, setVisibility, listeners };
}

test("可见时按原间隔轮询，隐藏后降频，回到前台立即补一次并恢复节奏", () => {
  const h = harness();
  let calls = 0;
  const stop = visibleInterval(() => calls++, 1000, {
    idleFactor: 5,
    window: h.window,
    document: h.document,
  });
  h.advance(2999);
  assert.equal(calls, 2);
  h.setVisibility("hidden");
  // 在可见间隔被隐藏：当前这一拍仍按原计划触发，随后下一拍使用 5 倍间隔。
  h.advance(1000);
  assert.equal(calls, 3);
  // advance(1000) 已把假时钟推进到 3999；隐藏 tick 在 3000 安排了 5000ms 后的 8000。
  h.advance(4000);
  assert.equal(calls, 3);
  h.advance(1);
  assert.equal(calls, 4);
  h.setVisibility("visible");
  assert.equal(calls, 5, "重新可见应当立刻刷新");
  h.advance(999);
  assert.equal(calls, 5);
  h.advance(1);
  assert.equal(calls, 6, "回前台后恢复原始间隔");
  stop();
  h.advance(60000);
  assert.equal(calls, 6);
});

test("回调异常不终止轮询；停止幂等并清理监听和定时器", () => {
  const h = harness();
  let calls = 0;
  const stop = visibleInterval(
    () => {
      calls++;
      if (calls === 1) throw new Error("fixture failure");
    },
    250,
    { window: h.window, document: h.document },
  );
  h.advance(500);
  assert.equal(calls, 2);
  assert.equal(h.timers.size, 1);
  stop();
  stop();
  assert.equal(h.timers.size, 0);
  assert.equal(h.listeners.get("visibilitychange").size, 0);
  h.advance(5000);
  assert.equal(calls, 2);
});

test("stopTimer 同时兼容停止函数和数字句柄", () => {
  let stopped = 0;
  stopTimer(() => stopped++);
  stopTimer(() => {
    throw new Error("ignore cleanup error");
  });
  assert.equal(stopped, 1);
  stopTimer(undefined);
  stopTimer(null);
});

test("参数非法时明确报错", () => {
  assert.throws(() => visibleInterval(null, 100), /function/);
  assert.throws(() => visibleInterval(() => {}, 0), /positive/);
  assert.throws(() => visibleInterval(() => {}, NaN), /positive/);
});
