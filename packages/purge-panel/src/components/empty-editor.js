/**
 * 规则与技能编辑器共用的空态。
 *
 * 两页原先各留一整块空白编辑区，只放一行居中的灰字，窄屏上尤其像尚未
 * 加载完成的占位。这里只负责呈现：图标、标题与下一步提示都来自调用方，
 * 不隐藏任何操作，也不代替用户选择或创建条目。
 */
import { h } from "../shared/react.js";

const GLYPHS = {
  rule: [
    [
      "path",
      {
        d: "M7 3.5h7l4 4V19a1.5 1.5 0 0 1-1.5 1.5h-9A1.5 1.5 0 0 1 6 19V5a1.5 1.5 0 0 1 1-1.5Z",
      },
    ],
    ["path", { d: "M14 3.5V8h4M9.5 12h5M9.5 15.5h5" }],
  ],
  skill: [
    [
      "path",
      {
        d: "M12 3.5 14.7 9l5.8.8-4.2 4.1 1 5.8-5.3-2.8-5.3 2.8 1-5.8L3.5 9.8 9.3 9 12 3.5Z",
      },
    ],
  ],
};

export function EmptyEditorGlyph({ kind = "rule", size = 22 } = {}) {
  return h(
    "svg",
    {
      width: size,
      height: size,
      viewBox: "0 0 24 24",
      fill: "none",
      stroke: "currentColor",
      strokeWidth: 1.55,
      strokeLinecap: "round",
      strokeLinejoin: "round",
      "aria-hidden": true,
      focusable: "false",
    },
    ...(GLYPHS[kind] || GLYPHS.rule).map(([tag, attrs]) => h(tag, attrs)),
  );
}

/**
 * @param {{kind?: "rule"|"skill", title: string, hint?: string}} props
 */
export function EmptyEditorHint({ kind = "rule", title, hint } = {}) {
  return h(
    "div",
    { className: "dshpp-editor-empty", "data-editor-empty": kind },
    h(
      "span",
      { className: "dshpp-editor-empty-icon", "aria-hidden": "true" },
      h(EmptyEditorGlyph, { kind }),
    ),
    h("strong", { className: "dshpp-editor-empty-title" }, title),
    hint ? h("span", { className: "dshpp-editor-empty-hint" }, hint) : null,
  );
}
