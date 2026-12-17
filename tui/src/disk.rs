//! `otm disk [PATH]`: the Disk usage scan without the full-screen UI. Prints the total and
//! the biggest items, then exits, so it works in scripts and over plain SSH.

use crate::format;
use otm_core::{scan_disk_usage, DiskScan, NodeKind, ScanProgress};
use std::io::{IsTerminal, Write};
use std::path::Path;
use std::sync::Arc;
use std::time::{Duration, Instant};

pub const USAGE: &str = "\
Usage: otm disk [PATH]

Scans PATH (default: the current folder) and everything under it on the same
filesystem, then prints the total size and the biggest items. Read-only.

Exit status: 0 when the scan finished (folders that couldn't be read are
counted in the summary), 1 when PATH can't be scanned.";

/// How many items and extensions the report lists.
const TOP_ITEMS: usize = 15;
const TOP_EXTENSIONS: usize = 5;

/// Runs the scan and prints the report. Returns the process exit code.
pub fn run(path: &Path) -> i32 {
    let progress = Arc::new(ScanProgress::new());
    let started = Instant::now();
    let worker = {
        let (path, progress) = (path.to_path_buf(), Arc::clone(&progress));
        std::thread::spawn(move || scan_disk_usage(&path, &progress))
    };

    // A live file count on stderr, only when someone is watching it.
    let live = std::io::stderr().is_terminal();
    while !worker.is_finished() {
        if live {
            eprint!("\rScanning… {} files", thousands(progress.files()));
            let _ = std::io::stderr().flush();
        }
        std::thread::sleep(Duration::from_millis(200));
    }
    if live {
        eprint!("\r\x1b[2K");
    }

    match worker.join() {
        Ok(Ok(scan)) => {
            print!("{}", report(&scan, started.elapsed()));
            0
        }
        Ok(Err(msg)) => {
            eprintln!("otm disk: {msg}");
            1
        }
        Err(_) => {
            eprintln!("otm disk: the scan crashed");
            1
        }
    }
}

/// The printed report, kept separate from `run` so tests can check it without a terminal.
pub fn report(scan: &DiskScan, elapsed: Duration) -> String {
    let root = &scan.root;
    let mut out = format!(
        "{}   {}   {} files   {:.1} s\n",
        scan.path,
        format::size(root.size),
        thousands(root.files),
        elapsed.as_secs_f64()
    );

    let rows: Vec<(String, u64)> = root
        .children
        .iter()
        .take(TOP_ITEMS)
        .map(|c| {
            let label = match c.kind {
                NodeKind::Dir => format!("{}/", c.name),
                NodeKind::File => c.name.clone(),
                NodeKind::Other => format!("({})", c.name),
            };
            (label, c.size)
        })
        .collect();
    push_table(&mut out, &rows, root.size);
    if root.children.len() > TOP_ITEMS {
        out.push_str(&format!("  … {} more\n", root.children.len() - TOP_ITEMS));
    }

    if !scan.extensions.is_empty() {
        out.push_str("\nBy type\n");
        let rows: Vec<(String, u64)> = scan
            .extensions
            .iter()
            .take(TOP_EXTENSIONS)
            .map(|e| (if e.ext.is_empty() { "(no extension)".into() } else { format!(".{}", e.ext) }, e.size))
            .collect();
        push_table(&mut out, &rows, root.size);
    }

    if scan.errors > 0 {
        let s = if scan.errors == 1 { "" } else { "s" };
        out.push_str(&format!("\n{} folder{s} couldn't be read (permission denied?)\n", thousands(scan.errors)));
    }
    out
}

fn push_table(out: &mut String, rows: &[(String, u64)], total: u64) {
    let width = rows.iter().map(|(label, _)| label.chars().count()).max().unwrap_or(0).min(48);
    for (label, size) in rows {
        let percent = if total == 0 { 0.0 } else { *size as f64 * 100.0 / total as f64 };
        out.push_str(&format!("  {label:<width$}  {:>10}  {percent:>5.1}%\n", format::size(*size)));
    }
}

fn thousands(n: u64) -> String {
    let digits = n.to_string();
    let mut out = String::new();
    for (i, c) in digits.chars().enumerate() {
        if i > 0 && (digits.len() - i).is_multiple_of(3) {
            out.push(',');
        }
        out.push(c);
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn groups_thousands() {
        assert_eq!(thousands(0), "0");
        assert_eq!(thousands(999), "999");
        assert_eq!(thousands(1_000), "1,000");
        assert_eq!(thousands(312_904), "312,904");
        assert_eq!(thousands(1_234_567), "1,234,567");
    }

    #[test]
    fn reports_a_real_scan() {
        let dir = std::env::temp_dir().join(format!("otm-disk-cli-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("videos")).unwrap();
        std::fs::write(dir.join("videos/movie.mkv"), vec![1u8; 300_000]).unwrap();
        std::fs::write(dir.join("notes.txt"), vec![1u8; 10_000]).unwrap();

        let scan = scan_disk_usage(&dir, &ScanProgress::new()).unwrap();
        let text = report(&scan, Duration::from_millis(1200));
        if std::env::var_os("OTM_PRINT").is_some() {
            println!("{text}");
        }
        let lines: Vec<&str> = text.lines().collect();
        assert!(lines[0].contains("2 files") && lines[0].ends_with("1.2 s"), "{text}");
        assert!(lines[1].trim_start().starts_with("videos/"), "biggest first:\n{text}");
        assert!(lines[2].trim_start().starts_with("notes.txt"), "{text}");
        assert!(text.contains("By type") && text.contains(".mkv"), "{text}");
        assert!(!text.contains("couldn't be read"), "{text}");

        assert_eq!(run(&dir.join("missing")), 1);
        assert_eq!(run(&dir.join("notes.txt")), 1, "a file is not a folder");
        let _ = std::fs::remove_dir_all(&dir);
    }
}
