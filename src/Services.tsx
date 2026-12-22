import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri, mockServices } from "./mockData";
import type { ServiceInfo } from "./types";
import { isReadOnlyList } from "./platform";
import ContextMenu, { useContextMenu } from "./ContextMenu";
import { IconPlay, IconProhibit, IconRunNewTask } from "./icons";
import { useT } from "./i18n";

// System and user units can share a name, so a row is identified by scope + name.
const keyOf = (s: ServiceInfo) => `${s.scope}/${s.name}`;

export default function ServicesPane({ filter }: { filter: string }) {
  const t = useT();
  const [services, setServices] = useState<ServiceInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const { menu, open, close } = useContextMenu<string>();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const list = isTauri() ? await invoke<ServiceInfo[]>("get_services") : mockServices();
        if (!cancelled) setServices(list);
      } catch (e) {
        console.error(e);
        if (!cancelled) setFailed(true);
      }
    }
    load();
    return () => {
      cancelled = true;
    };
  }, []);

  const readOnly = isReadOnlyList();
  const list = services ?? [];

  // UI-only for now: Start/Stop never reach systemd (see README roadmap).
  function setRunning(key: string, running: boolean) {
    setServices((prev) =>
      prev && prev.map((s) => (keyOf(s) === key ? { ...s, status: running ? "Running" : "Stopped" } : s))
    );
  }

  const failedCount = list.filter((s) => s.status === "Failed").length;

  const filtered = list.filter((s) => {
    const q = filter.trim().toLowerCase();
    const haystack = `${s.name} ${s.description} ${s.scope} ${t(s.scope)} ${t(s.status)}`.toLowerCase();
    return haystack.includes(q);
  });

  return (
    <>
      <div className="panel-header">
        <h1>{t("Services")}</h1>
        {failedCount > 0 && (
          <span className="failed-count" title={t("Units that failed to start or crashed")}>
            {t("{count} failed", { count: failedCount })}
          </span>
        )}
        <div className="spacer" />
        <div className="toolbar">
          <button className="toolbar-btn" disabled>
            <IconRunNewTask size={20} />
            {t("Run new task")}
          </button>
        </div>
      </div>

      <div className="process-table">
        <div className="table-head">
          <div className="col col-name">{t("Name")}</div>
          <div className="col col-scope">{t("Scope")}</div>
          <div className="col col-desc">{t("Description")}</div>
          <div className="col col-status">{t("Status")}</div>
          <div className="col-spacer" />
        </div>
        <div className="table-body">
          {failed && <div className="empty-hint">{t("Couldn't load services.")}</div>}
          {!failed && services === null && <div className="empty-hint">{t("Loading services…")}</div>}
          {services?.length === 0 && <div className="empty-hint">{t("No services found.")}</div>}
          {filtered.map((s) => {
            const key = keyOf(s);
            return (
              <div
                key={key}
                className={`row ${selected === key ? "selected" : ""}`}
                onClick={() => setSelected(key)}
                onContextMenu={(e) => {
                  setSelected(key);
                  open(e, key);
                }}
              >
                <div className="col col-name">{s.name}</div>
                <div className="col col-scope">{t(s.scope)}</div>
                <div className="col col-desc">{s.description}</div>
                <div className={`col col-status ${s.status === "Failed" ? "failed" : ""}`}>{t(s.status)}</div>
                <div className="col-spacer" />
              </div>
            );
          })}
        </div>
      </div>

      {menu && !readOnly &&
        (() => {
          const svc = list.find((s) => keyOf(s) === menu.target);
          if (!svc) return null;
          const running = svc.status === "Running";
          return (
            <ContextMenu x={menu.x} y={menu.y}>
              <button
                className={`context-menu-item ${running ? "danger" : ""}`}
                onClick={() => {
                  setRunning(menu.target, !running);
                  close();
                }}
              >
                {running ? <IconProhibit size={14} /> : <IconPlay size={14} />}
                {running ? t("Stop") : t("Start")}
              </button>
            </ContextMenu>
          );
        })()}
    </>
  );
}
