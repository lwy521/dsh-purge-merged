/**
 * 面板页头常驻补丁健康徽标。
 *
 * 功能取材于 ZiDuNet/dsh-purge v1.3.1
 * （commit 752e66481f7fb3cfff846da2055dd2f9c0ebab4c，Apache-2.0）
 * client.js:9028–9066 的 PromptHealthBadge（挂载于 9261）。
 * 本 fork 的改写：复用面板已有的 /dsh-purge/status 数据，不另建后台接口；
 * 不因“磁盘写满”就直接宣称绿色生效，必须同时有当前进程 loaded_observed
 * 与 qualified 宿主证据；其余情况用黄色待核对，避免原版口径里的假绿。
 */
import { h } from "../shared/react.js";
import { patchEvidence, patchGroupCounts } from "./patch-status.js";

/**
 * @param {object|null|undefined} info /dsh-purge/status 响应或占用极小的不可用占位。
 * @returns {{tone: "loading"|"ok"|"warn"|"bad"|"muted"|"unknown", label: string, count: string, detail: string}}
 */
export function patchHealthBadgeModel(info) {
  if (!info) {
    return {
      tone: "loading",
      label: "正在检测补丁",
      count: "",
      detail: "正在读取宿主、补丁与当前进程的加载证据。",
    };
  }
  if (info.ok === false) {
    return {
      tone: "bad",
      label: "状态读取失败",
      count: "",
      detail: `未能读取补丁状态：${info.error || "接口不可用"}。点开状态页刷新并查看诊断。`,
    };
  }
  if (info.paused) {
    return {
      tone: "muted",
      label: "Purge 已暂停",
      count: "",
      detail:
        "当前已暂停 Purge 的宿主补丁与会话功能，恢复并完成所需重启后再看补丁健康。",
    };
  }
  if (info.resume_restart_required) {
    return {
      tone: "warn",
      label: "等待重启恢复",
      count: "",
      detail: "已退出暂停，但恢复 Purge 需要完成重启；当前不把旧补丁计为生效。",
    };
  }
  if (info.runtime_only) {
    return {
      tone: "muted",
      label: "仅运行时模式",
      count: "",
      detail: "当前只启用运行时提示词与界面功能，不修改或统计宿主补丁。",
    };
  }
  const evidence = patchEvidence(info);
  const counts =
    evidence.kind === "detail" ? patchGroupCounts(evidence.rows) : null;
  const effective = counts?.denom || 0;
  const count = effective > 0 ? `${counts.applied}/${effective}` : "";
  // 丢失和版本不一致是独立的故障证据，不依赖当前能否定位宿主或数出分母。
  // 先于宿主/明细/待处理分支，避免它们被中性提示或黄色覆盖。
  if (info.patches_lost === true) {
    return {
      tone: "bad",
      label: "补丁已丢失",
      count,
      detail: `宿主更新后原补丁疑似失效，${count ? `当前仅记录 ${count} 条写入；` : ""}请到状态页重新应用并重启。`,
    };
  }
  const runtimeEvidence = info.runtime_evidence?.host_patches;
  const runtime = runtimeEvidence?.state || "";
  if (runtime === "version_mismatch") {
    return {
      tone: "bad",
      label: "运行版本不一致",
      count,
      detail:
        runtimeEvidence?.note ||
        (count
          ? `磁盘补丁为 ${count}，但磁盘应用记录与当前加载的插件版本不一致，不能当作已加载。`
          : "磁盘应用记录与当前加载的插件版本不一致，不能当作已加载；请到状态页核对运行版本。"),
    };
  }
  // 没定位到宿主时，后端可能省略 missing_ai_base，只返回空的 ai_base。
  // 给出明确的“尚未定位”，不要退化成含糊的“明细不足”。
  if (!info.ai_base) {
    return {
      tone: "unknown",
      label: "尚未定位宿主",
      count: "",
      detail:
        info.missing_ai_base ||
        "尚未定位可写入的宿主目录；请到状态页查看布局与兼容诊断。",
    };
  }
  if (evidence.kind !== "detail") {
    return {
      tone: "unknown",
      label: "补丁明细不足",
      count: "",
      detail: "状态里没有可核对的逐条补丁记录，请到状态页刷新或诊断。",
    };
  }
  if (effective <= 0) {
    return {
      tone: "unknown",
      label: "暂无适用补丁",
      count: "",
      detail: "当前宿主没有可统计的适用补丁；请确认宿主布局与兼容级别。",
    };
  }
  if (counts.pending > 0 || counts.applied < effective) {
    return {
      tone: "warn",
      label: "补丁待处理",
      count,
      detail: `已写入 ${counts.applied}/${effective} 条，另有 ${Math.max(counts.pending, effective - counts.applied)} 条待应用、漂移或读取异常；点开状态页查看并处理。`,
    };
  }

  const level = info.compatibility?.level || "";
  if (runtime !== "loaded_observed") {
    const known = {
      pending_reload: {
        label: "已写盘 · 待重载",
        detail:
          "补丁已写入磁盘，当前进程仍可能运行旧宿主代码；请完整退出并重开后核对。",
      },
      unconfirmed_after_reload: {
        label: "已写盘 · 待核对",
        detail:
          "存在另一进程的写盘记录，当前进程尚未完成启动核对；请到状态页确认加载证据。",
      },
      stale_record: {
        label: "已写盘 · 记录过期",
        detail:
          "启动核对记录来自其他进程，当前进程尚未重新确认；请完整退出重开后再次核对。",
      },
      legacy_unverified: {
        label: "已写盘 · 旧记录",
        detail:
          "旧版应用记录没有阶段与进程证据，只能证明曾写盘；完整重开并再次应用后才有可核对证据。",
      },
      not_applied: {
        label: "已写盘 · 未核对",
        detail:
          "磁盘上已有补丁写入记录，但尚未找到本次加载的核对证据；请到状态页查看运行时证据。",
      },
    }[runtime] || {
      label: "已写盘 · 待核对",
      detail:
        "磁盘补丁已写齐，但当前进程尚未提供已加载的核对证据，因此不显示为绿色生效。",
    };
    return { tone: "warn", count, ...known };
  }
  if (level !== "qualified") {
    return {
      tone: "warn",
      label: "已加载 · 宿主未验证",
      count,
      detail: `当前进程已核对加载 ${count} 条补丁，但宿主兼容级别为 ${level || "未知"}，不是逐条回归验证的 qualified。`,
    };
  }
  return {
    tone: "ok",
    label: "补丁已加载",
    count,
    detail: `磁盘写入 ${count} 条，且当前进程启动核对已确认加载；宿主兼容级别为 qualified。`,
  };
}

export function PatchHealthBadge({ info, onSelect } = {}) {
  const model = patchHealthBadgeModel(info);
  const aria = `${model.label}${model.count ? ` ${model.count}` : ""}。${model.detail}`;
  return h(
    "button",
    {
      type: "button",
      className: `dshpp-head-health is-${model.tone}`,
      "data-health": model.tone,
      title: model.detail,
      "aria-label": aria,
      onClick:
        typeof onSelect === "function" ? () => onSelect("status") : undefined,
    },
    h("span", { className: "dshpp-head-health-dot", "aria-hidden": "true" }),
    h(
      "span",
      { className: "dshpp-head-health-copy" },
      h("strong", null, model.label),
      model.count
        ? h("span", { className: "dshpp-head-health-count" }, model.count)
        : null,
    ),
  );
}
