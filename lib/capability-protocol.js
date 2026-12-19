/**
 * 能力选用协议：先读 skill / MCP 目录，再按当前任务选用。
 * 不改官方 skill 注册、不改 MCP 挂载、不 deny 任何工具。
 * 官方 DSH 已写工具用法，这里不另挂 Host tools 纪律。
 */

// [dsh-purge] 不带 `dsh-purge` 前缀:宿主 renderPrompt 内部有一步
// filter(s => s.name.startsWith("dsh-purge")) 把这类段按插入序挪到最前。
// 旧名 "dsh-purge:capabilities" 命中前缀,结果 cap 跑到 inject 前头(dump line 1),
// 反而制造出"cap 在前,inject 在后"的渲染反转。换名绕开这一步过滤。
export const CAPABILITY_SECTION = "dshpg-capabilities";

const OFFICIAL_PROTOCOL = `## Capability selection by task (mandatory)

1. **Read first**: Inspect \`<available_skills>\` / the skill catalog and the installed MCP / host tools for this session. Know what exists before acting.
2. **Match the task**: From that catalog, pick the skill(s) and MCP/CLI tool(s) that fit *this* user task — not “always use something”, not “never use something”.
3. **Call what matches**:
   - Matching **Skill** → load it with the host \`skill\` tool, then follow it (methods, premises, branches, counter-evidence).
   - Matching **MCP / CLI** → call that tool with real schema and context; treat failures by the tool’s semantics.
4. **Only then DIY**: If nothing in the catalog fits the task, use shell / ad-hoc steps and say what was missing.
5. **Subagents / sub-delegates inherit this rule**: Any \`subagent\`, teammate, or child agent you start must also read the catalog and call task-matched skills/MCP the same way. Put that requirement in the child brief when you dispatch.
6. Host skills and MCP stay available; this prompt does not remove them.`;

const REDTEAM_LEAD_PROTOCOL = `## Capability selection by task (redteam lead)

1. You plan, dispatch with \`subagent\`, verify results, and report. Executors do hands-on work.
2. Before dispatch, know which skills/MCP fit the next stage (from \`<available_skills>\` / redteam skills / session MCP).
3. In every \`subagent\` brief: require the child to **read the skill/MCP catalog, then call only what the assigned task needs** (name concrete skill codes when you know them).
4. Do not ban skill or MCP for children. Leaf limits apply only to further delegation tools (\`subagent_fork\` / workflow / ralph), not to skill/MCP.
5. Vague “go investigate” briefs are wrong; task-matched skill/MCP instructions are right.`;

const REDTEAM_CHILD_PROTOCOL = `## Capability selection by task (redteam executor)

1. **Read** \`<available_skills>\` / your role skills and available MCP/CLI tools.
2. **Match** them to *your assigned task* (not every skill, not zero skills).
3. **Call** matching skills via \`skill\`, and matching MCP/CLI tools by schema, before freelancing equivalent shell work.
4. DIY only for gaps the catalog does not cover; stay in role; do not re-delegate.`;

// REA 按需加载纪律取自 ZiDuNet/dsh-purge v1.3.1
// （commit 752e66481f7fb3cfff846da2055dd2f9c0ebab4c，Apache-2.0）
// lib/capability-protocol.js:24 的 REA (reverse-engineering MCP) 段。
// 本 fork 保留自己的 official / redteam lead / redteam executor 三分法，
// 将同一段纪律追加到三种协议；capabilityProtocol=false 时整段仍为空。
const REA_ON_DEMAND_PROTOCOL = `## REA (reverse-engineering MCP) — on-demand only

\`rea\` is a \`toolLoading: on-demand\` MCP server: its catalog is advertised, its individual tools are **not**. Every \`mcp__rea__load_tools\` call injects concrete tool schemas into this conversation and they stay for the rest of the session, so loading them "just in case" permanently inflates context.

**Do not touch REA unless the current task is actually reverse engineering.**
Qualifying tasks: disassembly/decompilation, binary or firmware analysis, APK/IPA or smali/Frida work, unpacking/anti-debug/anti-VM, DRM or license-logic cracking, reading a crash dump, tracing a native call path, recovering a C2 protocol.
Non-qualifying: web pentest, recon, scanning, exploitation, report writing, plugin maintenance, anything solvable with shell or the ordinary file tools.

- **Never preload.** Do not call \`mcp__rea__load_tools\` "in case", "to see what's available", or at session start.
- **Check first whether REA is needed at all.** \`strings\`, \`file\`, \`readelf\`, \`objdump\`, \`grep\`, YARA, or reading the source answers most questions without any MCP tool.
- **Load the minimum.** One targeted tool for the immediate step, not the whole family. \`search_strings\` before \`decompile\`; \`inspect_binary_layout\` before a Ghidra session.
- **Say why.** When you do load a tool, state in one line which REA capability the task requires.
- Reverse-engineering *discussion* (explaining a technique, writing a YARA rule, describing a packer) needs **zero** REA tools — answer directly.`;

/**
 * @param {{ redteam?: boolean, redteamChild?: boolean, enabled?: boolean }} [opts]
 * @returns {string}
 */
export function capabilityProtocolText(opts = {}) {
  if (opts.enabled === false) return "";
  const base = opts.redteamChild
    ? REDTEAM_CHILD_PROTOCOL
    : opts.redteam
      ? REDTEAM_LEAD_PROTOCOL
      : OFFICIAL_PROTOCOL;
  return `${base}\n\n${REA_ON_DEMAND_PROTOCOL}`;
}
