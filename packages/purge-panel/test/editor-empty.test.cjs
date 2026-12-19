const { test } = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");
const vm = require("node:vm");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const { buildSync } = require("esbuild");

const code = buildSync({
  entryPoints: [path.join(__dirname, "../src/components/empty-editor.js")],
  bundle: true,
  write: false,
  format: "cjs",
  platform: "browser",
  loader: { ".css": "text" },
  external: ["react", "react-dom"],
}).outputFiles[0].text;
const sandbox = { module: { exports: {} }, require, console };
sandbox.exports = sandbox.module.exports;
vm.runInNewContext(code, sandbox);
const { EmptyEditorGlyph, EmptyEditorHint } = sandbox.module.exports;

test("规则空态有文档图标、标题和下一步提示，且不新增可点击或焦点陷阱", () => {
  const html = renderToStaticMarkup(
    React.createElement(EmptyEditorHint, {
      kind: "rule",
      title: "选择规则",
      hint: "从上方列表选择，或新建规则。",
    }),
  );
  assert.match(html, /data-editor-empty="rule"/);
  assert.match(html, /<svg /);
  assert.match(html, /dshpp-editor-empty-title">选择规则/);
  assert.match(html, /dshpp-editor-empty-hint">从上方列表选择/);
  assert.doesNotMatch(html, /<(?:button|a|input)\b/);
});

test("技能空态使用独立图标，提示可选，未知图标类型有安全回退", () => {
  const html = renderToStaticMarkup(
    React.createElement(EmptyEditorHint, {
      kind: "skill",
      title: "选择 Skill",
    }),
  );
  assert.match(html, /data-editor-empty="skill"/);
  assert.match(html, /选择 Skill/);
  assert.doesNotMatch(html, /dshpp-editor-empty-hint/);
  const rule = renderToStaticMarkup(
    React.createElement(EmptyEditorGlyph, { kind: "rule" }),
  );
  const skill = renderToStaticMarkup(
    React.createElement(EmptyEditorGlyph, { kind: "skill" }),
  );
  const fallback = renderToStaticMarkup(
    React.createElement(EmptyEditorGlyph, { kind: "unknown" }),
  );
  assert.notEqual(rule, skill);
  assert.equal(fallback, rule);
  assert.match(rule, /aria-hidden="true"/);
});
