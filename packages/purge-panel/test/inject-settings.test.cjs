const { test } = require("node:test"),
  assert = require("node:assert/strict");
const vm = require("node:vm"),
  path = require("node:path");
const React = require("react"),
  { create, act } = require("react-test-renderer");
const { buildSync } = require("esbuild");

const bundle = buildSync({
  stdin: {
    contents:
      'export { InjectSettings } from "./components/inject-settings.js"; export { setTranslate, zh, en } from "./shared/locale.js";',
    resolveDir: path.join(__dirname, "../src"),
    loader: "js",
  },
  bundle: true,
  write: false,
  format: "cjs",
  platform: "browser",
  external: ["react", "react-dom"],
}).outputFiles[0].text;
const flush = () => new Promise((resolve) => setImmediate(resolve));
const reply = (body) => new Response(JSON.stringify(body), { status: 200 });

function harness(initial, transport = null) {
  let config = structuredClone(initial);
  const calls = [];
  const context = {
    module: { exports: {} },
    exports: {},
    require,
    console,
    URL,
    Response,
    AbortController,
    setTimeout,
    clearTimeout,
    window: { location: { origin: "http://test" }, confirm: () => true },
    fetch: async (url, init = {}) => {
      const call = {
        path: new URL(String(url), "http://test").pathname,
        method: init.method || "GET",
        body: init.body ? JSON.parse(init.body) : null,
      };
      calls.push(call);
      if (transport) return transport(call, config, (next) => (config = next));
      if (call.path !== "/dsh-purge/inject-config") return reply({ ok: true });
      if (call.method === "POST") {
        if (call.body.layers)
          config.layers = { ...config.layers, ...call.body.layers };
        else if (call.body.excludeSessions)
          config.excludeSessions = call.body.excludeSessions;
        else if (typeof call.body.enabled === "boolean")
          config.enabled = call.body.enabled;
      }
      return reply({ ok: true, config });
    },
  };
  context.exports = context.module.exports;
  vm.runInNewContext(bundle, context);
  const mod = context.module.exports;
  mod.setTranslate((key, vars) => {
    let text = mod.zh[key] ?? key;
    if (vars)
      for (const [name, value] of Object.entries(vars))
        text = text.replaceAll(`{${name}}`, String(value));
    return text;
  });
  return { Component: mod.InjectSettings, calls, config: () => config };
}

async function mount(h) {
  let tree;
  await act(async () => {
    tree = create(React.createElement(h.Component));
    await flush();
  });
  return tree;
}
const text = (tree) => JSON.stringify(tree.toJSON());
const switches = (tree) =>
  tree.root.findAllByType("input").filter((x) => x.props.role === "switch");
async function tapInput(input, value) {
  await act(async () => {
    await input.props.onChange({ target: { checked: value } });
    await flush();
  });
}

test("提示词工作台按确认值展示总览、三层状态、排除徽章和预览", async () => {
  const h = harness({
    enabled: true,
    layers: { main: true, boost: false, protocol: true },
    excludeSessions: ["sess-a", "sess-b", "sess-c", "sess-d", "sess-e"],
  });
  const tree = await mount(h);
  const rendered = text(tree);
  for (const copy of [
    "注入与分层",
    "注入已启用",
    "2 / 3 层可注入",
    "独立配置",
    "按分层规则",
    "排除 5 个",
    "主注入（prompt-inject.md）",
    "尾部强化段",
    "能力协议说明",
    "+1",
  ])
    assert(rendered.includes(copy), copy);
  assert.deepEqual(
    switches(tree).map((x) => x.props.checked),
    [true, true, false, true],
  );
  assert.deepEqual(
    h.calls.map((x) => [x.method, x.path]),
    [["GET", "/dsh-purge/inject-config"]],
  );
  assert.equal(
    tree.root.findByType("textarea").props.value,
    "sess-a, sess-b, sess-c, sess-d, sess-e",
  );
  await act(async () => tree.unmount());
});

test("分层开关与总开关只提交各自补丁，摘要和可注入层数随确认值更新", async () => {
  const h = harness({
    enabled: true,
    layers: null,
    excludeSessions: [],
  });
  const tree = await mount(h);
  assert(text(tree).includes("自动跟随"));
  assert(text(tree).includes("三层全部启用"));
  assert(text(tree).includes("3 / 3 层可注入"));
  await tapInput(switches(tree)[1], false);
  assert.deepEqual(h.calls.at(-1), {
    path: "/dsh-purge/inject-config",
    method: "POST",
    body: { layers: { main: false } },
  });
  assert.equal(h.config().layers.main, false);
  assert(text(tree).includes("2 / 3 层可注入"));
  assert(text(tree).includes("独立配置"));
  await tapInput(switches(tree)[0], false);
  assert.deepEqual(h.calls.at(-1).body, { enabled: false });
  assert(text(tree).includes("0 / 3 层可注入"));
  assert(text(tree).includes("已暂停注入"));
  assert(text(tree).includes("提示词注入已关闭"));
  await tapInput(switches(tree)[0], true);
  assert.equal(h.config().enabled, true);
  assert(text(tree).includes("注入已启用"));
  await act(async () => tree.unmount());
});

test("会话排除即时预览去重结果，失焦才保存规范化列表且无变化不重放 POST", async () => {
  const h = harness({ enabled: true, layers: null, excludeSessions: [] });
  const tree = await mount(h);
  assert(text(tree).includes("全部会话"));
  assert(text(tree).includes("当前不排除任何会话"));
  const typing = tree.root.findByType("textarea");
  await act(async () => {
    typing.props.onChange({
      target: { value: "alpha, beta\n gamma，alpha, " },
    });
  });
  assert.deepEqual(
    h.calls.map((x) => x.method),
    ["GET"],
  );
  for (const copy of ["排除 3 个", "alpha", "beta", "gamma"])
    assert(text(tree).includes(copy), copy);
  await act(async () => {
    tree.root.findByType("textarea").props.onBlur();
    await flush();
  });
  assert.deepEqual(h.calls.at(-1).body, {
    excludeSessions: ["alpha", "beta", "gamma"],
  });
  assert.equal(
    tree.root.findByType("textarea").props.value,
    "alpha, beta, gamma",
  );
  assert(text(tree).includes("已保存"));
  const posts = h.calls.filter((x) => x.method === "POST").length;
  await act(async () => {
    tree.root.findByType("textarea").props.onBlur();
    await flush();
  });
  assert.equal(h.calls.filter((x) => x.method === "POST").length, posts);
  await act(async () => tree.unmount());
});

test("保存期间全部开关禁用且重复点击不重放请求，失败后只提供重新读取", async () => {
  let release;
  let rejectNext = false;
  const h = harness(
    { enabled: true, layers: null, excludeSessions: [] },
    (call, config) => {
      if (call.method === "GET")
        return reply(
          rejectNext
            ? { ok: false, error: "configEditor service unavailable" }
            : { ok: true, config },
        );
      if (rejectNext)
        return reply({ ok: false, error: "configEditor service unavailable" });
      return new Promise((resolve) => {
        release = () =>
          resolve(reply({ ok: true, config: { ...config, enabled: false } }));
      });
    },
  );
  const tree = await mount(h);
  let pending;
  await act(async () => {
    pending = switches(tree)[0].props.onChange({ target: { checked: false } });
    await flush();
  });
  assert(text(tree).includes("正在保存…"));
  assert(switches(tree).every((x) => x.props.disabled));
  assert.equal(h.calls.filter((x) => x.method === "POST").length, 1);
  await act(async () => {
    release();
    await pending;
    await flush();
  });
  assert(text(tree).includes("已保存"));
  assert(switches(tree).every((x) => x.props.disabled === false));
  rejectNext = true;
  await act(async () => {
    await switches(tree)[1].props.onChange({ target: { checked: false } });
    await flush();
  });
  assert(text(tree).includes("未能读取注入配置"));
  assert(text(tree).includes("configEditor service unavailable"));
  assert(text(tree).includes("重新读取注入设置"));
  assert.equal(switches(tree).length, 0);
  await act(async () => tree.unmount());
});
