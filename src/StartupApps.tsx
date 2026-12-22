import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri, mockStartupApps } from "./mockData";
import type { ProcessInfo, StartupAppInfo } from "./types";
import { isReadOnlyList } from "./platform";
import ContextMenu, { useContextMenu } from "./ContextMenu";
import { ProcIcon } from "./appIcons";
import { IconPlay, IconProhibit, IconRunNewTask } from "./icons";
import { useT } from "./i18n";

function impactFor(app: StartupAppInfo, processes: ProcessInfo[]): "High" | "Medium" | "Low" | "None" {
  const needle = app.name.toLowerCase();
  const matches = processes.filter(
    (p) => p.name.toLowerCase().includes(needle) || needle.includes(p.name.toLowerCase())
  );
  if (matches.length === 0) return "None";
  const totalMemory = matches.reduce((sum, p) => sum + p.memory, 0);
  if (totalMemory > 300 * 1024 * 1024) return "High";
  if (totalMemory > 50 * 1024 * 1024) return "Medium";
  return "Low";
}

export default function StartupAppsPane({ processes }: { processes: ProcessInfo[] }) {
  const t = useT();
  const [apps, setApps] = useState<StartupAppInfo[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  const { menu, open, close } = useContextMenu<string>();

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const list = isTauri() ? await invoke<StartupAppInfo[]>("get_startup_apps") : mockStartupApps();
        if (!cancelled) setApps(list);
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
  const list = apps ?? [];
  const selectedApp = list.find((a) => a.id === selected) ?? null;

  function setEnabledFor(id: string, enabled: boolean) {
    setApps((prev) => prev && prev.map((a) => (a.id === id ? { ...a, enabled } : a)));
  }

  function setEnabled(enabled: boolean) {
    if (!selected) return;
    setEnabledFor(selected, enabled);
  }

  return (
    <>
      <div className="panel-header">
        <h1>{t("Startup apps")}</h1>
        <div className="spacer" />
        <div className="toolbar">
          <button className="toolbar-btn" disabled>
            <IconRunNewTask size={20} />
            {t("Run new task")}
          </button>
          <button
            className="toolbar-btn"
            disabled={readOnly || !selectedApp || selectedApp.enabled}
            onClick={() => setEnabled(true)}
          >
            <IconPlay size={20} />
            {t("Enable")}
          </button>
          <button
            className="toolbar-btn danger"
            disabled={readOnly || !selectedApp || !selectedApp.enabled}
            onClick={() => setEnabled(false)}
          >
            <IconProhibit size={20} />
            {t("Disable")}
          </button>
        </div>
      </div>

      <div className="process-table">
        <div className="table-head">
          <div className="col col-name">{t("Name")}</div>
          <div className="col col-publisher">{t("Publisher")}</div>
          <div className="col col-status">{t("Status")}</div>
          <div className="col col-impact">{t("Startup impact")}</div>
          <div className="col-spacer" />
        </div>
        <div className="table-body">
          {failed && <div className="empty-hint">{t("Couldn't load startup apps.")}</div>}
          {!failed && apps === null && <div className="empty-hint">{t("Loading startup apps…")}</div>}
          {apps?.length === 0 && <div className="empty-hint">{t("No startup apps found.")}</div>}
          {list.map((a) => (
            <div
              key={a.id}
              className={`row ${selected === a.id ? "selected" : ""} ${!a.enabled ? "dim" : ""}`}
              onClick={() => setSelected(a.id)}
              onContextMenu={(e) => {
                setSelected(a.id);
                open(e, a.id);
              }}
            >
              <div className="col col-name">
                <ProcIcon name={a.name} />
                {a.name}
              </div>
              <div className="col col-publisher">{a.publisher}</div>
              <div className="col col-status">{t(a.enabled ? "Enabled" : "Disabled")}</div>
              <div className="col col-impact">{t(impactFor(a, processes))}</div>
              <div className="col-spacer" />
            </div>
          ))}
        </div>
      </div>

      {menu && !readOnly &&
        (() => {
          const app = list.find((a) => a.id === menu.target);
          if (!app) return null;
          return (
            <ContextMenu x={menu.x} y={menu.y}>
              <button
                className={`context-menu-item ${app.enabled ? "danger" : ""}`}
                onClick={() => {
                  setEnabledFor(app.id, !app.enabled);
                  close();
                }}
              >
                {app.enabled ? <IconProhibit size={14} /> : <IconPlay size={14} />}
                {app.enabled ? t("Disable") : t("Enable")}
              </button>
            </ContextMenu>
          );
        })()}
    </>
  );
}
