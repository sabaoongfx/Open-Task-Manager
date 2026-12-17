//! System data collection shared by the Tauri GUI (`src-tauri`) and the terminal UI (`tui`).

use serde::Serialize;
#[cfg(target_os = "linux")]
use std::collections::BTreeMap;
use std::collections::HashMap;
use std::time::Instant;
use sysinfo::{DiskKind, Disks, Networks, Pid, ProcessRefreshKind, System, UpdateKind, Users};

mod disk_usage;
#[cfg(windows)]
mod publisher;
#[cfg(windows)]
mod services;
#[cfg(windows)]
mod startup;
pub use disk_usage::{home_dir, scan_disk_usage, DiskNode, DiskScan, ExtensionStat, NodeKind, ScanProgress};

#[cfg(target_os = "linux")]
fn read_disk_io_ticks() -> HashMap<String, u64> {
    let mut map = HashMap::new();
    if let Ok(content) = std::fs::read_to_string("/proc/diskstats") {
        for line in content.lines() {
            let fields: Vec<&str> = line.split_whitespace().collect();
            if fields.len() >= 13 {
                if let Ok(io_ticks_ms) = fields[12].parse::<u64>() {
                    map.insert(fields[2].to_string(), io_ticks_ms);
                }
            }
        }
    }
    map
}

#[cfg(not(target_os = "linux"))]
fn read_disk_io_ticks() -> HashMap<String, u64> {
    HashMap::new()
}

#[derive(Serialize, Clone)]
pub struct ProcessInfo {
    pub pid: u32,
    pub name: String,
    /// Percent of the whole CPU (all cores), like Windows Task Manager: every process together
    /// adds up to at most the system-wide `SystemStats::cpu_usage`.
    pub cpu_usage: f32,
    pub memory: u64,
    pub disk_bytes_per_sec: f64,
    pub status: String,
    pub user_name: Option<String>,
    /// Company that made the program. Windows only.
    pub publisher: Option<String>,
}

#[derive(Serialize, Clone)]
pub struct CpuInfo {
    pub brand: String,
    pub frequency_mhz: u64,
    pub physical_cores: usize,
    pub logical_cores: usize,
}

#[derive(Serialize, Clone)]
pub struct DiskInfo {
    pub name: String,
    pub mount_point: String,
    pub kind: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub active_percent: f64,
}

#[derive(Serialize, Clone)]
pub struct NetworkInterface {
    pub name: String,
    pub rx_bytes_per_sec: f64,
    pub tx_bytes_per_sec: f64,
}

#[derive(Serialize, Clone)]
pub struct SystemStats {
    pub cpu_usage: f32,
    /// Utilization of each logical processor, 0-100, in CPU order.
    pub cpu_cores: Vec<f32>,
    pub total_memory: u64,
    pub used_memory: u64,
    pub total_swap: u64,
    pub used_swap: u64,
    /// Read plus written bytes per second, all processes.
    pub disk_bytes_per_sec: f64,
    pub disk_read_bytes_per_sec: f64,
    pub disk_write_bytes_per_sec: f64,
    pub disk_active_percent: f64,
    pub network_rx_bytes_per_sec: f64,
    pub network_tx_bytes_per_sec: f64,
    pub uptime_secs: u64,
    pub process_count: usize,
    pub cpu_info: CpuInfo,
    pub disks: Vec<DiskInfo>,
    pub network_interfaces: Vec<NetworkInterface>,
}

#[derive(Serialize, Clone)]
pub struct AppHistoryEntry {
    pub name: String,
    pub cpu_seconds: f64,
}

#[derive(Serialize, Clone)]
pub struct Snapshot {
    pub processes: Vec<ProcessInfo>,
    pub stats: SystemStats,
    pub app_history: Vec<AppHistoryEntry>,
}

#[derive(Serialize, Clone)]
pub struct ServiceInfo {
    pub name: String,
    pub description: String,
    /// "System" or "User" (the systemd manager the unit belongs to). Always "System" on Windows.
    pub scope: String,
    /// "Running", "Stopped" or "Failed"; on Windows also "Paused", "Starting" or "Stopping".
    pub status: String,
}

#[derive(Serialize, Clone)]
pub struct StartupAppInfo {
    /// Unique per entry: two entries can share a name.
    pub id: String,
    pub name: String,
    pub publisher: String,
    pub enabled: bool,
}

#[cfg(target_os = "linux")]
pub fn prettify_process_name(raw: &str) -> String {
    // Linux process names come from /proc/[pid]/comm: always lowercase,
    // often hyphenated (e.g. "chromium", "task-manager"), unlike Windows/macOS
    // exe names which are usually already properly cased.
    if raw.is_empty() || raw.chars().any(|c| c.is_uppercase()) {
        return raw.to_string();
    }
    let pretty = raw
        .split(['-', '_'])
        .filter(|s| !s.is_empty())
        .map(|word| {
            let mut chars = word.chars();
            match chars.next() {
                Some(first) => first.to_uppercase().collect::<String>() + chars.as_str(),
                None => String::new(),
            }
        })
        .collect::<Vec<_>>()
        .join(" ");
    // A name of only separators ("_" is a real one) would otherwise become an empty row.
    if pretty.is_empty() { raw.to_string() } else { pretty }
}

#[cfg(not(target_os = "linux"))]
pub fn prettify_process_name(raw: &str) -> String {
    raw.to_string()
}

/// Linux cuts a process's name to 15 bytes ("WebKitWebProces", "open-task-manag"). Finds the full
/// one: the executable's file name, or failing that (other users' executables can't be read) the
/// command line, which anyone can read. `Monitor` caches the answer per process.
#[cfg(target_os = "linux")]
fn full_process_name(p: &sysinfo::Process, cut: &str) -> String {
    let exe = p.exe().and_then(|e| e.file_name()).map(|f| f.to_string_lossy().into_owned());
    let args: Vec<String> = std::fs::read(format!("/proc/{}/cmdline", p.pid()))
        .map(|raw| raw.split(|&b| b == 0).map(|a| String::from_utf8_lossy(a).into_owned()).collect())
        .unwrap_or_default();
    pick_full_name(cut, exe.as_deref(), &args)
}

/// The first candidate that starts with the cut name: the executable's file name, then the file
/// name of each of the first few command-line words. Words after the first matter for scripts:
/// `/usr/bin/python3 /opt/x/chrome-remote-desktop` runs as python3 but is named after the script.
#[cfg(target_os = "linux")]
fn pick_full_name(cut: &str, exe: Option<&str>, args: &[String]) -> String {
    let words = args.iter().take(4).filter(|a| !a.starts_with('-')).map(|a| a.rsplit('/').next().unwrap_or(a));
    exe.into_iter()
        .chain(words)
        .map(|name| name.trim_end_matches(" (deleted)"))
        .find(|name| name.starts_with(cut))
        .unwrap_or(cut)
        .to_string()
}

/// A process's private resident memory (`RssAnon` in `/proc/<pid>/status`, readable for every
/// user's processes). sysinfo's figure is the whole resident set, which counts shared libraries
/// and mapped files once per process that maps them, so a browser's dozens of processes added up
/// to more than double its real use. Private memory is what Windows Task Manager shows too.
#[cfg(target_os = "linux")]
fn private_memory(pid: u32) -> Option<u64> {
    parse_rss_anon(&std::fs::read_to_string(format!("/proc/{pid}/status")).ok()?)
}

#[cfg(target_os = "linux")]
fn parse_rss_anon(status: &str) -> Option<u64> {
    let line = status.lines().find_map(|l| l.strip_prefix("RssAnon:"))?;
    let kib: u64 = line.split_whitespace().next()?.parse().ok()?;
    Some(kib * 1024)
}

fn disk_kind_name(kind: DiskKind) -> String {
    match kind {
        DiskKind::HDD => "HDD".to_string(),
        DiskKind::SSD => "SSD".to_string(),
        DiskKind::Unknown(_) => "Unknown".to_string(),
    }
}

/// Owns the `sysinfo` handles plus the bits of state that turn cumulative counters into
/// per-second rates (last refresh time, previous disk io ticks) and the running per-app CPU
/// time totals behind App history. Call `snapshot()` on a fixed interval.
pub struct Monitor {
    sys: System,
    networks: Networks,
    disks: Disks,
    users: Users,
    disk_io_prev: HashMap<String, u64>,
    last_refresh: Instant,
    /// When the account list was last re-read; accounts rarely change, so not every snapshot.
    users_refreshed: Instant,
    app_cpu_seconds: HashMap<String, f64>,
    /// Full names of processes whose name Linux cut to 15 bytes, keyed by (pid, start time) so a
    /// reused pid never inherits another process's name.
    full_names: HashMap<(u32, u64), String>,
    /// Publisher of each executable seen so far, so each file is read once.
    #[cfg(windows)]
    publishers: HashMap<std::path::PathBuf, Option<String>>,
}

/// How often `snapshot()` re-reads the list of user accounts.
const USERS_REFRESH_INTERVAL: std::time::Duration = std::time::Duration::from_secs(60);

impl Default for Monitor {
    fn default() -> Self {
        Self::new()
    }
}

/// What each snapshot reads per process: the same as sysinfo's `refresh_processes`, minus threads.
fn process_refresh_kind() -> ProcessRefreshKind {
    ProcessRefreshKind::nothing()
        .with_memory()
        .with_cpu()
        .with_disk_usage()
        .with_exe(UpdateKind::OnlyIfNotSet)
        .with_user(UpdateKind::OnlyIfNotSet)
        .without_tasks()
}

impl Monitor {
    /// Panics where sysinfo can't read this system; frontends should use `try_new`.
    pub fn new() -> Self {
        Self::try_new().unwrap_or_else(|e| panic!("{e}"))
    }

    /// Like `new`, but says what sysinfo can't read instead of panicking.
    pub fn try_new() -> Result<Self, String> {
        let unsupported = |what: &'static str| move |e: sysinfo::Error| format!("can't read {what} on this system: {e}");
        Ok(Monitor {
            sys: System::new_all().map_err(unsupported("system info"))?,
            networks: Networks::new_with_refreshed_list().map_err(unsupported("network interfaces"))?,
            disks: Disks::new_with_refreshed_list().map_err(unsupported("disks"))?,
            users: Users::new_with_refreshed_list().map_err(unsupported("user accounts"))?,
            disk_io_prev: HashMap::new(),
            last_refresh: Instant::now(),
            users_refreshed: Instant::now(),
            app_cpu_seconds: HashMap::new(),
            full_names: HashMap::new(),
            #[cfg(windows)]
            publishers: HashMap::new(),
        })
    }

    pub fn snapshot(&mut self) -> Snapshot {
        let Monitor {
            sys,
            networks,
            disks,
            users,
            disk_io_prev,
            last_refresh,
            users_refreshed,
            app_cpu_seconds,
            full_names,
            #[cfg(windows)]
            publishers,
        } = self;

        let now = Instant::now();
        let elapsed = now.duration_since(*last_refresh).as_secs_f64().max(0.001);
        *last_refresh = now;

        sys.refresh_cpu_usage();
        sys.refresh_memory();
        // sysinfo's plain `refresh_processes` also reads every thread of every process on Linux
        // (`with_tasks`), which this list then drops; skipping them halves the cost of a snapshot.
        sys.refresh_processes_specifics(sysinfo::ProcessesToUpdate::All, true, process_refresh_kind());
        networks.refresh(false);
        disks.refresh(false);
        if users_refreshed.elapsed() >= USERS_REFRESH_INTERVAL {
            users.refresh();
            *users_refreshed = now;
        }

        let mut total_disk_bytes = 0f64;
        let mut total_disk_read = 0f64;
        let mut total_disk_written = 0f64;
        // sysinfo reports a process's CPU as percent of one core (up to 100% x cores).
        let cores = sys.cpus().len().max(1) as f32;
        let processes: Vec<ProcessInfo> = sys
            .processes()
            .values()
            // On Linux sysinfo also lists every thread as its own entry, each reporting its whole
            // process's memory; keep real processes only.
            .filter(|p| p.thread_kind().is_none())
            .map(|p| {
                let disk = p.disk_usage();
                let bytes = disk.read_bytes + disk.written_bytes;
                let rate = bytes as f64 / elapsed;
                total_disk_bytes += rate;
                total_disk_read += disk.read_bytes as f64 / elapsed;
                total_disk_written += disk.written_bytes as f64 / elapsed;
                let user_name = p
                    .user_id()
                    .and_then(|uid| users.get_user_by_id(uid))
                    .map(|u| u.name().to_string());
                let pid = p.pid().as_u32();
                let raw = p.name().to_string_lossy();
                #[cfg(target_os = "linux")]
                let name = if raw.len() == 15 {
                    let full = full_names.entry((pid, p.start_time())).or_insert_with(|| full_process_name(p, &raw));
                    prettify_process_name(full)
                } else {
                    prettify_process_name(&raw)
                };
                #[cfg(not(target_os = "linux"))]
                let name = prettify_process_name(&raw);
                #[cfg(windows)]
                let publisher = p.exe().and_then(|exe| {
                    publishers.entry(exe.to_path_buf()).or_insert_with(|| publisher::company_name(exe)).clone()
                });
                #[cfg(not(windows))]
                let publisher = None;
                #[cfg(target_os = "linux")]
                let memory = private_memory(pid).unwrap_or_else(|| p.memory());
                #[cfg(not(target_os = "linux"))]
                let memory = p.memory();
                // App history adds up CPU time, so it uses the per-core figure as is.
                *app_cpu_seconds.entry(name.clone()).or_insert(0.0) += p.cpu_usage() as f64 / 100.0 * elapsed;
                ProcessInfo {
                    pid,
                    name,
                    cpu_usage: p.cpu_usage() / cores,
                    memory,
                    disk_bytes_per_sec: rate,
                    status: p.status().to_string(),
                    user_name,
                    publisher,
                }
            })
            .collect();

        full_names.retain(|&(pid, _), _| sys.process(Pid::from_u32(pid)).is_some());
        let mut app_history: Vec<AppHistoryEntry> = app_cpu_seconds
            .iter()
            .map(|(name, &cpu_seconds)| AppHistoryEntry {
                name: name.clone(),
                cpu_seconds,
            })
            .collect();
        app_history.sort_by(|a, b| b.cpu_seconds.total_cmp(&a.cpu_seconds));

        let (rx, tx) = networks.iter().fold((0u64, 0u64), |(rx, tx), (_, data)| {
            (rx + data.received(), tx + data.transmitted())
        });

        let network_interfaces = networks
            .iter()
            .map(|(name, data)| NetworkInterface {
                name: name.to_string_lossy().to_string(),
                rx_bytes_per_sec: data.received() as f64 / elapsed,
                tx_bytes_per_sec: data.transmitted() as f64 / elapsed,
            })
            .collect();

        let current_io_ticks = read_disk_io_ticks();
        let disk_list: Vec<DiskInfo> = disks
            .iter()
            .map(|d| {
                let name = d.name().to_string_lossy().to_string();
                let active_percent = match (current_io_ticks.get(&name), disk_io_prev.get(&name)) {
                    (Some(&cur), Some(&prev)) => {
                        let delta_ms = cur.saturating_sub(prev) as f64;
                        (delta_ms / (elapsed * 1000.0) * 100.0).min(100.0)
                    }
                    _ => 0.0,
                };
                DiskInfo {
                    name,
                    mount_point: d.mount_point().to_string_lossy().to_string(),
                    kind: disk_kind_name(d.kind()),
                    total_bytes: d.total_space(),
                    available_bytes: d.available_space(),
                    active_percent,
                }
            })
            .collect();
        *disk_io_prev = current_io_ticks;

        let disk_active_percent = disk_list
            .iter()
            .find(|d| d.mount_point == "/")
            .or_else(|| disk_list.first())
            .map(|d| d.active_percent)
            .unwrap_or(0.0);

        let cpus = sys.cpus();
        let cpu_info = CpuInfo {
            brand: cpus
                .first()
                .map(|c| c.brand().trim().to_string())
                .unwrap_or_default(),
            frequency_mhz: cpus.first().map(|c| c.frequency()).unwrap_or(0),
            physical_cores: System::physical_core_count().unwrap_or(0),
            logical_cores: cpus.len(),
        };

        let process_count = processes.len();
        Snapshot {
            processes,
            app_history,
            stats: SystemStats {
                cpu_usage: sys.global_cpu_usage(),
                cpu_cores: cpus.iter().map(|c| c.usage()).collect(),
                total_memory: sys.total_memory(),
                used_memory: sys.used_memory(),
                total_swap: sys.total_swap(),
                used_swap: sys.used_swap(),
                disk_bytes_per_sec: total_disk_bytes,
                disk_read_bytes_per_sec: total_disk_read,
                disk_write_bytes_per_sec: total_disk_written,
                disk_active_percent,
                network_rx_bytes_per_sec: rx as f64 / elapsed,
                network_tx_bytes_per_sec: tx as f64 / elapsed,
                uptime_secs: System::uptime().unwrap_or(0),
                process_count,
                cpu_info,
                disks: disk_list,
                network_interfaces,
            },
        }
    }

    pub fn kill_process(&self, pid: u32) -> bool {
        match self.sys.process(Pid::from_u32(pid)) {
            Some(process) => process.kill(),
            None => false,
        }
    }

    pub fn reset_app_history(&mut self) {
        self.app_cpu_seconds.clear();
    }
}

#[cfg(target_os = "linux")]
#[derive(serde::Deserialize)]
struct RawUnit {
    unit: String,
    active: String,
    description: String,
}

/// One `systemctl list-units` query against the system manager or, with
/// `user_scope`, the current user's manager. A manager that cannot be reached
/// (for example `--user` with no session bus) yields an empty list, not an error.
#[cfg(target_os = "linux")]
fn list_units(user_scope: bool, filter_args: &[&str]) -> Vec<RawUnit> {
    let mut cmd = std::process::Command::new("systemctl");
    if user_scope {
        cmd.arg("--user");
    }
    let Ok(output) = cmd
        .arg("list-units")
        .args(filter_args)
        .args(["--no-legend", "--no-pager", "-o", "json"])
        .output()
    else {
        return Vec::new();
    };
    serde_json::from_slice(&output.stdout).unwrap_or_default()
}

/// Combines the service list with the failed units of any type for one scope.
/// A failed service appears in both queries, so entries are keyed by unit name
/// and the failed copy is the one kept.
#[cfg(target_os = "linux")]
fn merge_units(scope: &str, services: Vec<RawUnit>, failed: Vec<RawUnit>) -> Vec<ServiceInfo> {
    let mut by_unit: BTreeMap<String, RawUnit> = BTreeMap::new();
    for unit in services {
        by_unit.insert(unit.unit.clone(), unit);
    }
    for unit in failed {
        by_unit.insert(unit.unit.clone(), unit);
    }
    by_unit
        .into_values()
        .map(|u| ServiceInfo {
            name: u.unit.trim_end_matches(".service").to_string(),
            description: u.description,
            scope: scope.to_string(),
            status: match u.active.as_str() {
                "active" => "Running",
                "failed" => "Failed",
                _ => "Stopped",
            }
            .to_string(),
        })
        .collect()
}

/// Failed units first, then system before user, then by name, so problems are at the top.
#[cfg(target_os = "linux")]
fn sort_services(services: &mut [ServiceInfo]) {
    services.sort_by(|a, b| {
        (a.status != "Failed")
            .cmp(&(b.status != "Failed"))
            .then_with(|| a.scope.cmp(&b.scope))
            .then_with(|| a.name.cmp(&b.name))
    });
}

#[cfg(target_os = "linux")]
pub fn get_services() -> Vec<ServiceInfo> {
    let mut all = Vec::new();
    for (scope, user_scope) in [("System", false), ("User", true)] {
        let services = list_units(user_scope, &["--type=service", "--all"]);
        let failed = list_units(user_scope, &["--state=failed"]);
        all.extend(merge_units(scope, services, failed));
    }
    sort_services(&mut all);
    all
}

#[cfg(windows)]
pub fn get_services() -> Vec<ServiceInfo> {
    services::services()
}

#[cfg(not(any(target_os = "linux", windows)))]
pub fn get_services() -> Vec<ServiceInfo> {
    Vec::new()
}

#[cfg(target_os = "linux")]
fn parse_autostart_desktop_file(path: &std::path::Path) -> Option<(String, String, bool)> {
    let content = std::fs::read_to_string(path).ok()?;
    let mut name = None;
    let mut comment = None;
    let mut hidden = false;
    let mut gnome_enabled = true;
    for line in content.lines() {
        let line = line.trim();
        if let Some(v) = line.strip_prefix("Name=") {
            if name.is_none() {
                name = Some(v.to_string());
            }
        } else if let Some(v) = line.strip_prefix("Comment=") {
            if comment.is_none() {
                comment = Some(v.to_string());
            }
        } else if let Some(v) = line.strip_prefix("Hidden=") {
            hidden = v.trim().eq_ignore_ascii_case("true");
        } else if let Some(v) = line.strip_prefix("X-GNOME-Autostart-enabled=") {
            gnome_enabled = !v.trim().eq_ignore_ascii_case("false");
        }
    }
    Some((name?, comment.unwrap_or_default(), !hidden && gnome_enabled))
}

#[cfg(target_os = "linux")]
pub fn get_startup_apps() -> Vec<StartupAppInfo> {
    let mut entries: HashMap<String, (String, String, bool)> = HashMap::new();

    let mut dirs = vec![std::path::PathBuf::from("/etc/xdg/autostart")];
    if let Some(home) = home_dir() {
        dirs.push(home.join(".config/autostart"));
    }

    for dir in dirs {
        let Ok(read_dir) = std::fs::read_dir(&dir) else {
            continue;
        };
        for entry in read_dir.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) != Some("desktop") {
                continue;
            }
            let Some(filename) = path.file_name().and_then(|f| f.to_str()) else {
                continue;
            };
            if let Some(parsed) = parse_autostart_desktop_file(&path) {
                entries.insert(filename.to_string(), parsed);
            }
        }
    }

    let mut apps: Vec<StartupAppInfo> = entries
        .into_iter()
        .map(|(id, (name, publisher, enabled))| StartupAppInfo {
            id,
            name,
            publisher,
            enabled,
        })
        .collect();
    apps.sort_by(|a, b| a.name.cmp(&b.name));
    apps
}

#[cfg(windows)]
pub fn get_startup_apps() -> Vec<StartupAppInfo> {
    startup::startup_apps()
}

#[cfg(not(any(target_os = "linux", windows)))]
pub fn get_startup_apps() -> Vec<StartupAppInfo> {
    Vec::new()
}

#[cfg(all(test, target_os = "linux"))]
mod tests {
    use super::prettify_process_name;

    #[test]
    fn prettifies_lowercase_slug_names() {
        assert_eq!(prettify_process_name("chromium"), "Chromium");
        assert_eq!(prettify_process_name("task-manager"), "Task Manager");
        assert_eq!(prettify_process_name("gnome-shell"), "Gnome Shell");
        assert_eq!(prettify_process_name("code"), "Code");
    }

    #[test]
    fn leaves_already_cased_names_alone() {
        assert_eq!(prettify_process_name("Xorg"), "Xorg");
        assert_eq!(prettify_process_name("NetworkManager"), "NetworkManager");
    }

    #[test]
    fn snapshot_lists_processes_not_threads() {
        let (tx, rx) = std::sync::mpsc::channel::<()>();
        let helper = std::thread::spawn(move || rx.recv());
        let own_threads: Vec<u32> = std::fs::read_dir("/proc/self/task")
            .unwrap()
            .flatten()
            .filter_map(|e| e.file_name().to_str()?.parse().ok())
            .filter(|&tid| tid != std::process::id())
            .collect();
        assert!(!own_threads.is_empty());

        let mut monitor = super::Monitor::new();
        let snapshot = monitor.snapshot();
        let _ = tx.send(());
        helper.join().unwrap().unwrap();

        let me = std::process::id();
        assert_eq!(snapshot.processes.iter().filter(|p| p.pid == me).count(), 1);
        for tid in own_threads {
            assert!(snapshot.processes.iter().all(|p| p.pid != tid), "thread {tid} listed as a process");
        }
        assert_eq!(snapshot.stats.process_count, snapshot.processes.len());
    }

    #[test]
    fn shows_full_names_longer_than_15_characters() {
        let dir = std::env::temp_dir().join(format!("otm-name-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        // A copy, not a symlink: the name has to come from the executable's own file name.
        let exe = dir.join("otm-long-name-test-sleeper");
        std::fs::copy("/bin/sleep", &exe).unwrap();
        let mut child = std::process::Command::new(&exe).arg("5").spawn().unwrap();

        let mut monitor = super::Monitor::new();
        let snapshot = monitor.snapshot();
        let _ = child.kill();
        let _ = child.wait();
        let _ = std::fs::remove_dir_all(&dir);

        let listed = snapshot.processes.iter().find(|p| p.pid == child.id()).expect("child listed");
        assert_eq!(listed.name, "Otm Long Name Test Sleeper");
    }

    #[test]
    fn process_cpu_is_a_share_of_the_whole_cpu() {
        use std::sync::atomic::{AtomicBool, Ordering};
        use std::sync::Arc;
        let stop = Arc::new(AtomicBool::new(false));
        let spin = {
            let stop = stop.clone();
            std::thread::spawn(move || {
                while !stop.load(Ordering::Relaxed) {
                    std::hint::spin_loop();
                }
            })
        };
        let mut monitor = super::Monitor::new();
        monitor.snapshot();
        std::thread::sleep(std::time::Duration::from_millis(1000));
        let snapshot = monitor.snapshot();
        stop.store(true, Ordering::Relaxed);
        spin.join().unwrap();

        // One fully busy thread is one core: 100% / cores of the whole CPU, never ~100%.
        let one_core = 100.0 / snapshot.stats.cpu_info.logical_cores as f32;
        let me = snapshot.processes.iter().find(|p| p.pid == std::process::id()).unwrap();
        assert!(
            me.cpu_usage > one_core * 0.4 && me.cpu_usage < one_core * 1.3,
            "{} vs one core = {one_core}",
            me.cpu_usage
        );
    }

    #[test]
    fn finds_full_name_of_scripts_run_by_an_interpreter() {
        let args = |a: &[&str]| a.iter().map(|s| s.to_string()).collect::<Vec<_>>();
        let script = args(&["/usr/bin/python3", "/opt/google/chrome-remote-desktop/chrome-remote-desktop", "--child-process"]);
        assert_eq!(super::pick_full_name("chrome-remote-d", Some("python3.14"), &script), "chrome-remote-desktop");
        // The executable wins when it matches; flags are never taken for a name.
        let host = args(&["/opt/x/chrome-remote-desktop-host", "--chrome-remote-d"]);
        assert_eq!(super::pick_full_name("chrome-remote-d", Some("chrome-remote-desktop-host"), &host), "chrome-remote-desktop-host");
        assert_eq!(super::pick_full_name("open-task-manag", Some("open-task-manager (deleted)"), &[]), "open-task-manager");
        // Nothing matches (or nothing readable): keep the cut name.
        assert_eq!(super::pick_full_name("systemd-userdbd", None, &[]), "systemd-userdbd");
        assert_eq!(super::pick_full_name("chrome-remote-d", Some("python3.14"), &args(&["python3", "other.py"])), "chrome-remote-d");
    }

    #[test]
    fn reads_private_memory_from_status() {
        let status = "Name:\tbrave\nVmRSS:\t  204800 kB\nRssAnon:\t   51200 kB\nRssFile:\t  153600 kB\n";
        assert_eq!(super::parse_rss_anon(status), Some(51200 * 1024));
        assert_eq!(super::parse_rss_anon("Name:\tkthreadd\n"), None);
    }

    #[test]
    fn process_memory_is_private_so_it_adds_up() {
        let mut monitor = super::Monitor::new();
        let snapshot = monitor.snapshot();
        let me = snapshot.processes.iter().find(|p| p.pid == std::process::id()).unwrap();
        // Other tests in this process allocate meanwhile, so only check it was read at all.
        assert!(me.memory > 0);
        // Resident sets count shared pages once per process and add up to far more than is used;
        // private memory can't.
        let sum: u64 = snapshot.processes.iter().map(|p| p.memory).sum();
        assert!(sum <= snapshot.stats.total_memory, "{sum} > {}", snapshot.stats.total_memory);
    }

    #[test]
    fn handles_empty_name() {
        assert_eq!(prettify_process_name(""), "");
        assert_eq!(prettify_process_name("_"), "_");
        assert_eq!(prettify_process_name("--"), "--");
    }

    #[test]
    fn snapshot_reports_one_cpu_value_per_logical_core() {
        let mut monitor = super::Monitor::new();
        let stats = monitor.snapshot().stats;
        assert_eq!(stats.cpu_cores.len(), stats.cpu_info.logical_cores);
        assert!(stats.cpu_cores.iter().all(|&c| (0.0..=100.0).contains(&c)));
        assert!(stats.disk_read_bytes_per_sec >= 0.0 && stats.disk_write_bytes_per_sec >= 0.0);
    }

    #[test]
    fn get_services_returns_real_running_services() {
        let services = super::get_services();
        assert!(
            !services.is_empty(),
            "expected at least one systemd service"
        );
        assert!(
            services.iter().any(|s| s.status == "Running"),
            "expected at least one Running service on a live system"
        );
        assert!(services.iter().all(|s| !s.name.is_empty()));
        assert!(services.iter().all(|s| s.scope == "System" || s.scope == "User"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn merge_units_keeps_failed_units_of_any_type_once() {
        use super::RawUnit;
        let unit = |name: &str, active: &str, description: &str| RawUnit {
            unit: name.to_string(),
            active: active.to_string(),
            description: description.to_string(),
        };
        let services = vec![
            unit("cups.service", "active", "CUPS Scheduler"),
            unit("bad.service", "failed", "Broken daemon"),
            unit("old.service", "inactive", "Unused"),
        ];
        // A failed service shows up in both queries, and a failed timer only in the second.
        let failed = vec![unit("bad.service", "failed", "Broken daemon"), unit("backup.timer", "failed", "Nightly backup")];

        let merged = super::merge_units("User", services, failed);
        let find = |name: &str| merged.iter().filter(|s| s.name == name).collect::<Vec<_>>();

        assert_eq!(merged.len(), 4);
        assert_eq!(find("bad")[0].status, "Failed");
        assert_eq!(find("bad").len(), 1);
        assert_eq!(find("cups")[0].status, "Running");
        assert_eq!(find("old")[0].status, "Stopped");
        assert_eq!(find("backup.timer")[0].status, "Failed");
        assert!(merged.iter().all(|s| s.scope == "User"));
    }

    #[cfg(target_os = "linux")]
    #[test]
    fn sort_services_puts_failed_first_then_system_before_user() {
        let svc = |name: &str, scope: &str, status: &str| super::ServiceInfo {
            name: name.to_string(),
            description: String::new(),
            scope: scope.to_string(),
            status: status.to_string(),
        };
        let mut list = vec![
            svc("zeta", "System", "Running"),
            svc("alpha", "User", "Failed"),
            svc("beta", "System", "Failed"),
            svc("alpha", "System", "Running"),
        ];
        super::sort_services(&mut list);
        let order: Vec<(String, String)> = list.iter().map(|s| (s.scope.clone(), s.name.clone())).collect();
        assert_eq!(
            order,
            vec![
                ("System".into(), "beta".into()),
                ("User".into(), "alpha".into()),
                ("System".into(), "alpha".into()),
                ("System".into(), "zeta".into()),
            ]
        );
    }

    #[test]
    fn get_startup_apps_reads_real_autostart_entries() {
        let apps = super::get_startup_apps();
        assert!(
            !apps.is_empty(),
            "expected at least one autostart .desktop entry"
        );
        assert!(apps.iter().all(|a| !a.name.is_empty()));
    }
}
