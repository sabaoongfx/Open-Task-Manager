import { extensionOf } from "./format";
import type { DiskNode, DiskScan, ExtensionStat, ServiceInfo, Snapshot, StartupAppInfo } from "./types";

interface Seed {
  pid: number;
  name: string;
  baseCpu: number;
  baseMem: number;
  baseDisk: number;
  user: string;
}

function mb(n: number) {
  return n * 1024 * 1024;
}

let seedState: Seed[] = [
  { pid: 1000, name: "Google Chrome", baseCpu: 8, baseMem: mb(900), baseDisk: mb(0.4), user: "sabaoongfx" },
  { pid: 1001, name: "Google Chrome", baseCpu: 3, baseMem: mb(320), baseDisk: mb(0.1), user: "sabaoongfx" },
  { pid: 1002, name: "Google Chrome", baseCpu: 1.5, baseMem: mb(210), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1003, name: "Google Chrome", baseCpu: 0.4, baseMem: mb(180), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1004, name: "Google Chrome", baseCpu: 0.2, baseMem: mb(160), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1007, name: "Microsoft Edge", baseCpu: 3, baseMem: mb(300), baseDisk: mb(0.05), user: "sabaoongfx" },
  { pid: 1008, name: "Microsoft Edge", baseCpu: 0.9, baseMem: mb(140), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1014, name: "Notepad", baseCpu: 0, baseMem: mb(17), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1021, name: "Open Task Manager", baseCpu: 1.3, baseMem: mb(57), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1028, name: "Visual Studio Code", baseCpu: 0.1, baseMem: mb(219), baseDisk: mb(0.02), user: "sabaoongfx" },
  { pid: 1035, name: "Spotify", baseCpu: 0.1, baseMem: mb(786), baseDisk: mb(0.15), user: "sabaoongfx" },
  { pid: 1042, name: "Antimalware Service Executable", baseCpu: 0.1, baseMem: mb(12), baseDisk: mb(0.3), user: "SYSTEM" },
  { pid: 1049, name: "System", baseCpu: 0.2, baseMem: mb(4), baseDisk: mb(0.05), user: "SYSTEM" },
  { pid: 1056, name: "svchost.exe", baseCpu: 0.6, baseMem: mb(2), baseDisk: 0, user: "SYSTEM" },
  { pid: 1057, name: "svchost.exe", baseCpu: 0.1, baseMem: mb(3), baseDisk: 0, user: "SYSTEM" },
  { pid: 1058, name: "svchost.exe", baseCpu: 0.1, baseMem: mb(5), baseDisk: 0, user: "LOCAL SERVICE" },
  { pid: 1063, name: "crashpad_handler", baseCpu: 0.1, baseMem: mb(3), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1064, name: "crashpad_handler", baseCpu: 0.1, baseMem: mb(1), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1070, name: "COM Surrogate", baseCpu: 0.2, baseMem: mb(30), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1071, name: "COM Surrogate", baseCpu: 0.1, baseMem: mb(2), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1077, name: "Registry", baseCpu: 0.4, baseMem: mb(8), baseDisk: 0, user: "SYSTEM" },
  { pid: 1084, name: "Runtime Broker", baseCpu: 0.3, baseMem: mb(8), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1091, name: "Desktop Window Manager", baseCpu: 0.4, baseMem: mb(8), baseDisk: 0, user: "sabaoongfx" },
  { pid: 1098, name: "Explorer", baseCpu: 0.5, baseMem: mb(8), baseDisk: mb(0.02), user: "sabaoongfx" },
];

export function isTauri(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/** Like the real app run as a normal user: other accounts' processes can't be ended. */
export function mockKill(pid: number) {
  const seed = seedState.find((p) => p.pid === pid);
  if (!seed || seed.user !== "sabaoongfx") return false;
  seedState = seedState.filter((p) => p.pid !== pid);
  return true;
}

let appCpuSeconds: Record<string, number> = {};

const MOCK_LOGICAL_CORES = 16;

export function mockResetAppHistory() {
  appCpuSeconds = {};
}

export function mockServices(): ServiceInfo[] {
  // Shaped like the Linux output: failed units first, then system, then user.
  return [
    { name: "backup-home", description: "Nightly home folder backup", scope: "User", status: "Failed" },
    { name: "cups-browsed", description: "Make remote CUPS printers available locally", scope: "System", status: "Failed" },
    { name: "NetworkManager", description: "Network Manager", scope: "System", status: "Running" },
    { name: "bluetooth", description: "Bluetooth service", scope: "System", status: "Stopped" },
    { name: "cups", description: "CUPS Scheduler", scope: "System", status: "Running" },
    { name: "docker", description: "Docker Application Container Engine", scope: "System", status: "Stopped" },
    { name: "systemd-journald", description: "Journal Service", scope: "System", status: "Running" },
    { name: "systemd-resolved", description: "Network Name Resolution", scope: "System", status: "Running" },
    { name: "ssh-agent", description: "OpenSSH key agent", scope: "User", status: "Running" },
    { name: "pipewire", description: "PipeWire Multimedia Service", scope: "User", status: "Running" },
    { name: "syncthing", description: "Syncthing file synchronisation", scope: "User", status: "Stopped" },
  ];
}

export function mockStartupApps(): StartupAppInfo[] {
  return [
    { id: "Google Chrome", name: "Google Chrome", publisher: "Google LLC", enabled: true },
    { id: "Microsoft Edge", name: "Microsoft Edge", publisher: "Microsoft Corporation", enabled: true },
    { id: "Spotify", name: "Spotify", publisher: "Spotify AB", enabled: true },
    { id: "Visual Studio Code", name: "Visual Studio Code", publisher: "Microsoft Corporation", enabled: false },
    { id: "Steam", name: "Steam", publisher: "Valve Corporation", enabled: false },
    { id: "Discord", name: "Discord", publisher: "Discord Inc.", enabled: true },
    { id: "OneDrive", name: "OneDrive", publisher: "Microsoft Corporation", enabled: true },
    { id: "NVIDIA GeForce Experience", name: "NVIDIA GeForce Experience", publisher: "NVIDIA Corporation", enabled: false },
  ];
}

export function mockSnapshot(): Snapshot {
  const processes = seedState.map((p) => ({
    pid: p.pid,
    name: p.name,
    cpu_usage: Math.max(0, p.baseCpu + (Math.random() - 0.5) * p.baseCpu * 0.4),
    memory: Math.max(0, p.baseMem + (Math.random() - 0.5) * p.baseMem * 0.05),
    disk_bytes_per_sec: Math.max(0, p.baseDisk + (Math.random() - 0.5) * (p.baseDisk || 1) * 0.6),
    status: "Running",
    publisher: mockPublisher(p.name),
    user_name: p.user,
  }));

  for (const p of processes) {
    appCpuSeconds[p.name] = (appCpuSeconds[p.name] ?? 0) + (p.cpu_usage / 100) * 1.5;
  }
  const app_history = Object.entries(appCpuSeconds)
    .map(([name, cpu_seconds]) => ({ name, cpu_seconds }))
    .sort((a, b) => b.cpu_seconds - a.cpu_seconds);

  const totalMemory = 16 * 1024 * 1024 * 1024;
  const usedMemory = seedState.reduce((sum, p) => sum + p.baseMem, 0) * 1.3;
  const cpu = Math.min(
    100,
    seedState.reduce((sum, p) => sum + p.baseCpu, 0) + Math.random() * 3
  );

  const totalDisk = processes.reduce((sum, p) => sum + p.disk_bytes_per_sec, 0);

  return {
    processes,
    app_history,
    stats: {
      cpu_usage: cpu,
      cpu_cores: Array.from({ length: MOCK_LOGICAL_CORES }, (_, i) =>
        Math.min(100, Math.max(0, cpu + (Math.sin(i * 1.7) * 18) + (Math.random() - 0.5) * 12))
      ),
      total_memory: totalMemory,
      used_memory: usedMemory,
      total_swap: mb(4096),
      used_swap: mb(320) + Math.random() * mb(40),
      disk_bytes_per_sec: totalDisk,
      disk_read_bytes_per_sec: totalDisk * 0.7,
      disk_write_bytes_per_sec: totalDisk * 0.3,
      disk_active_percent: Math.min(100, 8 + Math.random() * 10),
      uptime_secs: 5025,
      process_count: processes.length,
      cpu_info: {
        brand: "AMD Ryzen 7 5800H",
        frequency_mhz: 3200 + Math.round(Math.random() * 600),
        physical_cores: 8,
        logical_cores: MOCK_LOGICAL_CORES,
      },
      disks: [
        {
          name: "nvme0n1",
          mount_point: "/",
          kind: "SSD",
          total_bytes: 512 * 1024 * 1024 * 1024,
          available_bytes: 210 * 1024 * 1024 * 1024,
          active_percent: Math.min(100, 8 + Math.random() * 10),
        },
      ],
      network_interfaces: [
        {
          name: "wlan0",
          rx_bytes_per_sec: mb(1.2) + Math.random() * mb(0.6),
          tx_bytes_per_sec: mb(0.15) + Math.random() * mb(0.1),
        },
      ],
      network_rx_bytes_per_sec: mb(1.2) + Math.random() * mb(0.6),
      network_tx_bytes_per_sec: mb(0.15) + Math.random() * mb(0.1),
    },
  };
}

function mockFile(name: string, sizeMb: number): DiskNode {
  return { name, kind: "file", size: mb(sizeMb), files: 1, children: [] };
}

function mockDir(name: string, children: DiskNode[]): DiskNode {
  const sorted = [...children].sort((a, b) => b.size - a.size);
  return {
    name,
    kind: "dir",
    size: sorted.reduce((sum, c) => sum + c.size, 0),
    files: sorted.reduce((sum, c) => sum + c.files, 0),
    children: sorted,
  };
}

function mockSeries(prefix: string, ext: string, count: number, baseMb: number): DiskNode[] {
  return Array.from({ length: count }, (_, i) =>
    mockFile(`${prefix}-${String(i + 1).padStart(3, "0")}.${ext}`, baseMb * (1 + ((i * 37) % 11) / 5))
  );
}

function mockOther(count: number, sizeMb: number): DiskNode {
  return { name: `${count} smaller items`, kind: "other", size: mb(sizeMb), files: count, children: [] };
}

let mockScanFiles = 0;

// A made-up home folder (never the real machine's), the same shape `scan_disk` returns.
export async function mockDiskScan(path: string | null): Promise<DiskScan> {
  const rootPath = path || "/home/user";
  mockScanFiles = 0;
  for (let i = 0; i < 4; i++) {
    await new Promise((r) => setTimeout(r, 150));
    mockScanFiles += 31_000;
  }
  const root = mockDir(rootPath, [
    mockDir("Videos", [
      mockDir("Holiday 2025", mockSeries("clip", "mp4", 14, 850)),
      mockFile("Big Buck Bunny.mkv", 4200),
      mockFile("screen-recording.webm", 1800),
    ]),
    mockDir("Games", [
      mockDir("SteamLibrary", [
        mockDir("Portal 2", [...mockSeries("pak", "vpk", 20, 380), mockOther(812, 240)]),
        mockDir("Celeste", [mockFile("Celeste.bin", 1200), ...mockSeries("audio", "bank", 6, 90)]),
      ]),
    ]),
    mockDir("Pictures", [
      mockDir("Camera", mockSeries("IMG", "jpg", 60, 6)),
      mockDir("Raw", mockSeries("DSC", "raw", 30, 28)),
      mockOther(2140, 310),
    ]),
    mockDir("Documents", [
      mockDir("Projects", [
        mockDir("open-task-manager", [
          mockDir("node_modules", [mockOther(18_430, 420)]),
          mockDir("target", [mockFile("otm", 18), mockOther(5_210, 1900)]),
        ]),
      ]),
      mockDir("Invoices", mockSeries("invoice", "pdf", 40, 0.8)),
      mockFile("thesis.docx", 45),
    ]),
    mockDir("Music", [
      mockDir("Albums", mockSeries("track", "flac", 48, 32)),
      mockDir("Podcasts", mockSeries("episode", "mp3", 25, 55)),
    ]),
    mockDir(".cache", [
      mockDir("mozilla", [mockOther(9_800, 950)]),
      mockDir("yarn", [mockOther(12_100, 1400)]),
    ]),
    mockDir("Downloads", [
      mockFile("ubuntu-24.04-desktop-amd64.iso", 5800),
      mockFile("archlinux-x86_64.iso", 1150),
      ...mockSeries("setup", "zip", 8, 120),
    ]),
    mockFile(".bash_history", 0.2),
  ]);

  const byExt = new Map<string, ExtensionStat>();
  (function tally(node: DiskNode) {
    if (node.kind === "dir") return node.children.forEach(tally);
    if (node.kind !== "file") return;
    const ext = extensionOf(node.name);
    const stat = byExt.get(ext) ?? { ext, size: 0, files: 0 };
    stat.size += node.size;
    stat.files += 1;
    byExt.set(ext, stat);
  })(root);
  const extensions = [...byExt.values()].sort((a, b) => b.size - a.size);

  return { path: rootPath, root, extensions, errors: path ? 0 : 3, cancelled: false };
}

export function mockDiskScanProgress(): number {
  return mockScanFiles;
}

function mockPublisher(name: string): string | null {
  if (name.startsWith("Google")) return "Google LLC";
  if (name.startsWith("Microsoft") || name === "Visual Studio Code") return "Microsoft Corporation";
  if (name === "Spotify") return "Spotify AB";
  return null;
}
