import { h, useEffect, useRef, useState } from "../shared/react.js";
import { useT } from "../shared/locale.js";
import { apiJson } from "../api/client.js";
import { noticeNode } from "./primitives.js";

const LAYERS = ["main", "boost", "protocol"];
const LAYER_ICONS = { main: "file", boost: "bolt", protocol: "code" };

// 轻量线性图标沿用界面 currentColor，不依赖外部字体或图片资源。
const ICONS = {
  power: ["M18.36 6.64a9 9 0 1 1-12.73 0", "M12 2v10"],
  layers: ["M12 2 2 7l10 5 10-5-10-5Z", "m2 12 10 5 10-5", "m2 17 10 5 10-5"],
  file: [
    "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z",
    "M14 2v6h6",
    "M8 13h8",
    "M8 17h5",
  ],
  bolt: ["m13 2-9 12h7l-1 8 10-12h-7Z"],
  code: ["m7 8-4 4 4 4", "m17 8 4 4-4 4", "m14 4-4 16"],
  sessions: ["M4 6h16", "M7 12h10", "M10 18h4"],
  info: ["M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20Z", "M12 11v5", "M12 8h.01"],
};

function Glyph({ name, size = 18 }) {
  return h(
    "svg",
    {
      className: "dshpp-inject-svg",
      viewBox: "0 0 24 24",
      width: size,
      height: size,
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.8,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": "true",
    },
    ...(ICONS[name] || []).map((d, index) => h("path", { key: index, d })),
  );
}

// 逗号或换行分隔的文本 -> 字符串数组
function parseList(text) {
  return [
    ...new Set(
      String(text || "")
        .split(/[\n,，]/)
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  ];
}

function listText(list) {
  return Array.isArray(list) ? list.join(", ") : "";
}

// 把服务端返回的 config 写进表单状态
function applyConfig(cfg, setters) {
  const sessions = listText(cfg.excludeSessions);
  setters.setEnabled(cfg.enabled !== false);
  setters.setSessionsText(sessions);
  setters.setLayered(!!cfg.layers);
  setters.setLayers(
    cfg.layers
      ? {
          main: cfg.layers.main !== false,
          boost: cfg.layers.boost !== false,
          protocol: cfg.layers.protocol !== false,
        }
      : { main: true, boost: true, protocol: true },
  );
  setters.lastSavedSessions.current = sessions;
}

/**
 * 注入层设置。
 *
 * 写盘走宿主 configEditor（官方 Loader 路径），不做任何手写文件的后备方案。
 * 宿主不提供该服务时给出明确提示，而不是静默失败。
 */
export function InjectSettings() {
  const t = useT();
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState({ kind: "idle", text: "" });
  const [enabled, setEnabled] = useState(false);
  const [sessionsText, setSessionsText] = useState("");
  const [layers, setLayers] = useState({
    main: true,
    boost: true,
    protocol: true,
  });
  const [layered, setLayered] = useState(false);
  const [attempt, setAttempt] = useState(0);
  // 记录上次成功写入的列表值，避免失焦时无变化也触发 Loader 协调。
  const lastSavedSessions = useRef("");

  const setters = {
    setEnabled,
    setSessionsText,
    setLayers,
    setLayered,
    lastSavedSessions,
  };

  useEffect(() => {
    let active = true;
    setNotice({ kind: "idle", text: "" });
    apiJson("/dsh-purge/inject-config")
      .then((d) => {
        if (!active) return;
        applyConfig(verifiedConfig(d), setters);
        setReady(true);
      })
      .catch((e) => {
        if (!active) return;
        setNotice({
          kind: "error",
          text: t("inject.readError", { error: e.message || String(e) }),
        });
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  function verifiedConfig(result) {
    if (result?.ok !== true || typeof result.config?.enabled !== "boolean")
      throw new Error(result?.error || t("inject.invalid"));
    return result.config;
  }

  async function save(patch) {
    setBusy(true);
    setNotice({ kind: "idle", text: "" });
    try {
      const d = await apiJson("/dsh-purge/inject-config", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      applyConfig(verifiedConfig(d), setters);
      setNotice({ kind: "ok", text: t("inject.saved") });
    } catch (e) {
      const msg = String(e && e.message ? e.message : e);
      // configEditor 不可用属于宿主能力缺失，不是操作错误，单独提示。
      const hint = /configEditor service unavailable/i.test(msg)
        ? " " + t("inject.noHost")
        : "";
      // Re-read after an ambiguous save. Never retry the POST or guess the value.
      setReady(false);
      setNotice({ kind: "error", text: msg + hint });
    } finally {
      setBusy(false);
    }
  }

  const hero = (state, statusText) =>
    h(
      "header",
      { className: "dshpp-inject-hero " + state },
      h(
        "span",
        { className: "dshpp-inject-hero-icon" },
        h(Glyph, { name: "layers", size: 23 }),
      ),
      h(
        "div",
        { className: "dshpp-inject-hero-copy" },
        h("span", { className: "dshpp-inject-eyebrow" }, t("inject.eyebrow")),
        h("h3", null, t("inject.title")),
        h("p", null, t("inject.desc")),
      ),
      h(
        "span",
        {
          className: "dshpp-inject-hero-status " + state,
          role: "status",
          "aria-live": "polite",
        },
        h("i", { "aria-hidden": "true" }),
        statusText,
      ),
    );

  // A disabled checked switch used to imply that injection was on even
  // when the host rejected the very first read. Only show confirmed values.
  if (!ready) {
    const failed = notice.kind === "error";
    return h(
      "section",
      { className: "dshpp-inject-page" },
      hero(
        failed ? "is-error" : "is-loading",
        failed ? t("inject.statusError") : t("inject.statusLoading"),
      ),
      failed
        ? h(
            "div",
            { className: "dshpp-inject-state is-error", role: "alert" },
            h(
              "span",
              { className: "dshpp-inject-state-icon" },
              h(Glyph, { name: "info", size: 22 }),
            ),
            h(
              "div",
              { className: "dshpp-inject-state-copy" },
              h("strong", null, t("inject.errorTitle")),
              noticeNode(notice),
            ),
            h(
              "button",
              {
                type: "button",
                className: "dshpp-btn dshpp-btn-ghost",
                onClick: () => {
                  setNotice({ kind: "idle", text: "" });
                  setAttempt((n) => n + 1);
                },
              },
              t("inject.retry"),
            ),
          )
        : h(
            "div",
            { className: "dshpp-inject-state is-loading", role: "status" },
            h("span", {
              className: "dshpp-inject-spinner",
              "aria-hidden": "true",
            }),
            h("span", null, t("inject.loading")),
          ),
    );
  }

  const disabled = busy;
  const activeCount = enabled
    ? LAYERS.filter((layer) => layers[layer]).length
    : 0;
  const sessionIds = [...new Set(parseList(sessionsText))];
  const previewIds = sessionIds.slice(0, 4);
  const heroState = busy ? "is-saving" : enabled ? "is-on" : "is-off";
  const heroText = busy
    ? t("inject.saving")
    : enabled
      ? t("inject.statusOn")
      : t("inject.statusOff");

  return h(
    "section",
    { className: "dshpp-inject-page" },
    hero(heroState, heroText),
    notice.text
      ? h(
          "div",
          {
            className:
              "dshpp-inject-feedback " +
              (notice.kind === "error" ? "is-error" : "is-ok"),
            role: notice.kind === "error" ? "alert" : "status",
          },
          h(
            "span",
            { className: "dshpp-inject-feedback-mark", "aria-hidden": "true" },
            notice.kind === "error" ? "!" : "✓",
          ),
          noticeNode(notice),
        )
      : null,
    h(
      "div",
      { className: "dshpp-inject-grid" },

      // 总开关：主要操作放大，保留已确认值与忙碌态，不改变保存协议。
      h(
        "article",
        {
          className:
            "dshpp-inject-card dshpp-inject-master " +
            (enabled ? "is-on" : "is-off"),
        },
        h(
          "div",
          { className: "dshpp-inject-card-head" },
          h(
            "span",
            { className: "dshpp-inject-card-icon" },
            h(Glyph, { name: "power", size: 18 }),
          ),
          h("h4", null, t("inject.masterTitle")),
          h(
            "span",
            {
              className: "dshpp-inject-badge " + (enabled ? "is-on" : "is-off"),
            },
            enabled ? t("inject.statusOn") : t("inject.statusOff"),
          ),
        ),
        h("p", { className: "dshpp-inject-card-desc" }, t("inject.masterDesc")),
        h(
          "label",
          { className: "dshpp-inject-master-row" },
          t("inject.enabled"),
          h(
            "span",
            { className: "dshpp-inject-toggle" },
            h("input", {
              type: "checkbox",
              role: "switch",
              checked: enabled,
              disabled,
              "aria-label": t("inject.enabled"),
              onChange: (e) => save({ enabled: e.target.checked }),
            }),
          ),
        ),
        !enabled
          ? h("p", { className: "dshpp-inject-offnote" }, t("inject.off"))
          : null,
        h(
          "div",
          { className: "dshpp-inject-summary" },
          h(
            "div",
            { className: "dshpp-inject-summary-row" },
            h("span", null, t("inject.summaryRouting")),
            h(
              "strong",
              { className: enabled ? "is-accent" : "is-muted" },
              enabled
                ? t(layered ? "inject.summaryLayered" : "inject.summaryAll")
                : t("inject.summaryPaused"),
            ),
          ),
          h(
            "div",
            { className: "dshpp-inject-summary-row" },
            h("span", null, t("inject.summaryScope")),
            h(
              "strong",
              null,
              sessionIds.length
                ? t("inject.sessionsCount", { count: sessionIds.length })
                : t("inject.sessionsAll"),
            ),
          ),
        ),
        h(
          "div",
          { className: "dshpp-inject-meter-row" },
          h(
            "span",
            { className: "dshpp-inject-meter", "aria-hidden": "true" },
            ...LAYERS.map((layer) =>
              h("i", {
                key: layer,
                className: enabled && layers[layer] ? "is-on" : "",
              }),
            ),
          ),
          h("span", null, t("inject.reach", { active: activeCount })),
        ),
      ),

      // 分层：每个开关一行，图标、名称、用途与控件在同一节奏上。
      h(
        "article",
        { className: "dshpp-inject-card dshpp-inject-layers" },
        h(
          "div",
          { className: "dshpp-inject-card-head" },
          h(
            "span",
            { className: "dshpp-inject-card-icon" },
            h(Glyph, { name: "layers", size: 18 }),
          ),
          h("h4", null, t("inject.layers")),
          h(
            "span",
            {
              className:
                "dshpp-inject-badge " + (layered ? "is-accent" : "is-neutral"),
            },
            layered ? t("inject.modeLayered") : t("inject.modeInherit"),
          ),
        ),
        h(
          "p",
          { className: "dshpp-inject-card-desc" },
          layered ? t("inject.layersHint") : t("inject.layersUnset"),
        ),
        h(
          "div",
          { className: "dshpp-inject-layer-list" },
          ...LAYERS.map((layer) => {
            const on = layers[layer];
            return h(
              "label",
              {
                className:
                  "dshpp-inject-layer-row " + (on ? "is-on" : "is-off"),
                key: layer,
              },
              h(
                "span",
                { className: "dshpp-inject-layer-icon" },
                h(Glyph, { name: LAYER_ICONS[layer], size: 16 }),
              ),
              h(
                "span",
                { className: "dshpp-inject-layer-copy" },
                h("strong", null, t("inject.layer." + layer)),
                h("small", null, t("inject.layer." + layer + "Desc")),
              ),
              h("input", {
                type: "checkbox",
                role: "switch",
                checked: on,
                disabled,
                "aria-label": t("inject.layer." + layer),
                onChange: (e) =>
                  save({ layers: { [layer]: e.target.checked } }),
              }),
            );
          }),
        ),
      ),

      // 会话排除：输入区保持纯文本协议，下面即时预览实际会被排除的条目。
      h(
        "article",
        { className: "dshpp-inject-card dshpp-inject-sessions-card" },
        h(
          "div",
          { className: "dshpp-inject-card-head" },
          h(
            "span",
            { className: "dshpp-inject-card-icon" },
            h(Glyph, { name: "sessions", size: 18 }),
          ),
          h("h4", null, t("inject.sessions")),
          h(
            "span",
            {
              className:
                "dshpp-inject-badge " +
                (sessionIds.length ? "is-accent" : "is-neutral"),
            },
            sessionIds.length
              ? t("inject.sessionsCount", { count: sessionIds.length })
              : t("inject.sessionsAll"),
          ),
        ),
        h(
          "p",
          { className: "dshpp-inject-card-desc" },
          t("inject.sessionsHint"),
        ),
        h(
          "div",
          { className: "dshpp-inject-session-box" },
          h("textarea", {
            className: "dshpp-inject-sessions",
            rows: 4,
            "aria-label": t("inject.sessions"),
            spellCheck: false,
            value: sessionsText,
            disabled,
            placeholder: t("inject.sessionsPlaceholder"),
            onChange: (e) => setSessionsText(e.target.value),
            onBlur: () => {
              const next = parseList(sessionsText);
              if (listText(next) !== lastSavedSessions.current)
                save({ excludeSessions: next });
            },
          }),
          h(
            "div",
            {
              className: "dshpp-inject-chips",
              "aria-label": t("inject.sessions"),
            },
            previewIds.length
              ? [
                  ...previewIds.map((id) =>
                    h(
                      "span",
                      { className: "dshpp-inject-chip", key: id, title: id },
                      id,
                    ),
                  ),
                  sessionIds.length > previewIds.length
                    ? h(
                        "span",
                        { className: "dshpp-inject-chip is-more", key: "more" },
                        `+${sessionIds.length - previewIds.length}`,
                      )
                    : null,
                ]
              : h(
                  "span",
                  { className: "dshpp-inject-chips-empty" },
                  t("inject.sessionsEmpty"),
                ),
          ),
        ),
      ),
    ),
    h(
      "div",
      { className: "dshpp-inject-footnote" },
      h(
        "span",
        { className: "dshpp-inject-footnote-icon" },
        h(Glyph, { name: "info", size: 15 }),
      ),
      h("span", null, t("inject.presetHint")),
    ),
  );
}
