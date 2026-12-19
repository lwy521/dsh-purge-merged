const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { buildSync } = require("esbuild");

const code = buildSync({
  entryPoints: [
    path.join(__dirname, "../src/components/patch-health-badge.js"),
  ],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "browser",
  loader: { ".css": "text" },
  external: ["react", "react-dom"],
}).outputFiles[0].text;
const sandbox = { module: { exports: {} }, require, console };
sandbox.exports = sandbox.module.exports;
vm.runInNewContext(code, sandbox);
const { PatchHealthBadge, patchHealthBadgeModel } = sandbox.module.exports;

const rows = (statuses) =>
  statuses.map((status, id) => ({
    id,
    status,
    name: "fixture-" + id,
    optional: false,
    settleWhenAbsent: false,
  }));
const loaded = {
  ok: true,
  ai_base: "C:/fixture/dsh",
  patch_rows: rows(["applied", "applied", "na", "disabled"]),
  compatibility: { level: "qualified" },
  runtime_evidence: { host_patches: { state: "loaded_observed" } },
};
const render = (info) =>
  renderToStaticMarkup(React.createElement(PatchHealthBadge, { info }));

test("只有写盘齐全、当前进程核对加载且宿主 qualified 才显示绿色", () => {
  const ok = patchHealthBadgeModel(loaded);
  assert.equal(ok.tone, "ok");
  assert.equal(ok.label, "补丁已加载");
  assert.equal(ok.count, "2/2", "na/disabled 不应算入有效分母");
  const html = render(loaded);
  assert.match(html, /class="dshpp-head-health is-ok"/);
  assert.match(html, /data-health="ok"/);
  assert.match(html, /补丁已加载/);
  assert.match(html, /2\/2/);
  assert.match(html, /当前进程启动核对已确认加载/);
});

test("已写盘但没有当前进程加载证据时保持黄色，不制造假绿", () => {
  for (const state of [
    "pending_reload",
    "unconfirmed_after_reload",
    "stale_record",
    "legacy_unverified",
    "not_applied",
    "",
  ]) {
    const model = patchHealthBadgeModel({
      ...loaded,
      runtime_evidence: { host_patches: { state } },
    });
    assert.equal(model.tone, "warn", state);
    assert.equal(model.count, "2/2");
    assert.match(model.label, /已写盘/);
    assert.match(
      render({ ...loaded, runtime_evidence: { host_patches: { state } } }),
      /is-warn/,
    );
  }
  const pending = patchHealthBadgeModel({
    ...loaded,
    patch_rows: rows(["applied", "pending", "na"]),
  });
  assert.equal(pending.tone, "warn");
  assert.equal(pending.label, "补丁待处理");
  assert.equal(pending.count, "1/2");
  assert.match(pending.detail, /仍有 1 条|另有 1 条/);
  const unverified = patchHealthBadgeModel({
    ...loaded,
    compatibility: { level: "unverified" },
  });
  assert.equal(unverified.tone, "warn");
  assert.match(unverified.label, /宿主未验证/);
});

test("补丁丢失、版本不一致、状态读取失败使用红色故障态", () => {
  for (const info of [
    { ...loaded, patches_lost: true },
    {
      ...loaded,
      runtime_evidence: {
        host_patches: { state: "version_mismatch", note: "版本不一致测试" },
      },
    },
    { ok: false, error: "fixture disconnected" },
  ]) {
    const model = patchHealthBadgeModel(info);
    assert.equal(model.tone, "bad");
    assert.match(render(info), /is-bad/);
  }
  assert.equal(
    patchHealthBadgeModel({ ok: false, error: "fixture disconnected" }).label,
    "状态读取失败",
  );
  assert.equal(
    patchHealthBadgeModel(
      loaded.patches_lost ? {} : { ...loaded, patches_lost: true },
    ).label,
    "补丁已丢失",
  );
});

test("故障信号不因分母为零、缺少明细/宿主或仍有待处理行而被降级", () => {
  const cases = [
    [
      { ...loaded, patches_lost: true, patch_rows: rows(["na", "disabled"]) },
      "补丁已丢失",
      "",
    ],
    [
      {
        ...loaded,
        ai_base: "",
        missing_ai_base: "fixture 宿主暂不可定位",
        patches_lost: true,
        patch_rows: rows(["applied"]),
      },
      "补丁已丢失",
      "",
    ],
    [
      { ok: true, ai_base: "C:/fixture/dsh", patches_lost: true },
      "补丁已丢失",
      "",
    ],
    [
      {
        ...loaded,
        patch_rows: rows(["applied", "pending"]),
        runtime_evidence: {
          host_patches: {
            state: "version_mismatch",
            note: "fixture 版本不一致",
          },
        },
      },
      "运行版本不一致",
      "1/2",
    ],
    [
      {
        ...loaded,
        patch_rows: rows(["applied", "pending"]),
        runtime_evidence: { host_patches: { state: "version_mismatch" } },
      },
      "运行版本不一致",
      "1/2",
    ],
    [
      {
        ...loaded,
        patch_rows: rows(["na", "disabled"]),
        runtime_evidence: { host_patches: { state: "version_mismatch" } },
      },
      "运行版本不一致",
      "",
    ],
  ];
  for (const [info, label, count] of cases) {
    const model = patchHealthBadgeModel(info);
    assert.equal(model.tone, "bad", label);
    assert.equal(model.label, label);
    assert.equal(model.count, count);
    assert.doesNotMatch(
      model.detail,
      /undefined|当前仅记录\s+条|磁盘补丁为\s*，/,
    );
    assert.match(render(info), /is-bad/);
  }
  const stillPending = patchHealthBadgeModel({
    ...loaded,
    patch_rows: rows(["applied", "pending"]),
    runtime_evidence: { host_patches: { state: "pending_reload" } },
  });
  assert.equal(stillPending.tone, "warn");
  assert.equal(stillPending.label, "补丁待处理");
});

test("加载中、暂停、仅运行时和缺失明细保持中性，不误报补丁故障", () => {
  assert.equal(patchHealthBadgeModel(null).tone, "loading");
  assert.match(render(null), /正在检测补丁/);
  assert.equal(
    patchHealthBadgeModel({ ...loaded, paused: true }).label,
    "Purge 已暂停",
  );
  assert.equal(
    patchHealthBadgeModel({ ...loaded, paused: true }).tone,
    "muted",
  );
  assert.equal(
    patchHealthBadgeModel({ ...loaded, runtime_only: true }).label,
    "仅运行时模式",
  );
  assert.equal(
    patchHealthBadgeModel({ ...loaded, resume_restart_required: true }).tone,
    "warn",
  );
  assert.equal(
    patchHealthBadgeModel({ ok: true, ai_base: "" }).label,
    "尚未定位宿主",
  );
  assert.equal(
    patchHealthBadgeModel({ ok: true, ai_base: "x", patches: [] }).tone,
    "unknown",
  );
});

test("徽标是可聚焦按钮，点击回到状态页", () => {
  let target = "";
  const element = PatchHealthBadge({
    info: loaded,
    onSelect: (v) => (target = v),
  });
  assert.equal(element.type, "button");
  assert.equal(element.props.type, "button");
  assert.match(element.props["aria-label"], /补丁已加载 2\/2/);
  element.props.onClick();
  assert.equal(target, "status");
});

test("后台摘要刷新失败时页头立即改为红色读取失败，而不是保留过期绿色", () => {
  const page = fs.readFileSync(
    path.join(__dirname, "../src/components/page.js"),
    "utf8",
  );
  assert.match(page, /if \(alive\) mergeInfo\(unavailableStatus\(error\)\);/);
  assert.match(
    page,
    /^import \{[^}]*unavailableStatus[^}]*\} from "\.\.\/api\/client\.js";$/m,
  );
  assert.match(
    page,
    /ok: false,\s*error: s\?\.error \|\| "状态接口没有返回可用的补丁信息"/,
  );
  assert.equal(
    patchHealthBadgeModel({ ok: false, error: "timeout" }).tone,
    "bad",
  );
});
