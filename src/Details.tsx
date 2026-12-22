import { useState } from "react";
import type { ProcessInfo } from "./types";
import { formatBytes } from "./format";
import { IconProhibit, IconRunNewTask } from "./icons";
import { ProcIcon } from "./appIcons";
import { matchesProcess } from "./search";
import ContextMenu, { useContextMenu } from "./ContextMenu";
import { useT } from "./i18n";

type SortKey = "name" | "pid" | "status" | "user_name" | "cpu_usage" | "memory";

export default function DetailsPane({
  processes,
  filter,
  onEndTask,
}: {
  processes: ProcessInfo[];
  filter: string;
  onEndTask: (pids: number[]) => Promise<void>;
}) {
  const t = useT();
  const [sortKey, setSortKey] = useState<SortKey>("name");
  const [sortDesc, setSortDesc] = useState(false);
  const [selectedPid, setSelectedPid] = useState<number | null>(null);
  const { menu, open, close } = useContextMenu<number>();

  function toggleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDesc(!sortDesc);
    } else {
      setSortKey(key);
      setSortDesc(false);
    }
  }

  function sortArrow(key: SortKey) {
    if (sortKey !== key) return null;
    return <span className="sort-arrow">{sortDesc ? "▼" : "▲"}</span>;
  }

  const filtered = processes.filter((p) => matchesProcess(p, filter));
  const dir = sortDesc ? -1 : 1;
  const sorted = [...filtered].sort((a, b) => {
    if (sortKey === "name") return a.name.localeCompare(b.name) * dir;
    if (sortKey === "pid") return (a.pid - b.pid) * dir;
    if (sortKey === "status") return a.status.localeCompare(b.status) * dir;
    if (sortKey === "user_name") return (a.user_name ?? "").localeCompare(b.user_name ?? "") * dir;
    if (sortKey === "cpu_usage") return (a.cpu_usage - b.cpu_usage) * dir;
    return (a.memory - b.memory) * dir;
  });

  const selectedProcess = filtered.find((p) => p.pid === selectedPid) ?? null;

  async function endTask(pid: number) {
    await onEndTask([pid]);
    setSelectedPid(null);
    close();
  }

  return (
    <>
      <div className="panel-header">
        <h1>{t("Details")}</h1>
        <div className="spacer" />
        <div className="toolbar">
          <button className="toolbar-btn" disabled>
            <IconRunNewTask size={20} />
            {t("Run new task")}
          </button>
          <button
            className="toolbar-btn danger"
            disabled={!selectedProcess}
            onClick={() => selectedProcess && endTask(selectedProcess.pid)}
          >
            <IconProhibit size={20} />
            {t("End task")}
          </button>
        </div>
      </div>

      <div className="process-table">
        <div className="table-head">
          <div className="col col-name" onClick={() => toggleSort("name")}>
            {t("Name")} {sortArrow("name")}
          </div>
          <div className="col col-pid" onClick={() => toggleSort("pid")}>
            PID {sortArrow("pid")}
          </div>
          <div className="col col-status" onClick={() => toggleSort("status")}>
            {t("Status")} {sortArrow("status")}
          </div>
          <div className="col col-user" onClick={() => toggleSort("user_name")}>
            {t("User name")} {sortArrow("user_name")}
          </div>
          <div className="col col-cpu" onClick={() => toggleSort("cpu_usage")}>
            CPU {sortArrow("cpu_usage")}
          </div>
          <div className="col col-mem" onClick={() => toggleSort("memory")}>
            {t("Memory")} {sortArrow("memory")}
          </div>
          <div className="col-spacer" />
        </div>

        <div className="table-body">
          {sorted.map((p) => (
            <div
              key={p.pid}
              className={`row ${selectedPid === p.pid ? "selected" : ""}`}
              onClick={() => setSelectedPid(p.pid)}
              onContextMenu={(e) => {
                setSelectedPid(p.pid);
                open(e, p.pid);
              }}
            >
              <div className="col col-name">
                <ProcIcon name={p.name} />
                {p.name}
              </div>
              <div className="col col-pid">{p.pid}</div>
              <div className="col col-status">{t(p.status)}</div>
              <div className="col col-user">{p.user_name ?? "—"}</div>
              <div className="col col-cpu">{p.cpu_usage.toFixed(1)}%</div>
              <div className="col col-mem">{formatBytes(p.memory)}</div>
              <div className="col-spacer" />
            </div>
          ))}
        </div>
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y}>
          <button className="context-menu-item danger" onClick={() => endTask(menu.target)}>
            <IconProhibit size={14} />
            {t("End task")}
          </button>
        </ContextMenu>
      )}
    </>
  );
}
