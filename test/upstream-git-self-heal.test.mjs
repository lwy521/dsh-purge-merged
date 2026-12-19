import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import {
  COPY_NAMES,
  gitHead,
  gitRepairMissingTracked,
  gitResetTo,
  gitTrackedDirty,
} from "../lib/update-install.js";
import { applyUpdate } from "../lib/update.js";

// 缺失已跟踪文件的自愈条件取自 realMisakaMikoto/dsh-purge v1.2.6
// (be779583, MIT) lib/update-transaction.js:325–352；作用域适配本地 COPY_NAMES。
const git = (dir, ...args) =>
  execFileSync("git", ["-C", dir, ...args], {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  }).trim();
const write = (root, rel, text) => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
};
function fixture(t) {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), "purge-git-self-heal-"));
  const remote = path.join(base, "origin.git");
  const local = path.join(base, "work");
  fs.mkdirSync(remote);
  fs.mkdirSync(local);
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  git(remote, "init", "--bare", "-q");
  git(local, "init", "-q");
  git(local, "config", "user.name", "Purge Fixture");
  git(local, "config", "user.email", "purge-fixture@example.invalid");
  git(local, "config", "core.autocrlf", "false");
  write(local, "lib/a.js", "export const value = 'v1';\n");
  write(local, "lib/nested/b.js", "export const nested = true;\n");
  write(local, "client.js", "// client v1\n");
  write(local, "packages/dev-only.js", "// outside updater COPY_NAMES\n");
  git(local, "add", "-A");
  git(local, "commit", "-q", "-m", "v1");
  git(local, "remote", "add", "origin", remote);
  git(local, "push", "-q", "-u", "origin", "HEAD:refs/heads/master");
  return { base, remote, local };
}
function publishV2(fx) {
  const updater = path.join(fx.base, "updater");
  execFileSync("git", ["clone", "-q", fx.remote, updater], {
    stdio: "ignore",
    windowsHide: true,
  });
  git(updater, "config", "user.name", "Purge Fixture");
  git(updater, "config", "user.email", "purge-fixture@example.invalid");
  git(updater, "config", "core.autocrlf", "false");
  write(updater, "lib/a.js", "export const value = 'v2';\n");
  git(updater, "add", "lib/a.js");
  git(updater, "commit", "-q", "-m", "v2");
  git(updater, "push", "-q", "origin", "HEAD:refs/heads/master");
  return git(updater, "rev-parse", "HEAD");
}

test("纯缺失的已跟踪文件从 HEAD 恢复，再执行非强制更新可推进到 origin", (t) => {
  const fx = fixture(t);
  const v2 = publishV2(fx);
  assert.equal(gitTrackedDirty(fx.local), false);
  fs.rmSync(path.join(fx.local, "lib/a.js"));
  fs.rmSync(path.join(fx.local, "lib/nested"), { recursive: true });
  assert.equal(gitTrackedDirty(fx.local), true, "只读探测仍保守报告 dirty");
  const repaired = gitRepairMissingTracked(fx.local);
  assert.equal(repaired.restored, true);
  assert.deepEqual([...repaired.paths].sort(), ["lib/a.js", "lib/nested/b.js"]);
  assert.equal(
    fs.readFileSync(path.join(fx.local, "lib/nested/b.js"), "utf8"),
    "export const nested = true;\n",
  );
  assert.equal(gitTrackedDirty(fx.local), false);
  gitResetTo(fx.local, "master", { force: false });
  assert.equal(gitHead(fx.local), v2);
  assert.equal(
    fs.readFileSync(path.join(fx.local, "lib/a.js"), "utf8"),
    "export const value = 'v2';\n",
  );
});

test("缺失文件混入真实修改时不恢复、不覆盖，并保留原来的阻止语义", (t) => {
  const fx = fixture(t);
  fs.rmSync(path.join(fx.local, "lib/a.js"));
  fs.writeFileSync(path.join(fx.local, "client.js"), "// local real edit\n");
  const before = gitHead(fx.local);
  const result = gitRepairMissingTracked(fx.local);
  assert.equal(result.restored, false);
  assert.equal(result.reason, "mixed");
  assert.equal(fs.existsSync(path.join(fx.local, "lib/a.js")), false);
  assert.equal(
    fs.readFileSync(path.join(fx.local, "client.js"), "utf8"),
    "// local real edit\n",
  );
  assert.throws(
    () => gitResetTo(fx.local, "master", { force: false }),
    /未提交改动/,
  );
  assert.equal(gitHead(fx.local), before);
  assert.equal(
    fs.readFileSync(path.join(fx.local, "client.js"), "utf8"),
    "// local real edit\n",
  );
});

test("适配本地更新范围：只恢复 COPY_NAMES 内的缺失；未跟踪运行文件与开发树改动不误伤", (t) => {
  const fx = fixture(t);
  fs.rmSync(path.join(fx.local, "lib/a.js"));
  write(fx.local, "lib/generated-runtime.cache", "runtime-generated\n");
  write(fx.local, "packages/dev-only.js", "// edited developer file\n");
  const result = gitRepairMissingTracked(fx.local);
  assert.equal(result.restored, true);
  assert.deepEqual(result.paths, ["lib/a.js"]);
  assert.equal(
    fs.readFileSync(path.join(fx.local, "lib/generated-runtime.cache"), "utf8"),
    "runtime-generated\n",
  );
  assert.equal(
    fs.readFileSync(path.join(fx.local, "packages/dev-only.js"), "utf8"),
    "// edited developer file\n",
  );
  assert.equal(gitTrackedDirty(fx.local), true, "范围外开发改动仍须阻止重置");
  assert.throws(
    () => gitResetTo(fx.local, "master", { force: false }),
    /未提交改动/,
  );
  assert.equal(
    fs.readFileSync(path.join(fx.local, "packages/dev-only.js"), "utf8"),
    "// edited developer file\n",
  );
  assert.equal(
    fs.readFileSync(path.join(fx.local, "lib/a.js"), "utf8"),
    "export const value = 'v1';\n",
  );
});

test("干净仓库与纯内容修改不做写入", (t) => {
  const fx = fixture(t);
  assert.deepEqual(gitRepairMissingTracked(fx.local), {
    restored: false,
    reason: "clean",
    paths: [],
  });
  fs.writeFileSync(path.join(fx.local, "client.js"), "// modified content\n");
  const mixed = gitRepairMissingTracked(fx.local);
  assert.equal(mixed.restored, false);
  assert.equal(mixed.reason, "mixed");
  assert.equal(
    fs.readFileSync(path.join(fx.local, "client.js"), "utf8"),
    "// modified content\n",
  );
});

test("更新范围固定为 13 个单段相对名，路径外与非检出目录一律不参与", (t) => {
  const fx = fixture(t);
  // 范围为空时 `git diff -- ` 会退化成整仓 diff，开发树差异就会被误算进更新判定。
  assert.deepEqual(gitRepairMissingTracked(path.join(fx.base, "missing-dir")), {
    restored: false,
    reason: "not-git",
    paths: [],
  });
  assert.deepEqual(COPY_NAMES, [
    "lib",
    "bin",
    "docs",
    "presets",
    "skills",
    "client.js",
    "cordis.patch.yml",
    "screenshots.json",
    "package.json",
    "README.md",
    "README.zh-CN.md",
    "LICENSE",
    "NOTICE.md",
  ]);
  for (const name of COPY_NAMES) {
    assert.doesNotMatch(
      name,
      /[\\/]|^\.{1,2}$/,
      "更新范围必须是单段相对名：" + name,
    );
  }
});

test("暂存修改后工作树缺失时拒绝自愈，保留暂存内容且不重建文件", (t) => {
  const fx = fixture(t);
  write(fx.local, "lib/a.js", "// staged local work\n");
  git(fx.local, "add", "lib/a.js");
  fs.rmSync(path.join(fx.local, "lib/a.js"));
  const result = gitRepairMissingTracked(fx.local);
  assert.equal(result.restored, false);
  assert.equal(result.reason, "staged");
  assert.deepEqual(result.paths, ["lib/a.js"]);
  assert.equal(git(fx.local, "show", ":lib/a.js"), "// staged local work");
  assert.equal(fs.existsSync(path.join(fx.local, "lib/a.js")), false);
  assert.match(git(fx.local, "status", "--porcelain"), /^MD lib\/a\.js$/m);
});

test("已暂存的删除不会被自愈恢复，暂存区仍保留删除意图", (t) => {
  const fx = fixture(t);
  git(fx.local, "rm", "-q", "lib/a.js");
  const result = gitRepairMissingTracked(fx.local);
  assert.equal(result.restored, false);
  assert.equal(result.reason, "staged");
  assert.deepEqual(result.paths, ["lib/a.js"]);
  assert.equal(fs.existsSync(path.join(fx.local, "lib/a.js")), false);
  assert.equal(
    git(fx.local, "diff", "--cached", "--name-status", "HEAD"),
    "D\tlib/a.js",
  );
});

for (const [name, arrange, verify] of [
  [
    "纯缺失",
    (local) => fs.rmSync(path.join(local, "lib/a.js")),
    (local) => {
      assert.equal(
        fs.readFileSync(path.join(local, "lib/a.js"), "utf8"),
        "export const value = 'v2';\n",
      );
    },
  ],
  [
    "混入本地修改",
    (local) => {
      fs.rmSync(path.join(local, "lib/a.js"));
      fs.writeFileSync(
        path.join(local, "client.js"),
        "// local edit during update\n",
      );
    },
    (local) => {
      assert.equal(fs.existsSync(path.join(local, "lib/a.js")), false);
      assert.equal(
        fs.readFileSync(path.join(local, "client.js"), "utf8"),
        "// local edit during update\n",
      );
    },
  ],
  [
    "范围外未暂存开发修改",
    (local) => {
      write(
        local,
        "packages/dev-only.js",
        "// precious unstaged developer work\n",
      );
    },
    (local) => {
      assert.equal(
        fs.readFileSync(path.join(local, "packages/dev-only.js"), "utf8"),
        "// precious unstaged developer work\n",
      );
    },
  ],
  [
    "范围外已暂存开发修改",
    (local) => {
      write(
        local,
        "packages/dev-only.js",
        "// precious staged developer work\n",
      );
      git(local, "add", "packages/dev-only.js");
    },
    (local) => {
      assert.equal(
        fs.readFileSync(path.join(local, "packages/dev-only.js"), "utf8"),
        "// precious staged developer work\n",
      );
      assert.equal(
        git(local, "show", ":packages/dev-only.js"),
        "// precious staged developer work",
      );
    },
  ],
]) {
  test(`显式 git jobs 入口默认非强制：${name}`, async (t) => {
    const fx = fixture(t);
    const home = path.join(fx.base, "home");
    fs.mkdirSync(home);
    const v2 = publishV2(fx);
    const before = gitHead(fx.local);
    arrange(fx.local);
    const oldHome = process.env.DSH_HOME;
    process.env.DSH_HOME = home;
    try {
      const jobs = [
        {
          kind: "git",
          dir: fx.local,
          profile: "fixture",
          package: "dsh-purge",
        },
      ];
      if (name === "纯缺失") {
        const result = await applyUpdate(jobs, {
          ref: "master",
          channel: "beta",
        });
        assert.equal(result.ok, true);
        assert.equal(result.applied, true);
        assert.equal(gitHead(fx.local), v2);
        assert.equal(gitTrackedDirty(fx.local), false);
      } else {
        await assert.rejects(
          applyUpdate(jobs, { ref: "master", channel: "beta" }),
          /未提交改动，未覆盖/,
        );
        assert.equal(gitHead(fx.local), before);
        assert.equal(gitTrackedDirty(fx.local), true);
      }
      verify(fx.local);
      assert.equal(
        fs.existsSync(path.join(home, "dsh-purge", "backups")),
        true,
      );
    } finally {
      if (oldHome === undefined) delete process.env.DSH_HOME;
      else process.env.DSH_HOME = oldHome;
    }
  });
}
