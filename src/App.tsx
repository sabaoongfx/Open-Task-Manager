import { useEffect, useMemo, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import "./App.css";
import type { AppHistoryEntry, ProcessInfo, Snapshot, SystemStats } from "./types";
import { isTauri, mockKill, mockResetAppHistory, mockSnapshot } from "./mockData";
import PerformancePane, { type PerfHistory, HISTORY_LEN, POLL_MS } from "./Performance";
import ProcessesPane, { useProcessTableState } from "./Processes";
import DetailsPane from "./Details";
import UsersPane from "./Users";
import StartupAppsPane from "./StartupApps";
import ServicesPane from "./Services";
import AppHistoryPane from "./AppHistory";
import DiskUsagePane from "./DiskUsage";
import SettingsPane from "./Settings";
import { t, useT } from "./i18n";
import { measureScrollbarWidth } from "./scrollbar";
import {
  IconDetails,
  IconDisk,
  IconHistory,
  IconMenu,
  IconPerformance,
  IconProcesses,
  IconSearch,
  IconServices,
  IconSettings,
  IconStartup,
  IconUsers,
} from "./icons";

const NAV_ITEMS = [
  { key: "processes", label: "Processes", icon: IconProcesses },
  { key: "performance", label: "Performance", icon: IconPerformance },
  { key: "history", label: "App history", icon: IconHistory },
  { key: "startup", label: "Startup apps", icon: IconStartup },
  { key: "users", label: "Users", icon: IconUsers },
  { key: "details", label: "Details", icon: IconDetails },
  { key: "services", label: "Services", icon: IconServices },
  { key: "disk", label: "Disk usage", icon: IconDisk },
];

const SEARCHABLE_TABS = ["processes", "details", "services"];

/** What to tell the user when some of `pids` couldn't be ended, or null when all of them were. */
function endFailureMessage(pids: number[], endedCount: number, processes: ProcessInfo[]): string | null {
  const failed = pids.length - endedCount;
  if (failed === 0) return null;
  const reason = t("It may belong to another user or need administrator rights.");
  if (pids.length === 1) {
    const name = processes.find((p) => p.pid === pids[0])?.name ?? `PID ${pids[0]}`;
    return t("Couldn't end {name}. {reason}", { name, reason });
  }
  if (endedCount === 0) {
    return t("Couldn't end any of the {count} processes. {reason}", { count: pids.length, reason });
  }
  return t("Ended {ended} of {total} processes. The others may belong to another user or need administrator rights.", {
    ended: endedCount,
    total: pids.length,
  });
}

function App() {
  const t = useT();
  const [activeTab, setActiveTab] = useState("processes");
  const [processes, setProcesses] = useState<ProcessInfo[]>([]);
  const [stats, setStats] = useState<SystemStats | null>(null);
  const [filter, setFilter] = useState("");
  const processView = useProcessTableState();
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [history, setHistory] = useState<PerfHistory>({ cpu: [], memory: [], disk: [], network: [], cores: [] });
  const [appHistory, setAppHistory] = useState<AppHistoryEntry[]>([]);
  const [scrollbarWidth, setScrollbarWidth] = useState(0);
  const [diskOpened, setDiskOpened] = useState(false);
  const [endNotice, setEndNotice] = useState<string | null>(null);

  useEffect(() => setScrollbarWidth(measureScrollbarWidth()), []);

  useEffect(() => {
    let cancelled = false;

    async function poll() {
      const snapshot = isTauri() ? await invoke<Snapshot>("get_snapshot") : mockSnapshot();

      if (!cancelled) {
        setProcesses(snapshot.processes);
        setStats(snapshot.stats);
        setAppHistory(snapshot.app_history);
        setHistory((prev) => ({
          cores: snapshot.stats.cpu_cores.map((usage, i) => [...(prev.cores[i] ?? []), usage].slice(-HISTORY_LEN)),
          cpu: [...prev.cpu, snapshot.stats.cpu_usage].slice(-HISTORY_LEN),
          memory: [
            ...prev.memory,
            (snapshot.stats.used_memory / snapshot.stats.total_memory) * 100,
          ].slice(-HISTORY_LEN),
          disk: [...prev.disk, snapshot.stats.disk_bytes_per_sec].slice(-HISTORY_LEN),
          network: [
            ...prev.network,
            snapshot.stats.network_rx_bytes_per_sec + snapshot.stats.network_tx_bytes_per_sec,
          ].slice(-HISTORY_LEN),
        }));
      }
    }

    // Stop polling while the window is minimized or hidden, so the app costs next to nothing in
    // the background. The first snapshot after coming back averages over the whole gap, so
    // rates and App history stay correct. Two signals, because neither covers every platform:
    // - visibilitychange: X11, Windows, macOS.
    // - requestAnimationFrame: on Wayland a window never learns it was minimized, but the
    //   compositor stops sending it frames, so a poll that waits for the next frame never runs.
    let interval: ReturnType<typeof setInterval> | undefined;
    let frame: number | undefined;
    function pollOnNextFrame() {
      if (frame !== undefined) return; // still waiting for a frame: the window isn't being shown
      frame = requestAnimationFrame(() => {
        frame = undefined;
        poll();
      });
    }
    function start() {
      if (interval !== undefined) return;
      pollOnNextFrame();
      interval = setInterval(pollOnNextFrame, POLL_MS);
    }
    function stop() {
      clearInterval(interval);
      interval = undefined;
      if (frame !== undefined) cancelAnimationFrame(frame);
      frame = undefined;
    }
    function onVisibilityChange() {
      if (document.hidden) stop();
      else start();
    }
    if (!document.hidden) start();
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      cancelled = true;
      stop();
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, []);

  // A stable list for the Disk usage pane: it only changes when drives are added or removed,
  // not on every 1.5s snapshot.
  const mountKey = [...new Set((stats?.disks ?? []).map((d) => d.mount_point))].sort().join("\n");
  const mountPoints = useMemo(() => (mountKey ? mountKey.split("\n") : []), [mountKey]);

  // A notice about a task that couldn't be ended hides itself after a while.
  useEffect(() => {
    if (!endNotice) return;
    const timer = setTimeout(() => setEndNotice(null), 8000);
    return () => clearTimeout(timer);
  }, [endNotice]);

  async function killPid(pid: number): Promise<boolean> {
    return isTauri() ? await invoke<boolean>("kill_process", { pid }) : mockKill(pid);
  }

  async function endPids(pids: number[]) {
    const results = await Promise.all(pids.map(killPid));
    const ended = pids.filter((_, i) => results[i]);
    // Only rows whose process really ended leave the list; the rest would just come back on
    // the next poll with no explanation.
    setProcesses((prev) => prev.filter((p) => !ended.includes(p.pid)));
    setEndNotice(endFailureMessage(pids, ended.length, processes));
  }

  async function resetAppHistory() {
    if (isTauri()) {
      await invoke("reset_app_history");
    } else {
      mockResetAppHistory();
    }
    setAppHistory((prev) => prev.map((e) => ({ ...e, cpu_seconds: 0 })));
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${sidebarCollapsed ? "collapsed" : ""}`}>
        <div className="sidebar-brand">
          <button
            className="menu-btn"
            aria-label={t("Toggle sidebar")}
            onClick={() => setSidebarCollapsed(!sidebarCollapsed)}
          >
            <IconMenu />
          </button>
          {/* The desktop window's title bar already shows the logo and name. */}
          {!isTauri() && (
            <span className="brand-title">
              <img className="brand-logo" src="open%20task%20manager.svg" alt="" />
              <span className="brand-text">Open Task Manager</span>
            </span>
          )}
        </div>
        <nav>
          {NAV_ITEMS.map((item) => (
            <button
              key={item.key}
              className={`nav-item ${activeTab === item.key ? "active" : ""}`}
              onClick={() => {
                setActiveTab(item.key);
                if (item.key === "disk") setDiskOpened(true);
              }}
              title={sidebarCollapsed ? t(item.label) : undefined}
            >
              <item.icon />
              <span className="nav-label">{t(item.label)}</span>
            </button>
          ))}
        </nav>
        <button
          className={`nav-item settings ${activeTab === "settings" ? "active" : ""}`}
          onClick={() => setActiveTab("settings")}
          title={sidebarCollapsed ? t("Settings") : undefined}
        >
          <IconSettings />
          <span className="nav-label">{t("Settings")}</span>
        </button>
      </aside>

      <main className="main-panel">
        <label className="top-search">
          <IconSearch size={14} />
          <input
            aria-label={t("Search")}
            placeholder={t("Type a name, publisher, or PID...")}
            value={filter}
            disabled={!SEARCHABLE_TABS.includes(activeTab)}
            onChange={(e) => setFilter(e.currentTarget.value)}
          />
        </label>
        {endNotice && (
          <div className="end-notice" role="alert">
            <span>{endNotice}</span>
            <button className="end-notice-close" aria-label={t("Dismiss")} onClick={() => setEndNotice(null)}>
              ×
            </button>
          </div>
        )}
        <div className="content-card">
        {activeTab === "performance" ? (
          <PerformancePane stats={stats} history={history} />
        ) : activeTab === "details" ? (
          <DetailsPane processes={processes} filter={filter} onEndTask={endPids} />
        ) : activeTab === "users" ? (
          <UsersPane processes={processes} stats={stats} onEndTask={endPids} />
        ) : activeTab === "startup" ? (
          <StartupAppsPane processes={processes} />
        ) : activeTab === "services" ? (
          <ServicesPane filter={filter} />
        ) : activeTab === "disk" ? null /* rendered below, kept mounted */ : activeTab === "history" ? (
          <AppHistoryPane entries={appHistory} onDeleteHistory={resetAppHistory} />
        ) : activeTab === "processes" ? (
          <ProcessesPane
            processes={processes}
            stats={stats}
            filter={filter}
            view={processView}
            onEndTask={endPids}
          />
        ) : activeTab === "settings" ? (
          <SettingsPane />
        ) : (
          <div className="placeholder-pane">
            <p>{NAV_ITEMS.find((n) => n.key === activeTab)?.label ?? ""}</p>
            <span>{t("Not implemented yet")}</span>
          </div>
        )}
        {/* Kept mounted (just hidden) after the first visit, so a scan and its open folders
            survive tab switches. */}
        {diskOpened && (
          <div style={{ display: activeTab === "disk" ? "contents" : "none" }}>
            <DiskUsagePane active={activeTab === "disk"} mountPoints={mountPoints} scrollbarWidth={scrollbarWidth} />
          </div>
        )}
        </div>
      </main>
    </div>
  );
}

export default App;
