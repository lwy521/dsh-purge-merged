# 1.8.0-re.1

## 修复：带命中数契约的补丁重复「应用」总被判失败（#40）

- 现象：面板每次点「应用」都报「应用未完成，有 1 项处理失败（#40）」，而补丁明细里 #40 显示「已应用」。
- 原因：`#40 COMPLETE_PROMPT_KEEP_INJECT` 的第三条替换声明了 `expect: 1`。首次应用后锚点已消失，第二次应用命中 0 → `hit_mismatch:1!=0` → 整条被计为失败；状态页看 marker 判「已应用」，两条判定路径口径不一。
- 修复：在 `lib/core/verify.mjs` 的字面量与正则两条分支加幂等判定——命中 0 且替换结果已在文件中时按「已应用」处理；锚点被上游真正改写仍照旧报 `hit_mismatch`。

## 同步

- `plugins/` 源码副本与 profile 实际运行的 `node_modules/dsh-purge-merged` 对齐，补齐 `PURGE_AI_BASE` 显式定位与 `dsh-purge cli entry` shim 模板兼容。
- `scripts/check-docs.mjs` 的 CLI 安装链接校验支持预发布版本号（`1.8.0-re.1` 形式）。

## 兼容

- 适配 DSH Desktop 0.2.3-alpha.2；0.2.2-rc.5 / 0.2.2-rc.1 / 0.2.1-rc.1 / rc.2 / rc.3 / rc.5 继续通过。
