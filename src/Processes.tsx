import { useEffect, useMemo, useState, type MouseEvent } from "react";
import type { ProcessInfo, SystemStats } from "./types";
import { ProcIcon } from "./appIcons";
import { formatBytes, formatRate } from "./format";
import { matchesProcess } from "./search";
import ContextMenu, { useContextMenu } from "./ContextMenu";
import { measureScrollbarWidth } from "./scrollbar";
import { IconChevronDown, IconLeafPair, IconProhibit, IconRunNewTask } from "./icons";
import { useT } from "./i18n";

type SortKey = "name" | "cpu_usage" | "memory" | "pid" | "disk_bytes_per_sec";

const BACKGROUND_HINTS = [
  "service",
  "svchost",
  "daemon",
  "helper",
  "agent",
  "system",
  "registry",
  "crashpad",
  "com surrogate",
  "runtime broker",
  "window manager",
  "explorer",
];

function isBackgroundProcess(name: string): boolean {
  const lower = name.toLowerCase();
  return BACKGROUND_HINTS.some((hint) => lower.includes(hint));
}

function heatAlpha(value: number, max: number): number {
  if (max <= 0 || value <= 0) return 0;
  return Math.min(0.4, (value / max) * 0.4);
}

interface NameGroup {
  name: string;
  instances: ProcessInfo[];
  totalCpu: number;
  totalMemory: number;
  totalDisk: number;
  minPid: number;
}

function groupByName(rows: ProcessInfo[]): NameGroup[] {
  const map = new Map<string, ProcessInfo[]>();
  for (const p of rows) {
    const arr = map.get(p.name);
    if (arr) arr.push(p);
    else map.set(p.name, [p]);
  }
  return Array.from(map.entries()).map(([name, instances]) => ({
    name,
    instances: [...instances].sort((a, b) => a.pid - b.pid),
    totalCpu: instances.reduce((sum, p) => sum + p.cpu_usage, 0),
    totalMemory: instances.reduce((sum, p) => sum + p.memory, 0),
    totalDisk: instances.reduce((sum, p) => sum + p.disk_bytes_per_sec, 0),
    minPid: Math.min(...instances.map((p) => p.pid)),
  }));
}

function singletonGroups(rows: ProcessInfo[]): NameGroup[] {
  return rows.map((p) => ({
    name: p.name,
    instances: [p],
    totalCpu: p.cpu_usage,
    totalMemory: p.memory,
    totalDisk: p.disk_bytes_per_sec,
    minPid: p.pid,
  }));
}

type Selection =
  | { kind: "pid"; pid: number }
  | { kind: "group"; key: string; pids: number[] };

/** What the table remembers while another tab is open, so it is held by the app, not the pane. */
export function useProcessTableState() {
  const [sortKey, setSortKey] = useState<SortKey>("cpu_usage");
  const [sortDesc, setSortDesc] = useState(true);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const [expandedNames, setExpandedNames] = useState<Record<string, boolean>>({});
  const [compact, setCompact] = useState(false);
  return {
    sortKey, setSortKey,
    sortDesc, setSortDesc,
    selection, setSelection,
    collapsed, setCollapsed,
    expandedNames, setExpandedNames,
    compact, setCompact,
  };
}

export default function ProcessesPane({
  processes,
  stats,
  filter,
  view,
  onEndTask,
}: {
  processes: ProcessInfo[];
  stats: SystemStats | null;
  filter: string;
  view: ReturnType<typeof useProcessTableState>;
  onEndTask: (pids: number[]) => Promise<void>;
}) {
  const t = useT();
  const {
    sortKey, setSortKey,
    sortDesc, setSortDesc,
    selection, setSelection,
    collapsed, setCollapsed,
    expandedNames, setExpandedNames,
    compact, setCompact,
  } = view;
  const { menu, open, close } = useContextMenu<Selection>();
  const [scrollbarWidth, setScrollbarWidth] = useState(0);

  useEffect(() => setScrollbarWidth(measureScrollbarWidth()), []);

  const filtered = useMemo(() => processes.filter((p) => matchesProcess(p, filter)), [processes, filter]);

  const maxCpu = useMemo(() => Math.max(0, ...filtered.map((p) => p.cpu_usage)), [filtered]);
  const maxDisk = useMemo(
    () => Math.max(0, ...filtered.map((p) => p.disk_bytes_per_sec)),
    [filtered]
  );

  // End task never reaches a process the search is hiding, even if it was selected before.
  const selectedPids = !selection ? [] : selection.kind === "pid" ? [selection.pid] : selection.pids;
  const shownPids = new Set(filtered.map((p) => p.pid));
  const targetPids = selectedPids.filter((pid) => shownPids.has(pid));

  async function endTask() {
    if (targetPids.length === 0) return;
    await onEndTask(targetPids);
    setSelection(null);
  }

  function openMenu(e: MouseEvent, sel: Selection) {
    setSelection(sel);
    open(e, sel);
  }

  function sortNameGroups(nameGroups: NameGroup[]) {
    const dir = sortDesc ? -1 : 1;
    return [...nameGroups].sort((a, b) => {
      if (sortKey === "name") return a.name.localeCompare(b.name) * dir;
      if (sortKey === "pid") return (a.minPid - b.minPid) * dir;
      if (sortKey === "cpu_usage") return (a.totalCpu - b.totalCpu) * dir;
      if (sortKey === "disk_bytes_per_sec") return (a.totalDisk - b.totalDisk) * dir;
      return (a.totalMemory - b.totalMemory) * dir;
    });
  }

  const categories = useMemo(() => {
    const apps = sortNameGroups(
      groupByName(filtered.filter((p) => !isBackgroundProcess(p.name)))
    );
    const background = sortNameGroups(
      singletonGroups(filtered.filter((p) => isBackgroundProcess(p.name)))
    );
    return [
      { key: "apps", label: "Apps", nameGroups: apps },
      { key: "background", label: "Background processes", nameGroups: background },
    ];
  }, [filtered, sortKey, sortDesc]);

  function toggleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDesc(!sortDesc);
    } else {
      setSortKey(key);
      setSortDesc(true);
    }
  }

  function toggleGroup(key: string) {
    setCollapsed((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function toggleExpandedName(key: string) {
    setExpandedNames((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function sortArrow(key: SortKey) {
    if (sortKey !== key) return null;
    return <span className="sort-arrow">{sortDesc ? "▼" : "▲"}</span>;
  }

  return (
    <>
      <div className="panel-header">
        <h1>{t("Processes")}</h1>
        <div className="spacer" />
        <div className="toolbar">
          <button className="toolbar-btn" disabled>
            <IconRunNewTask size={20} />
            {t("Run new task")}
          </button>
          <button
            className="toolbar-btn danger"
            disabled={targetPids.length === 0}
            onClick={endTask}
          >
            <IconProhibit size={20} />
            {t("End task")}
          </button>
          <button
            className={`toolbar-btn ${compact ? "active" : ""}`}
            onClick={() => setCompact(!compact)}
          >
            <IconLeafPair size={20} />
            {t("Efficiency mode")}
          </button>
        </div>
      </div>

      <div
        className={`process-table ${compact ? "compact" : ""}`}
        style={{ ["--scrollbar-width" as string]: `${scrollbarWidth}px` }}
      >
        <div className="table-head">
          <div className="col col-name" onClick={() => toggleSort("name")}>
            {t("Name")} {sortArrow("name")}
          </div>
          <div className="col col-pid" onClick={() => toggleSort("pid")}>
            PID {sortArrow("pid")}
          </div>
          <div className="col col-cpu" onClick={() => toggleSort("cpu_usage")}>
            <span className="total-value">{stats ? `${stats.cpu_usage.toFixed(0)}%` : "…"}</span>
            <span className="total-label">CPU {sortArrow("cpu_usage")}</span>
          </div>
          <div className="col col-mem" onClick={() => toggleSort("memory")}>
            <span className="total-value">
              {stats ? `${((stats.used_memory / stats.total_memory) * 100).toFixed(0)}%` : "…"}
            </span>
            <span className="total-label">{t("Memory")} {sortArrow("memory")}</span>
          </div>
          <div className="col col-disk" onClick={() => toggleSort("disk_bytes_per_sec")}>
            <span className="total-value">
              {stats ? `${stats.disk_active_percent.toFixed(0)}%` : "…"}
            </span>
            <span className="total-label">{t("Disk")} {sortArrow("disk_bytes_per_sec")}</span>
          </div>
          <div className="col-spacer" />
        </div>

        <div className="table-body">
          {categories.map((category) =>
            category.nameGroups.length === 0 ? null : (
              <div key={category.key} className="group">
                <button
                  className="group-header"
                  onClick={() => toggleGroup(category.key)}
                >
                  <span className="group-header-name">
                    <span className={`chevron ${collapsed[category.key] ? "collapsed" : ""}`}>
                      <IconChevronDown size={12} />
                    </span>
                    {t(category.label)} ({category.nameGroups.length})
                  </span>
                  <span className="group-header-col" style={{ width: 90 }} />
                  <span className="group-header-col" style={{ width: 90 }} />
                  <span className="group-header-col" style={{ width: 120 }} />
                  <span className="group-header-col" style={{ width: 100 }} />
                  <span className="group-header-fill" />
                </button>
                {!collapsed[category.key] &&
                  category.nameGroups.map((ng) => {
                    const isMulti = ng.instances.length > 1;
                    const groupKey = `${category.key}:${ng.name}:${ng.minPid}`;
                    const expanded = expandedNames[groupKey];
                    const isGroupSelected =
                      isMulti &&
                      selection?.kind === "group" &&
                      selection.key === groupKey;
                    const singlePid = ng.instances[0].pid;
                    const isSingleSelected =
                      !isMulti && selection?.kind === "pid" && selection.pid === singlePid;

                    return (
                      <div key={groupKey}>
                        <div
                          className={`row ${isGroupSelected || isSingleSelected ? "selected" : ""}`}
                          onClick={() => {
                            setSelection(
                              isMulti
                                ? { kind: "group", key: groupKey, pids: ng.instances.map((p) => p.pid) }
                                : { kind: "pid", pid: singlePid }
                            );
                            if (isMulti) toggleExpandedName(groupKey);
                          }}
                          onContextMenu={(e) =>
                            openMenu(
                              e,
                              isMulti
                                ? { kind: "group", key: groupKey, pids: ng.instances.map((p) => p.pid) }
                                : { kind: "pid", pid: singlePid }
                            )
                          }
                        >
                          <div className="col col-name">
                            {isMulti ? (
                              <span
                                className={`chevron inline ${expanded ? "" : "collapsed"}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  toggleExpandedName(groupKey);
                                }}
                              >
                                <IconChevronDown size={11} />
                              </span>
                            ) : (
                              <span className="chevron-spacer" />
                            )}
                            <ProcIcon name={ng.name} />
                            {ng.name}
                            {isMulti && ` (${ng.instances.length})`}
                          </div>
                          <div className="col col-pid">{isMulti ? "" : singlePid}</div>
                          <div
                            className="col col-cpu"
                            style={{
                              background: `rgba(0, 120, 212, ${heatAlpha(ng.totalCpu, maxCpu)})`,
                            }}
                          >
                            {ng.totalCpu.toFixed(1)}%
                          </div>
                          <div className="col col-mem">{formatBytes(ng.totalMemory)}</div>
                          <div
                            className="col col-disk"
                            style={{
                              background: `rgba(0, 120, 212, ${heatAlpha(ng.totalDisk, maxDisk)})`,
                            }}
                          >
                            {formatRate(ng.totalDisk)}
                          </div>
                          <div className="col-spacer" />
                        </div>

                        {isMulti &&
                          expanded &&
                          ng.instances.map((p) => {
                            const subSelected = selection?.kind === "pid" && selection.pid === p.pid;
                            return (
                              <div
                                key={p.pid}
                                className={`row sub-row ${subSelected ? "selected" : ""}`}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSelection({ kind: "pid", pid: p.pid });
                                }}
                                onContextMenu={(e) => openMenu(e, { kind: "pid", pid: p.pid })}
                              >
                                <div className="col col-name sub-name">{p.name}</div>
                                <div className="col col-pid">{p.pid}</div>
                                <div
                                  className="col col-cpu"
                                  style={{
                                    background: `rgba(0, 120, 212, ${heatAlpha(p.cpu_usage, maxCpu)})`,
                                  }}
                                >
                                  {p.cpu_usage.toFixed(1)}%
                                </div>
                                <div className="col col-mem">{formatBytes(p.memory)}</div>
                                <div
                                  className="col col-disk"
                                  style={{
                                    background: `rgba(0, 120, 212, ${heatAlpha(p.disk_bytes_per_sec, maxDisk)})`,
                                  }}
                                >
                                  {formatRate(p.disk_bytes_per_sec)}
                                </div>
                                <div className="col-spacer" />
                              </div>
                            );
                          })}
                      </div>
                    );
                  })}
              </div>
            )
          )}
        </div>
      </div>

      {menu && (
        <ContextMenu x={menu.x} y={menu.y}>
          <button
            className="context-menu-item danger"
            onClick={async () => {
              close();
              await endTask();
            }}
          >
            <IconProhibit size={14} />
            {t("End task")}
          </button>
        </ContextMenu>
      )}
    </>
  );
}
