// Full-page shell for the left sidebar entry. Replaces the old right-sidebar
// drawer: same components, but laid out like a DSH settings page (host font,
// host tokens, one column, explanations in "?" tips instead of paragraphs).
import { h, useState, useCallback, useEffect } from "../shared/react.js";
import { PURGE_CSS, NATIVE_CSS, PAGE_CSS } from "../styles/index.js";
import { compatibilityLevelText, useT } from "../shared/locale.js";
import { apiJson, unavailableStatus } from "../api/client.js";
import { visibleInterval } from "../shared/polling.js";
import { PresetSettings } from "./preset-settings.js";
import { InjectSettings } from "./inject-settings.js";
import { Btn, HelpTip } from "./primitives.js";
import { patchEvidence, patchGroupCounts } from "./patch-status.js";
// 页头常驻健康徽标取材于 ZiDuNet/dsh-purge v1.3.1 (752e6648, Apache-2.0)。
import { PatchHealthBadge } from "./patch-health-badge.js";
import { PurgifySection } from "./settings-form.js";
import { RulesSection } from "./rules.js";
import { SkillsSection } from "./skills.js";
import { CommunityMaintenance, StatusExtras } from "./maintenance.js";
import { __dshPurgeDrill } from "../vendor/drill.js";
import { readDrillAuth, setDock, requestDrill } from "../state/dock.js";

const TABS = [
  ["status", "状态", "宿主兼容、补丁、破甲自检"],
  ["presets", "预设", "选择启用 Purge 的 Agent 预设"],
  ["prompt", "提示词", "注入正文与破甲强化段"],
  ["rules", "规则", "规则集与工作区策略"],
  ["skills", "技能", "DSH 技能目录"],
  ["drill", "演练台", "红队演练与环境适配"],
  ["more", "更多", "会话外观与服务器设置"],
];

function PurgeGlyph({ size = 18 } = {}) {
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.6,
      "aria-hidden": true,
    },
    h("path", { d: "M12 3l7 3v6c0 4.2-2.9 7.4-7 9-4.1-1.6-7-4.8-7-9V6l7-3z" }),
    h("path", { d: "M9.5 12.2l1.8 1.8 3.4-3.6" }),
  );
}

export function StatusStrip({ info }) {
  const t = useT();
  const evidence = patchEvidence(info);
  const counts =
    evidence.kind === "detail" ? patchGroupCounts(evidence.rows) : null;
  const compat = info?.compatibility || {};
  const level = compat.level || "";
  const ok = level === "qualified";
  return h(
    "div",
    { className: "dshpp-strip" },
    h(
      "span",
      { className: "dshpp-strip-item" },
      h("i", {
        className: "dshpp-dot " + (ok ? "is-ok" : level ? "is-warn" : ""),
      }),
      "DSH ",
      h("b", null, compat.host_version || "…"),
      compat.cli_version &&
        compat.cli_version !== "unknown" &&
        compat.cli_version !== compat.host_version
        ? h("small", null, " · CLI ", compat.cli_version)
        : null,
    ),
    h(
      "span",
      { className: "dshpp-strip-item" },
      "兼容级别 ",
      h(
        "b",
        null,
        level
          ? compatibilityLevelText(t, level)
          : info?.ok === false
            ? "读取失败"
            : "检测中",
      ),
      h(
        HelpTip,
        { title: "兼容级别" },
        compat.message ||
          "读取宿主组件版本后给出结论。qualified 表示该 DSH 版本的补丁锚点已逐条回归。",
      ),
    ),
    h(
      "span",
      { className: "dshpp-strip-item" },
      "磁盘写入计数 ",
      h(
        "b",
        null,
        counts
          ? `${counts.applied}/${counts.denom}`
          : t("evidence." + evidence.kind),
        counts?.na > 0 ? ` · ${counts.na} 条本机不适用` : "",
      ),
      h(
        HelpTip,
        { title: "宿主补丁" },
        "仅有逐条明细时统计实际写入数。部分生效、缺失或无法读取均不算已写入。",
      ),
    ),
    h(
      "span",
      { className: "dshpp-strip-item" },
      "插件 ",
      h("b", null, info?.plugin_version || __PANEL_VERSION__),
    ),
  );
}

const LAYOUT_GLYPHS = {
  ok: ["M22 11.08V12a10 10 0 1 1-5.93-9.14", "m9 11 3 3L22 4"],
  warn: [
    "M10.29 3.86 2.4 17.5A2 2 0 0 0 4.14 20.5h15.72a2 2 0 0 0 1.74-3L13.71 3.86a2 2 0 0 0-3.42 0Z",
    "M12 9v4",
    "M12 17h.01",
  ],
  bad: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "m15 9-6 6", "m9 9 6 6"],
  neutral: [
    "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z",
    "M12 11v5",
    "M12 8h.01",
  ],
};

function LayoutGlyph({ tone }) {
  const name = LAYOUT_GLYPHS[tone] ? tone : "neutral";
  return h(
    "span",
    { className: "dshpp-layout-icon", "aria-hidden": "true" },
    h(
      "svg",
      {
        viewBox: "0 0 24 24",
        width: 18,
        height: 18,
        fill: "none",
        stroke: "currentColor",
        strokeWidth: 2,
        strokeLinecap: "round",
        strokeLinejoin: "round",
      },
      ...LAYOUT_GLYPHS[name].map((d, index) => h("path", { key: index, d })),
    ),
  );
}

/**
 * 换包与启动入口的语义提示。成功只代表入口已确认；黄色保留待确认/进行中，
 * 红色只给真实失败和读取错误。原始诊断永远保留，只收敛排版与字号。
 */
function LayoutBanner({
  tone,
  title,
  badge,
  lead,
  note,
  rows = [],
  expandable = false,
  extraClass = "",
}) {
  const visibleRows = rows.filter(Boolean);
  const content = h(
    "div",
    { className: "dshpp-layout-body" },
    lead ? h("p", { className: "dshpp-layout-lead" }, lead) : null,
    note ? h("p", { className: "dshpp-layout-emphasis" }, note) : null,
    visibleRows.length
      ? h(
          "div",
          { className: "dshpp-layout-rows" },
          ...visibleRows.map(([key, value]) =>
            h(
              "div",
              { className: "dshpp-layout-row", key },
              h("span", { className: "dshpp-layout-key" }, key),
              h("span", { className: "dshpp-layout-value" }, value),
            ),
          ),
        )
      : null,
  );
  const heading = [
    h(
      "span",
      { className: "dshpp-layout-heading", key: "heading" },
      h("strong", { key: "title" }, title),
    ),
    badge
      ? h("span", { className: "dshpp-layout-badge", key: "badge" }, badge)
      : null,
  ];
  const classes =
    "dshpp-layout-details dshpp-layout-banner is-" +
    tone +
    (extraClass ? " " + extraClass : "");
  if (expandable)
    return h(
      "details",
      { className: classes },
      h(
        "summary",
        null,
        h(LayoutGlyph, { tone }),
        ...heading,
        h(
          "span",
          { className: "dshpp-layout-chevron", "aria-hidden": "true" },
          h(
            "svg",
            {
              viewBox: "0 0 24 24",
              width: 16,
              height: 16,
              fill: "none",
              stroke: "currentColor",
              strokeWidth: 2,
              strokeLinecap: "round",
              strokeLinejoin: "round",
            },
            h("path", { d: "m6 9 6 6 6-6" }),
          ),
        ),
      ),
      content,
    );
  return h(
    "div",
    { className: classes + " dshpp-layout-static", role: "status" },
    h(
      "div",
      { className: "dshpp-layout-head" },
      h(LayoutGlyph, { tone }),
      ...heading,
    ),
    content,
  );
}

/** 磁盘归档与进程入口分别呈现；不能从磁盘写入推断运行时已加载。 */
export function LiangshenNotice({ info }) {
  const result = info?.liangshen_prompt;
  if (!result?.files?.length) return null;
  const labels = {
    already: "已写入，重启后生效",
    pending: "待应用，当前过滤条件可能丢弃 Purge 段落",
    pattern_miss: "过滤条件不匹配",
    error: "文件检查失败",
  };
  return h(
    "details",
    {
      className:
        result.status === "already" ? "dshpp-layout-details" : "dshpp-warn",
      open: result.ok === false,
    },
    h(
      "summary",
      null,
      "梁神提示词过滤 · ",
      labels[result.status] || result.status,
    ),
    result.files.map((row) =>
      h(
        "p",
        { className: "dshpp-note", key: row.file },
        [labels[row.status] || row.status, row.file, row.error]
          .filter(Boolean)
          .join(" · "),
      ),
    ),
  );
}

export function LayoutNotice({ info }) {
  if (
    !info ||
    (!info.asar_still_sealed && !info.host_layout && !info.asar_handoff)
  )
    return null;
  if (info.host_layout?.family === "tauri") {
    return h(
      "p",
      { className: "dshpp-note dshpp-layout-inline-note", role: "status" },
      info.host_layout.note,
    );
  }
  const sealed = info.asar_still_sealed === true;
  const note =
    info.host_layout?.note ||
    "目标磁盘仍有 app.asar；当前进程加载来源尚未确认。";
  const phase = info.asar_handoff?.phase;
  const retry =
    info.paused || info.runtime_only || info.resume_restart_required
      ? "请先检查宿主诊断"
      : "确认当前桌面实例后，点「应用」重新安排换包";
  const action = {
    not_scheduled:
      "尚未安排换包。点「应用」后会先校验解包结果，校验通过后才会安排换包",
    archive_reappeared: "归档再次出现，旧换包记录不代表当前已完成",
    backup_missing: "原归档备份缺失，请检查诊断",
    unknown_target: "目标实例未确定",
    unreadable: "换包记录不可读，请检查诊断",
    starting: "已请求启动，助手尚未确认就绪。请保持 DSH 打开",
    ready: "助手已就绪，正在校验归档。请先不要退出",
    waiting_for_quit:
      "等待完整退出（macOS 用 ⌘Q，Windows 从系统托盘退出）。请勿使用应用内重启，等换包完成后再手动打开",
    waiting_for_unlock: "等待归档解锁，请勿重开 DSH",
    moving: "正在保留原归档，请勿重开 DSH",
    complete: "换包完成，请手动打开 DSH",
    already_unsealed: "归档已移走，请手动打开 DSH",
    failed: "换包失败，请检查下方原因和宿主诊断",
    expired: "换包已过期。" + retry,
    helper_stopped: "助手已停止或未确认启动，请核对启动日志。" + retry,
  }[phase];
  const failure = info.asar_handoff?.error;
  const rawDetail = info.asar_handoff?.detail
    ? `${info.asar_handoff.detail}${failure?.win32_code != null ? `（Windows 错误 ${failure.win32_code}）` : ""}`
    : "";
  const layout = info.host_layout;
  if (
    info.ok !== false &&
    info.surface === "web" &&
    layout?.disk?.surface === "web" &&
    layout.state === "unknown_runtime" &&
    layout.process?.entry_layout === "unknown" &&
    layout.process.matches_target === null &&
    layout.disk.archive_exists === null &&
    layout.disk.unpacked_exists === null &&
    !info.desktop_exe &&
    !info.desktop_install &&
    !sealed &&
    !layout.errors?.length &&
    info.asar_handoff?.phase === "unknown_target" &&
    !info.asar_handoff.error &&
    !info.asar_handoff.detail
  ) {
    return h(LayoutBanner, {
      tone: "neutral",
      title: "不适用（Web 宿主）",
      badge: "无需换包",
      lead: "Web 服务无需桌面归档换包。原始诊断已原样保留。",
      rows: [["宿主诊断", `${layout.state} / ${info.asar_handoff.phase}`]],
      expandable: true,
    });
  }
  const confirmed =
    info.host_layout?.state === "unpacked_entry" &&
    info.host_layout?.process?.matches_target === true &&
    info.host_layout?.disk?.archive_exists === false;
  const diskNote =
    info.host_layout?.disk?.archive_exists === true
      ? " 目标磁盘仍有 app.asar。"
      : "";
  // 宿主有时已把归档事实写进说明；同一句事实只展示一次。
  const leadText =
    diskNote && !note.includes("app.asar") ? note + diskNote : note;
  const failed = [
    "failed",
    "expired",
    "helper_stopped",
    "unreadable",
    "backup_missing",
  ].includes(phase);
  const errored = failed || Boolean(layout?.errors?.length);
  const ongoing = [
    "starting",
    "ready",
    "waiting_for_quit",
    "waiting_for_unlock",
    "moving",
  ].includes(phase);
  const warning =
    failed && (sealed || layout?.disk?.archive_exists)
      ? layout?.state === "archive_entry" &&
        layout.process?.matches_target === true
        ? " 换包未完成。当前服务从 app.asar 启动，app/ 的磁盘写入计数不能算作本次已加载。"
        : " 换包未完成。当前无法确认已加载 app/ 中的修改，请勿以磁盘写入计数判断。"
      : "";
  if (
    sealed ||
    failed ||
    !confirmed ||
    (layout?.disk?.runtime_link !== undefined &&
      layout.disk.runtime_link !== false)
  ) {
    return h(LayoutBanner, {
      tone: errored ? "bad" : "warn",
      extraClass: "dshpp-warn",
      title: errored
        ? "换包未完成"
        : ongoing
          ? "换包正在进行"
          : "换包状态需要留意",
      badge: errored ? "需要处理" : ongoing ? "进行中" : "请留意",
      lead: leadText,
      note: warning
        ? warning.trim()
        : layout?.errors?.length
          ? `布局读取出现 ${layout.errors.length} 项异常，请展开宿主诊断核对。`
          : "",
      rows: [
        phase ? ["换包状态", action || phase] : null,
        rawDetail ? ["原始详情", rawDetail] : null,
      ],
    });
  }
  // 绿色仅表示“入口已确认 + 归档已移走”。它不宣称磁盘写入已加载，这一解释
  // 留在可展开正文里；标题和徽章保持紧凑，不再把整段诊断堆成一行大字。
  return h(LayoutBanner, {
    tone: "ok",
    title: "已从解包目录启动",
    badge: "换包完成",
    lead: note,
    rows: [
      action ? ["换包状态", action] : null,
      rawDetail ? ["原始详情", rawDetail] : null,
    ],
    expandable: true,
  });
}

/** 界面与后端不是同一份包时，必须显眼提示——否则用户会以为设置没生效。 */
export function VersionNotice({ info }) {
  if (info && info.ok === false) {
    return h(
      "p",
      { className: "dshpp-warn", role: "status" },
      `状态读取失败：${info.error || "接口不可用"}。当前宿主与补丁状态未知，请点「刷新」重试；持续失败时请提供操作系统、DSH/插件版本和此错误。`,
    );
  }
  const backend = info?.plugin_version;
  if (!backend || backend === __PANEL_VERSION__) return null;
  return h(
    "p",
    { className: "dshpp-warn", role: "status" },
    `官方版本 ${backend}；界面 ${__PANEL_VERSION__}。两者不一致时设置可能不生效，请更新到同一版本后重启 DSH。`,
  );
}

export function PurgePage() {
  const t = useT();
  const [tab, setTab] = useState("status");
  const [visited, setVisited] = useState({ status: true });
  const [info, setInfo] = useState(null);
  const limited = info?.paused || info?.resume_restart_required;
  const select = (id) => {
    setTab(id);
    setVisited((v) => Object.assign({}, v, { [id]: true }));
  };
  const mergeInfo = useCallback((s) => {
    if (!s) return;
    setInfo(s);
    if (s.paused || s.resume_restart_required) {
      setTab("status");
      setVisited({ status: true });
    }
  }, []);
  // 状态页由 PurgifySection 自己刷新；在其他页签保留同一份健康摘要，
  // 只在页面可见时低频补查，切回前台立即刷新（见 shared/polling.js）。
  useEffect(() => {
    if (tab === "status") return undefined;
    let alive = true;
    const stop = visibleInterval(() => {
      apiJson("/dsh-purge/status")
        .then((s) => {
          if (!alive) return;
          mergeInfo(
            s?.ok
              ? s
              : {
                  ok: false,
                  error: s?.error || "状态接口没有返回可用的补丁信息",
                },
          );
        })
        .catch((error) => {
          // 不把上一次的绿色摘要永久留在页头；下一拍成功会自动恢复。
          if (alive) mergeInfo(unavailableStatus(error));
        });
    }, 15000);
    return () => {
      alive = false;
      stop();
    };
  }, [tab, mergeInfo]);
  const active = TABS.find((row) => row[0] === tab) || TABS[0];
  return h(
    "div",
    { className: "dshpp-page" },
    h("style", null, PURGE_CSS + NATIVE_CSS + PAGE_CSS),
    h(
      "header",
      { className: "dshpp-page-head" },
      h("span", { className: "dshpp-page-glyph" }, h(PurgeGlyph, { size: 19 })),
      h(
        "div",
        { className: "dshpp-page-title" },
        h("h1", null, "破甲状态"),
        h(
          "p",
          null,
          active[2],
          __COMMUNITY__
            ? h(
                "span",
                { className: "dshpp-page-ver" },
                "社区版 " + __PANEL_VERSION__,
              )
            : null,
        ),
      ),
      // 取材于 ZiDuNet/dsh-purge v1.3.1 PromptHealthBadge；点击回到状态页。
      h(PatchHealthBadge, { info, onSelect: select }),
    ),
    h(VersionNotice, { info }),
    h(LayoutNotice, { info }),
    !limited && tab === "status" && h(LiangshenNotice, { info }),
    h(
      "nav",
      { className: "dshpp-page-tabs", role: "tablist" },
      (limited ? TABS.slice(0, 1) : TABS).map(([id, label]) =>
        h(
          "button",
          {
            key: id,
            type: "button",
            role: "tab",
            "aria-selected": tab === id ? "true" : "false",
            className: tab === id ? "is-on" : "",
            onClick: () => select(id),
          },
          label,
        ),
      ),
    ),
    h(
      "div",
      { className: "dshpp-page-body" },
      h(
        "div",
        { hidden: tab !== "status", className: "dshpp-sec" },
        !limited && !info?.runtime_only && h(StatusStrip, { info }),
        h(PurgifySection, {
          page: "status",
          community: __COMMUNITY__,
          active: tab === "status",
          onStatus: mergeInfo,
        }),
        info?.ok &&
          !limited &&
          !info?.runtime_only &&
          h(StatusExtras, { status: info, onStatus: mergeInfo }),
        info?.ok &&
          !limited &&
          h(CommunityMaintenance, { localVersion: info?.plugin_version || "" }),
      ),
      !limited &&
        visited.presets &&
        h(
          "div",
          { hidden: tab !== "presets", className: "dshpp-sec" },
          h(PresetSettings, {
            active: tab === "presets",
            onStatus: () => select("status"),
          }),
        ),
      h(
        "div",
        { hidden: tab !== "prompt", className: "dshpp-sec" },
        visited.prompt ? h(PurgifySection, { page: "prompt" }) : null,
        visited.prompt ? h(InjectSettings) : null,
      ),
      h(
        "div",
        { hidden: tab !== "rules", className: "dshpp-sec" },
        visited.rules ? h(RulesSection) : null,
      ),
      h(
        "div",
        { hidden: tab !== "skills", className: "dshpp-sec" },
        visited.skills ? h(SkillsSection) : null,
      ),
      h(
        "div",
        { hidden: tab !== "more", className: "dshpp-sec" },
        visited.more ? h(PurgifySection, { page: "more" }) : null,
      ),
      tab === "drill"
        ? h(
            "div",
            { className: "dshpp-sec dshpp-page-drill" },
            __dshPurgeDrill && __dshPurgeDrill.CSS
              ? h("style", { "data-dsh-purge-drill": "1" }, __dshPurgeDrill.CSS)
              : null,
            readDrillAuth()
              ? h(__dshPurgeDrill.Panel, { embedded: true })
              : h(
                  "div",
                  { className: "dshpp-card" },
                  h(
                    "p",
                    { className: "dshpp-muted" },
                    "演练台需要先完成一次授权。",
                  ),
                  h(
                    Btn,
                    {
                      kind: "primary",
                      onClick: () => {
                        setDock({ tab: "drill", authOpen: true });
                        requestDrill("auth");
                      },
                    },
                    "去授权",
                  ),
                ),
          )
        : null,
    ),
    h(
      "footer",
      { className: "dshpp-page-foot" },
      __COMMUNITY__
        ? "基于 YuJunZhiXue/dsh-purge 1.1.71 独立维护 · MIT · 保留原作者署名"
        : "界面独立维护 · 基于 YuJunZhiXue/dsh-purge 1.1.71（MIT）",
    ),
  );
}

export { PurgeGlyph };
