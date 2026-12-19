import { test } from "node:test";
import assert from "node:assert/strict";
import {
  CAPABILITY_SECTION,
  capabilityProtocolText,
} from "../lib/capability-protocol.js";

// REA 规则取自 ZiDuNet/dsh-purge v1.3.1 (752e6648, Apache-2.0)。
test("REA 按需规则跟随 capabilityProtocol，并保留本 fork 三种角色的原协议", () => {
  const original = {
    official: "## Capability selection by task (mandatory)",
    lead: "## Capability selection by task (redteam lead)",
    child: "## Capability selection by task (redteam executor)",
  };
  for (const [role, opts] of [
    ["official", {}],
    ["lead", { redteam: true }],
    ["child", { redteamChild: true }],
  ]) {
    const text = capabilityProtocolText(opts);
    assert.ok(text.startsWith(original[role]), role + " 原协议必须保留在开头");
    assert.equal(
      (
        text.match(/^## REA \(reverse-engineering MCP\) — on-demand only$/gm) ||
        []
      ).length,
      1,
    );
    assert.match(text, /Never preload/);
    assert.match(text, /Check first whether REA is needed at all/);
    assert.match(text, /Load the minimum/);
    assert.match(text, /Say why/);
    assert.match(text, /needs \*\*zero\*\* REA tools/);
    assert.match(text, /Non-qualifying: web pentest, recon, scanning/);
  }
  assert.equal(capabilityProtocolText({ enabled: false }), "");
  assert.equal(capabilityProtocolText({ enabled: false, redteam: true }), "");
  assert.match(
    capabilityProtocolText({ enabled: false, redteamChild: true }),
    /^$/,
  );
  assert.equal(CAPABILITY_SECTION, "dshpg-capabilities");
});

test("REA 规则只增补纪律，不擅自修改本地原有角色路由", () => {
  const lead = capabilityProtocolText({ redteam: true });
  assert.match(lead, /Executors do hands-on work/);
  assert.match(lead, /Do not ban skill or MCP for children/);
  const child = capabilityProtocolText({ redteamChild: true });
  assert.match(child, /stay in role; do not re-delegate/);
  assert.doesNotMatch(child, /redteam lead/);
  // REA 仅是提示词纪律，不改 MCP 挂载、工具注册或凭据配置。
  assert.doesNotMatch(
    lead + child,
    /\/dsh-purge\/|\/mcp\/|toolLoading:\s*["']off/,
  );
});
