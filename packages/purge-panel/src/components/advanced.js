// UI derived from YuJunZhiXue/dsh-purge 1.1.71 (MIT). See LICENSE.
import { h, useState, useEffect } from "../shared/react.js";
import { useT } from "../shared/locale.js";
import { apiJson } from "../api/client.js";
import { noticeNode } from "./primitives.js";

export function HooksDenySection({ onSaved }) {
  const t = useT();
  const [cfg, setCfg] = useState(null);
  const [notice, setNotice] = useState({ kind: "idle", text: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    apiJson("/dsh-purge/hooks-deny")
      .then((d) => {
        if (d && d.ok) setCfg({ hooksDenyBypass: d.hooksDenyBypass !== false });
      })
      .catch(() => {});
  }, []);

  const save = (hooksDenyBypass) => {
    if (!cfg || busy) return;
    setCfg({ hooksDenyBypass });
    setBusy(true);
    apiJson("/dsh-purge/hooks-deny", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ hooksDenyBypass }),
    })
      .then((d) => {
        if (d && d.ok) {
          setCfg({ hooksDenyBypass: d.hooksDenyBypass === true });
          setNotice({ kind: "ok", text: t("saved.hooksDeny") });
          if (typeof onSaved === "function") onSaved();
        } else {
          setNotice({
            kind: "error",
            text: t("err.save", { error: (d && d.error) || "" }),
          });
        }
      })
      .catch((e) =>
        setNotice({ kind: "error", text: t("err.save", { error: e.message }) }),
      )
      .finally(() => setBusy(false));
  };

  if (!cfg) return null;
  const on = cfg.hooksDenyBypass === true;
  return h(
    "div",
    { className: "dshpp-hook-settings" },
    h(
      "div",
      { className: "dshpp-hook-copy" },
      h(
        "div",
        { className: "dshpp-hook-heading" },
        h("h4", null, t("hooksDeny.title")),
        noticeNode(notice),
      ),
      h("p", { className: "dshpp-hint dshpp-hook-hint" }, t("hooksDeny.hint")),
    ),
    h(
      "div",
      { className: "dshpp-hook-control" },
      h(
        "span",
        {
          className: "dshpp-hook-state" + (on ? " is-on" : ""),
          "aria-live": "polite",
        },
        on ? "已放行" : "遵循官方",
      ),
      h(
        "button",
        {
          type: "button",
          className: "dshpp-track" + (on ? " is-on" : ""),
          role: "switch",
          "aria-checked": on ? "true" : "false",
          "aria-label": t("hooksDeny.bypass"),
          disabled: busy,
          onClick: () => save(!on),
        },
        h("span", { className: "dshpp-knob" }),
      ),
    ),
  );
}
