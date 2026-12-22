import { useSyncExternalStore } from "react";

/**
 * Lightweight i18n for the app's own UI strings.
 *
 * The English text is the lookup key, so the source stays readable and an English build keeps
 * working unchanged when a key is missing from the Chinese dictionary. The active language is
 * remembered in localStorage; on a first visit it follows the browser/WebView language
 * (Chinese systems get Chinese, everything else gets English).
 */
export type Lang = "zh" | "en";

const STORAGE_KEY = "otm-lang";

function detectLang(): Lang {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved === "zh" || saved === "en") return saved;
  } catch {
    // Storage can be unavailable (private mode, strict webview settings): fall through.
  }
  const nav = typeof navigator !== "undefined" ? navigator.language || "" : "";
  return nav.toLowerCase().startsWith("zh") ? "zh" : "en";
}

let current: Lang = detectLang();
const listeners = new Set<() => void>();

function applyDocumentLang() {
  if (typeof document !== "undefined") {
    document.documentElement.lang = current === "zh" ? "zh-CN" : "en";
  }
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

export function getLang(): Lang {
  return current;
}

/** Switches the interface language and remembers the choice. */
export function setLang(lang: Lang) {
  if (lang === current) return;
  current = lang;
  try {
    localStorage.setItem(STORAGE_KEY, lang);
  } catch {
    // Not being able to remember the choice shouldn't stop it from applying now.
  }
  applyDocumentLang();
  listeners.forEach((fn) => fn());
}

/** The active language, re-rendering the calling component when it changes. */
export function useLang(): Lang {
  return useSyncExternalStore(subscribe, getLang, getLang);
}

applyDocumentLang();

/** English UI string → Simplified Chinese. Keys must match the source text exactly. */
const ZH: Record<string, string> = {
  // Shell / navigation
  Processes: "进程",
  Performance: "性能",
  "App history": "应用历史记录",
  "Startup apps": "启动应用",
  Users: "用户",
  Details: "详细信息",
  Services: "服务",
  "Disk usage": "磁盘使用情况",
  Settings: "设置",
  "Toggle sidebar": "折叠或展开侧边栏",
  Search: "搜索",
  "Type a name, publisher, or PID...": "输入名称、发布者或 PID…",
  Dismiss: "关闭",
  "Not implemented yet": "尚未实现",

  // End-task failure notices
  "It may belong to another user or need administrator rights.": "它可能属于其他用户，或需要管理员权限。",
  "Couldn't end {name}. {reason}": "无法结束 {name}。{reason}",
  "Couldn't end any of the {count} processes. {reason}": "无法结束这 {count} 个进程中的任何一个。{reason}",
  "Ended {ended} of {total} processes. The others may belong to another user or need administrator rights.":
    "已结束 {total} 个进程中的 {ended} 个。其余进程可能属于其他用户，或需要管理员权限。",

  // Shared buttons / table headers
  "Run new task": "运行新任务",
  "End task": "结束任务",
  "Efficiency mode": "效率模式",
  Name: "名称",
  Memory: "内存",
  Disk: "磁盘",
  Status: "状态",
  "User name": "用户名",
  "CPU time": "CPU 时间",

  // Processes
  Apps: "应用",
  "Background processes": "后台进程",

  // Performance
  Network: "网络",
  "{seconds} seconds": "{seconds} 秒",
  Utilization: "利用率",
  Speed: "速度",
  Cores: "内核",
  "{count} physical": "{count} 个物理内核",
  "Logical processors": "逻辑处理器",
  "Up time": "正常运行时间",
  "% Utilization": "利用率 %",
  "In use": "使用中",
  Total: "总计",
  Available: "可用",
  "Swap used": "交换分区已用",
  "Swap total": "交换分区总计",
  Activity: "活动",
  "Active time": "活动时间",
  Throughput: "吞吐量",
  Read: "读取",
  Write: "写入",
  Type: "类型",
  "Mount point": "挂载点",
  Capacity: "容量",
  Send: "发送",
  Receive: "接收",
  Interface: "接口",

  // Status values (processes, services, scopes, disk kinds)
  Running: "正在运行",
  Stopped: "已停止",
  Failed: "失败",
  Paused: "已暂停",
  Starting: "正在启动",
  Stopping: "正在停止",
  Run: "正在运行",
  Sleep: "睡眠",
  Sleeping: "睡眠",
  Idle: "空闲",
  Stop: "停止",
  Start: "启动",
  Zombie: "僵尸",
  Tracing: "跟踪中",
  Dead: "已终止",
  Wakekill: "唤醒终止",
  Waking: "正在唤醒",
  Parked: "已挂起",
  LockBlocked: "锁阻塞",
  UninterruptibleDiskSleep: "不可中断磁盘睡眠",
  Unknown: "未知",
  System: "系统",
  User: "用户",

  // Users
  Disconnect: "断开连接",
  "Manage user accounts": "管理用户帐户",

  // Startup apps
  Publisher: "发布者",
  "Startup impact": "启动影响",
  Enabled: "已启用",
  Disabled: "已禁用",
  Enable: "启用",
  Disable: "禁用",
  High: "高",
  Medium: "中",
  Low: "低",
  None: "无",
  "Couldn't load startup apps.": "无法加载启动应用。",
  "Loading startup apps…": "正在加载启动应用…",
  "No startup apps found.": "未找到启动应用。",

  // Services
  Scope: "范围",
  Description: "描述",
  "{count} failed": "{count} 个失败",
  "Units that failed to start or crashed": "启动失败或崩溃的服务单元",
  "Couldn't load services.": "无法加载服务。",
  "Loading services…": "正在加载服务…",
  "No services found.": "未找到服务。",

  // App history
  "CPU time accumulated since this app was opened ({date}).": "自本应用打开以来累计的 CPU 时间（{date}）。",
  "Delete usage history": "删除使用历史记录",
  "Still gathering data…": "仍在收集数据…",

  // Disk usage
  "Home folder": "主文件夹",
  "Home folder, or type a path": "主文件夹，或输入路径",
  "Folder to scan": "要扫描的文件夹",
  Location: "位置",
  Scan: "扫描",
  "Scanning…": "正在扫描…",
  "Scanning… {files} files": "正在扫描… {files} 个文件",
  "{files} files": "{files} 个文件",
  "{count} folder couldn't be read": "{count} 个文件夹无法读取",
  "{count} folders couldn't be read": "{count} 个文件夹无法读取",
  "Stopped early — sizes are partial": "提前停止 — 大小为部分结果",
  "See what's using your disk": "查看是什么占用了你的磁盘空间",
  "Scanning your home folder. A whole drive can take a minute.": "正在扫描主文件夹。扫描整个驱动器可能需要一分钟。",
  "Pick a drive or folder above and press Scan.": "在上方选择一个驱动器或文件夹，然后点击“扫描”。",
  Size: "大小",
  "% of folder": "占文件夹",
  Files: "文件数",
  Extension: "扩展名",
  "(no extension)": "(无扩展名)",
  "Treemap of disk usage": "磁盘使用情况矩形树图",
  "Scan this folder": "扫描此文件夹",
  "Show in file manager": "在文件管理器中显示",
  "Copy path": "复制路径",
  "{percent}% of all file bytes": "占所有文件字节的 {percent}%",
  "{count} smaller items": "{count} 个较小项目",

  // Settings
  Language: "语言",
  "Interface language": "界面语言",
  "Choose the language used by the interface. Changes apply immediately.": "选择界面使用的语言，更改立即生效。",
  "Simplified Chinese": "简体中文",
};

/**
 * Translates `key` into the active language, filling `{name}` placeholders from `vars`.
 * Unknown keys fall back to the English source text.
 */
export function t(key: string, vars?: Record<string, string | number>): string {
  const text = current === "zh" ? (ZH[key] ?? key) : key;
  if (!vars) return text;
  return text.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match
  );
}

/** Hook form of `t`: the component re-renders when the language is switched. */
export function useT(): typeof t {
  useLang();
  return t;
}