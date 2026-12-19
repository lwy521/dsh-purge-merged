import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { readThinkingEffort, readTuning, writeThinkingEffort } from "../lib/tuning.js";
import { withTextOnlyRetry } from "../lib/refusal-retry.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fixture(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "purge-upstream-1816-"));
  const profile = path.join(home, "profiles", "desktop");
  fs.mkdirSync(profile, { recursive: true });
  const patch = path.join(profile, "cordis.patch.yml");
  fs.writeFileSync(patch, [
    "- id: agent-default-model",
    "  config:",
    "    provider: deepseek-account",
    "    model: deepseek-flash",
    "    reasoningEffort: max",
    "",
  ].join("\n"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  return { home, patch };
}

function cli(home, ...args) {
  const result = spawnSync(process.execPath, [path.join(root, "bin", "community.js"), ...args], {
    env: { ...process.env, DSH_HOME: home, PURGE_PROFILE_DIR: path.join(home, "profiles", "desktop") },
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr || result.stdout);
  return JSON.parse(result.stdout);
}

test("自有发行 CLI：rescue 显式开启才启用 Off 降档，关闭只撤救援", t => {
  const { home } = fixture(t);
  assert.deepEqual(
    (({ refusalRetry, refusalRetryEffort }) => ({ refusalRetry, refusalRetryEffort }))(readTuning(home)),
    { refusalRetry: false, refusalRetryEffort: "" },
  );
  const on = cli(home, "retry", "rescue", "on");
  assert.equal(on.ok, true);
  assert.equal(on.refusalRetry, true);
  assert.equal(on.refusalRetryEffort, "off");
  assert.equal(readTuning(home).refusalRetry, true);
  assert.equal(readTuning(home).refusalRetryEffort, "off");
  const status = cli(home, "retry");
  assert.equal(status.refusalRetryEffort, "off");
  assert.match(status.hint, /retry rescue on\|off/);
  const off = cli(home, "retry", "rescue", "off");
  assert.equal(off.refusalRetry, true);
  assert.equal(off.refusalRetryEffort, "inherit");
  assert.equal(readTuning(home).refusalRetryEffort, "");
});

test("自有发行 CLI：thinking 仅改临时 profile 的新会话默认档，可恢复 Max", t => {
  const { home, patch } = fixture(t);
  assert.equal(cli(home, "thinking").reasoningEffort, "max");
  assert.equal(cli(home, "thinking", "off").reasoningEffort, "off");
  assert.equal(readThinkingEffort(home), "off");
  assert.match(fs.readFileSync(patch, "utf8"), /reasoningEffort: "off"/);
  assert.equal(cli(home, "thinking", "high").reasoningEffort, "high");
  assert.equal(readThinkingEffort(home), "high");
  assert.equal(cli(home, "thinking", "max").reasoningEffort, "max");
  assert.equal(readThinkingEffort(home), "max");
  assert.throws(() => writeThinkingEffort("turbo", home), /off\|low\|high\|max/);
  assert.equal(readThinkingEffort(home), "max");
});

test("工具历史请求保持原档，纯文本重试才剥离工具并降档", () => {
  const original = { messages: [{ role: "user", content: "hello" }], tools: [{ name: "read" }], reasoningEffort: "max" };
  const retry = withTextOnlyRetry(original, "off");
  assert.notEqual(retry, original);
  assert.equal(retry.reasoningEffort, "off");
  assert.equal("tools" in retry, false);
  assert.equal(original.reasoningEffort, "max");
  assert.equal(original.tools.length, 1);
  for (const history of [
    { ...original, toolHistory: true },
    { ...original, messages: [{ role: "tool", content: "result" }] },
    { ...original, messages: [{ role: "assistant", content: [{ type: "tool-call", id: "1" }] }] },
  ]) assert.equal(withTextOnlyRetry(history, "off"), history);
  assert.equal(withTextOnlyRetry(original, ""), original);
});
