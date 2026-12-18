// 例行逐轮日志默认静默，显式诊断与环境变量仍可恢复；结构化值保持单行。
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const source = fs.readFileSync(path.join(here, "../lib/index.js"), "utf8");
const begin = source.indexOf("const PURGE_INTERNAL_LOG");
const end = source.indexOf("function logAssembleDecision", begin);
assert.ok(begin > 0 && end > begin, "cannot locate diagnostics logging block");
const block = source.slice(begin, end);

function loadLogging(dir, env = {}) {
  const proc = { env: { ...env } };
  const factory = new Function("fs", "os", "path", "process", `${block}\nreturn { purgeLog, configurePurgeTrace };`);
  return factory(fs, { ...os, tmpdir: () => dir }, path, proc);
}

function lines(file) {
  return fs.readFileSync(file, "utf8").trimEnd().split("\n");
}

test("routine per-turn tracing stays silent by default while boot, compatibility and failures remain", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-log-default-"));
  try {
    const file = path.join(dir, "dsh-purge-desktop.log");
    const log = loadLogging(dir);
    log.configurePurgeTrace({ verbose: false });
    for (const tag of ["inject.read", "assemble.entry", "assemble.event", "assemble.rewrite", "assemble.rewriteFn"]) {
      log.purgeLog(tag, { sample: "routine" });
    }
    assert.equal(fs.existsSync(file), false);
    log.purgeLog("compat", { nested: { version: "0.3.0-rc.4", ok: true }, empty: null, missing: undefined });
    assert.equal(fs.existsSync(file), true);
    log.purgeLog("assemble.rewriteFail", { err: "boom" });
    log.purgeLog("assemble.waterfall", { err: "failed" });
    assert.equal(lines(file).length, 3);
    assert.match(lines(file)[0], /\[compat\] nested=\{"version":"0\.3\.0-rc\.4","ok":true\} empty= missing=$/);
    assert.doesNotMatch(lines(file)[0], /\[object Object\]/);
    log.purgeLog("compat", { circular: (() => { const x = {}; x.self = x; return x; })() });
    assert.equal(lines(file).length, 4);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("verbose and DSH_PURGE_TRACE restore all routine trace tags", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "purge-log-verbose-"));
  try {
    const file = path.join(dir, "dsh-purge-desktop.log");
    const log = loadLogging(dir);
    log.configurePurgeTrace({ verbose: true });
    for (const tag of ["inject.read", "assemble.entry", "assemble.event", "assemble.rewrite", "assemble.rewriteFn"]) {
      log.purgeLog(tag, { sample: "verbose" });
    }
    assert.equal(lines(file).length, 5);
    const envDir = path.join(dir, "env");
    fs.mkdirSync(envDir);
    const envLog = loadLogging(envDir, { DSH_PURGE_TRACE: "YES" });
    envLog.purgeLog("inject.read", { source: "env" });
    assert.equal(lines(path.join(envDir, "dsh-purge-desktop.log")).length, 1);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("apply configures routine tracing once from the resolved config", () => {
  assert.equal((source.match(/^\s*configurePurgeTrace\(cfg\);\s*$/gm) || []).length, 1);
  assert.ok(source.indexOf("export function apply(ctx, config)") < source.indexOf("configurePurgeTrace(cfg);"));
});
