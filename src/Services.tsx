import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { isTauri, mockServices } from "./mockData";
import type { ServiceInfo } from "./types";
import { isReadOnlyList } from "./platform";
import ContextMenu, { useContextMenu } from "./ContextMenu";
import { IconPlay, IconProhibit, IconRunNewTask } from "./icons";

// System and user units can share a name, so a row is identified by scope + name.
const keyOf = (s: ServiceInfo) => `${s.scope}/${s.name}`;

export default function ServicesPane({ filter }: { filter: string }) {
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
    return (
      s.name.toLowerCase().includes(q) ||
      s.description.toLowerCase().includes(q) ||
      s.scope.toLowerCase().includes(q)
    );
  });

  return (
    <>
      <div className="panel-header">
        <h1>Services</h1>
        {failedCount > 0 && (
          <span className="failed-count" title="Units that failed to start or crashed">
            {failedCount} failed
          </span>
        )}
        <div className="spacer" />
        <div className="toolbar">
          <button className="toolbar-btn" disabled>
            <IconRunNewTask size={20} />
            Run new task
          </button>
        </div>
      </div>

      <div className="process-table">
        <div className="table-head">
          <div className="col col-name">Name</div>
          <div className="col col-scope">Scope</div>
          <div className="col col-desc">Description</div>
          <div className="col col-status">Status</div>
          <div className="col-spacer" />
        </div>
        <div className="table-body">
          {failed && <div className="empty-hint">Couldn't load services.</div>}
          {!failed && services === null && <div className="empty-hint">Loading services…</div>}
          {services?.length === 0 && <div className="empty-hint">No services found.</div>}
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
                <div className="col col-scope">{s.scope}</div>
                <div className="col col-desc">{s.description}</div>
                <div className={`col col-status ${s.status === "Failed" ? "failed" : ""}`}>{s.status}</div>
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
                {running ? "Stop" : "Start"}
              </button>
            </ContextMenu>
          );
        })()}
    </>
  );
}
