const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { buildSync } = require("esbuild");

const code = buildSync({
  entryPoints: [path.join(__dirname, "../src/components/page.js")],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "browser",
  loader: { ".css": "text" },
  external: ["react", "react-dom"],
  define: { __PANEL_VERSION__: '"test"', __COMMUNITY__: "true" },
}).outputFiles[0].text;
const sandbox = { module: { exports: {} }, require, console };
sandbox.exports = sandbox.module.exports;
vm.runInNewContext(code, sandbox);
const { LayoutNotice } = sandbox.module.exports;
const render = (info) =>
  renderToStaticMarkup(React.createElement(LayoutNotice, { info }));

test("换包提示用鲜绿表示已确认、琥珀表示进行中或待确认，紧凑标题保留原始说明", () => {
  const ok = render({
    ok: true,
    surface: "desktop",
    asar_still_sealed: false,
    host_layout: {
      state: "unpacked_entry",
      process: { matches_target: true },
      note: "当前服务启动入口指向解包目录；入口位置不能证明之后写入的内容已重新加载。",
      disk: { archive_exists: false, runtime_link: false },
    },
    asar_handoff: {
      phase: "complete",
      detail: "Archive preserved. Open DSH manually to load disk patches",
    },
  });
  assert.match(ok, /dshpp-layout-banner is-ok/);
  assert.match(ok, /已从解包目录启动/);
  assert.match(ok, /换包完成/);
  assert.match(ok, /不能证明之后写入的内容已重新加载/);
  assert.match(
    ok,
    /Archive preserved\. Open DSH manually to load disk patches/,
  );
  assert.doesNotMatch(ok, /dshpp-warn|is-bad|is-warn|已加载 app/);

  const progress = render({
    host_layout: {
      state: "archive_entry",
      process: { matches_target: true },
      note: "目标磁盘仍有 app.asar；当前进程加载来源尚未确认。",
      disk: { archive_exists: true },
    },
    asar_still_sealed: true,
    asar_handoff: {
      phase: "waiting_for_quit",
      detail: "Archive preserved. Waiting for full quit.",
    },
  });
  assert.match(progress, /dshpp-layout-banner is-warn dshpp-warn/);
  assert.match(progress, /换包正在进行/);
  assert.match(progress, /进行中/);
  assert.match(progress, /等待完整退出/);
  assert.match(progress, /Waiting for full quit/);
  assert.doesNotMatch(progress, /is-bad|is-ok|dshpp-layout-badge">换包完成/);
  assert.equal((progress.match(/目标磁盘仍有 app\.asar/g) || []).length, 1);
});

test("明确失败与布局读取错误使用红色；Web 宿主保持中性", () => {
  const failed = render({
    surface: "desktop",
    asar_still_sealed: true,
    host_layout: {
      state: "archive_entry",
      process: { matches_target: true },
      disk: { archive_exists: true },
    },
    asar_handoff: {
      phase: "failed",
      detail: "<failure>",
      error: { win32_code: 183 },
    },
  });
  assert.match(failed, /dshpp-layout-banner is-bad dshpp-warn/);
  assert.match(failed, /换包未完成/);
  assert.match(failed, /需要处理/);
  assert.match(failed, /&lt;failure&gt;/);
  assert.match(failed, /Windows 错误 183/);
  assert.match(failed, /换包未完成。当前服务从 app\.asar 启动/);
  assert.doesNotMatch(failed, /换包完成|is-ok|is-warn/);

  const unreadable = render({
    ok: true,
    surface: "web",
    host_layout: {
      state: "unknown_runtime",
      process: { entry_layout: "unknown", matches_target: null },
      disk: { surface: "web", archive_exists: null, unpacked_exists: null },
      errors: [{ code: "EACCES" }],
    },
    asar_handoff: { phase: "unknown_target" },
  });
  assert.match(unreadable, /dshpp-layout-banner is-bad dshpp-warn/);
  assert.match(unreadable, /换包未完成/);

  const web = render({
    ok: true,
    surface: "web",
    desktop_exe: "",
    desktop_install: "",
    host_layout: {
      state: "unknown_runtime",
      disk: { surface: "web", archive_exists: null, unpacked_exists: null },
      process: { entry_layout: "unknown", matches_target: null },
    },
    asar_handoff: { phase: "unknown_target" },
  });
  assert.match(web, /dshpp-layout-banner is-neutral/);
  assert.match(web, /不适用（Web 宿主）/);
  assert.match(web, /unknown_runtime \/ unknown_target/);
  assert.doesNotMatch(web, /dshpp-warn|is-bad|is-warn|换包完成/);
});

test("全局选择条采用可样式化原生弹层并保留旧内核暗色回退", () => {
  const css = fs.readFileSync(
    path.join(__dirname, "../src/styles/page.css"),
    "utf8",
  );
  assert.match(css, /@supports \(appearance: base-select\)/);
  assert.match(css, /\.dshpp-page select::picker\(select\)/);
  assert.match(css, /select option::checkmark/);
  assert.match(css, /@supports not \(appearance: base-select\)/);
  assert.match(css, /\.dshpp-page \.dshpp-layout-banner\.is-bad/);
  assert.match(css, /--pg-good:/);
  assert.match(css, /--pg-caution:/);
  assert.match(css, /--pg-danger:/);
});
