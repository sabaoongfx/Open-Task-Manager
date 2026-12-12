//! Windows startup apps: the `Run` registry keys and the two Startup folders. Store apps and
//! scheduled tasks are not listed.

use crate::{publisher, StartupAppInfo};
use std::path::{Path, PathBuf};
use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE};
use winreg::{RegKey, HKEY};

const RUN: &str = r"Software\Microsoft\Windows\CurrentVersion\Run";
const RUN_32: &str = r"Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Run";
const APPROVED: &str = r"Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved";

/// Whether an entry is on, from what Windows' own Task Manager recorded under `StartupApproved`:
/// an odd first byte means disabled, and no record means it was never turned off.
fn is_enabled(hive: HKEY, list: &str, entry: &str) -> bool {
    RegKey::predef(hive)
        .open_subkey(format!(r"{APPROVED}\{list}"))
        .and_then(|key| key.get_raw_value(entry))
        .ok()
        .and_then(|value| value.bytes.first().copied())
        .map_or(true, |flag| flag % 2 == 0)
}

/// Replaces `%NAME%` with the environment variable of that name, when there is one.
fn expand(command: &str) -> String {
    let mut out = String::new();
    let mut rest = command;
    while let Some((before, after)) = rest.split_once('%') {
        out.push_str(before);
        match after.split_once('%').and_then(|(name, tail)| Some((std::env::var(name).ok()?, tail))) {
            Some((value, tail)) => {
                out.push_str(&value);
                rest = tail;
            }
            // Not a variable: keep the sign and carry on after it.
            None => {
                out.push('%');
                rest = after;
            }
        }
    }
    out + rest
}

/// The program a `Run` command line starts, without its arguments.
fn program_of(command: &str) -> Option<PathBuf> {
    let command = expand(command.trim());
    let program = match command.strip_prefix('"') {
        Some(rest) => rest.split('"').next()?,
        // Unquoted paths may contain spaces, so cut after ".exe" rather than at the first space.
        None => match command.to_ascii_lowercase().find(".exe") {
            Some(at) => &command[..at + 4],
            None => command.split(' ').next()?,
        },
    };
    (!program.is_empty()).then(|| PathBuf::from(program))
}

fn publisher_of(program: Option<&Path>) -> String {
    program.and_then(publisher::company_name).unwrap_or_default()
}

pub fn startup_apps() -> Vec<StartupAppInfo> {
    let mut apps = Vec::new();

    for (hive, run, list) in [
        (HKEY_CURRENT_USER, RUN, "Run"),
        (HKEY_LOCAL_MACHINE, RUN, "Run"),
        (HKEY_LOCAL_MACHINE, RUN_32, "Run32"),
    ] {
        let Ok(key) = RegKey::predef(hive).open_subkey(run) else { continue };
        for (name, _) in key.enum_values().flatten() {
            let Ok(command) = key.get_value::<String, _>(&name) else { continue };
            if name.is_empty() {
                continue;
            }
            apps.push(StartupAppInfo {
                id: format!("{hive:?}/{list}/{name}"),
                publisher: publisher_of(program_of(&command).as_deref()),
                enabled: is_enabled(hive, list, &name),
                name,
            });
        }
    }

    for (variable, hive) in [("APPDATA", HKEY_CURRENT_USER), ("ProgramData", HKEY_LOCAL_MACHINE)] {
        let Some(base) = std::env::var_os(variable) else { continue };
        let folder = Path::new(&base).join(r"Microsoft\Windows\Start Menu\Programs\Startup");
        let Ok(entries) = std::fs::read_dir(folder) else { continue };
        for path in entries.flatten().map(|e| e.path()) {
            let (Some(file), Some(stem)) = (path.file_name(), path.file_stem()) else { continue };
            if !path.is_file() || file.eq_ignore_ascii_case("desktop.ini") {
                continue;
            }
            apps.push(StartupAppInfo {
                id: path.to_string_lossy().into_owned(),
                name: stem.to_string_lossy().into_owned(),
                // A shortcut has no company of its own, so this is blank for .lnk files.
                publisher: publisher_of(Some(&path)),
                enabled: is_enabled(hive, "StartupFolder", &file.to_string_lossy()),
            });
        }
    }

    apps.sort_by_key(|a| a.name.to_lowercase());
    apps
}

#[cfg(test)]
mod tests {
    use super::{program_of, startup_apps};
    use std::path::PathBuf;

    #[test]
    fn finds_the_program_in_a_command_line() {
        let expected = Some(PathBuf::from(r"C:\Program Files\A B\app.exe"));
        assert_eq!(program_of(r#""C:\Program Files\A B\app.exe" --minimized"#), expected);
        assert_eq!(program_of(r"C:\Program Files\A B\app.exe /background"), expected);
    }

    #[test]
    fn expands_environment_variables() {
        let root = std::env::var("SystemRoot").unwrap();
        let program = program_of(r"%SystemRoot%\System32\cmd.exe /c exit").unwrap();
        assert_eq!(program, PathBuf::from(format!(r"{root}\System32\cmd.exe")));
        // Percent signs that don't name a variable stay as they are.
        assert_eq!(super::expand("50% %otm_unset% done%"), "50% %otm_unset% done%");
    }

    #[test]
    fn gives_every_entry_a_name_and_its_own_id() {
        let apps = startup_apps();
        assert!(apps.iter().all(|a| !a.name.is_empty()));
        let ids: std::collections::HashSet<&str> = apps.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids.len(), apps.len());
    }
}
