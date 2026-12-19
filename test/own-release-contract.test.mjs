// 自有发行契约：包身份、更新源、安装来源与真实前端源码保持一致。
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), "utf8");
const pkg = JSON.parse(read("package.json"));
const repo = "lwy521/dsh-purge-merged";

test("package metadata and installer links point at the owned repository", () => {
  assert.equal(pkg.name, "dsh-purge-merged");
  assert.equal(pkg.version, "1.8.18");
  assert.match(pkg.repository.url, new RegExp(repo + "\\.git$"));
  assert.match(pkg.homepage, new RegExp("github\\.com/" + repo));
  assert.equal(pkg.dsh.install.git, `https://github.com/${repo}.git`);
  assert.equal(
    pkg.dsh.install.tarball,
    `https://github.com/${repo}/releases/download/v${pkg.version}/dsh-purge-merged-${pkg.version}.tgz`,
  );
  assert.equal(pkg.dsh.compatibility.dshReleases["0.3.0-rc.4"], "compatible");
  assert.equal(pkg.bin["dsh-purge-merged"], "bin/community.js");
  assert.equal(pkg.dshGo.title.zh, "破甲状态");
  const index = read("lib", "index.js");
  assert.match(index, /registerDshGoPanel\(ctx, \{ updates \}\)/);
  assert.ok(fs.existsSync(path.join(root, "lib", "dsh-go-panel.js")));
});

test("runtime update code and legacy migration resolve only the owned release source", () => {
  const net = read("lib", "update-net.js");
  const community = read("lib", "community.js");
  assert.match(net, new RegExp(`SOURCE_REPO = "${repo}"`));
  assert.match(community, new RegExp(`REPOSITORY = "${repo}"`));
  assert.ok(community.includes("github\\.com\\/lwy521\\/dsh-purge-merged\\/releases"));
  assert.doesNotMatch(net, /kingcharleslzy-ai\/dsh-purge/);
});

test("frontend source registers real configuration entries only and the checked-in bundle is built from it", () => {
  const entry = read("packages", "purge-panel", "src", "entry.js");
  const client = read("client.js");
  assert.doesNotMatch(entry, /settings\.section|PurgeSectionCard/);
  assert.doesNotMatch(client, /settings\.section|PurgeSectionCard/);
  assert.match(entry, /plugins\.bundle\.config/);
  assert.match(entry, /plugins\.row\.config/);
  assert.ok(client.startsWith("// Generated from src/ by npm run build. Do not edit."));
  assert.match(client, /load\(\{id:"dsh-purge-merged",factory:/);
  assert.ok(client.includes("1.8.18"));
});

test("the host can resolve localized display metadata while technical identity stays stable", () => {
  assert.equal(pkg.exports["./locale/en.json"], "./locale/en.json");
  assert.equal(pkg.exports["./locale/zh.json"], "./locale/zh.json");
  const zh = JSON.parse(read("locale", "zh.json")).meta;
  const en = JSON.parse(read("locale", "en.json")).meta;
  assert.equal(zh.title, "破甲状态");
  assert.equal(en.title, "Purge");
  assert.ok(zh.description.length > 0 && en.description.length > 0);
  const entry = read("packages", "purge-panel", "src", "entry.js");
  assert.match(entry, /label:\s*"破甲状态"/);
  assert.match(read("packages", "purge-panel", "src", "components", "page.js"), /h\("h1",\s*null,\s*"破甲状态"\)/);
});
