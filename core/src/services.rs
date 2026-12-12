//! Windows services, from the Service Control Manager.

use crate::ServiceInfo;
use windows_sys::Win32::Foundation::{GetLastError, ERROR_MORE_DATA};
use windows_sys::Win32::System::Services::{
    CloseServiceHandle, EnumServicesStatusExW, OpenSCManagerW, ENUM_SERVICE_STATUS_PROCESSW,
    SC_ENUM_PROCESS_INFO, SC_MANAGER_ENUMERATE_SERVICE, SERVICE_PAUSED, SERVICE_PAUSE_PENDING, SERVICE_RUNNING, SERVICE_START_PENDING, SERVICE_STATE_ALL, SERVICE_STOP_PENDING,
    SERVICE_WIN32,
};

/// # Safety
/// `ptr` must be null or point to a NUL-terminated UTF-16 string.
unsafe fn text(ptr: *const u16) -> String {
    if ptr.is_null() {
        return String::new();
    }
    let mut len = 0;
    while *ptr.add(len) != 0 {
        len += 1;
    }
    String::from_utf16_lossy(std::slice::from_raw_parts(ptr, len))
}

fn status_name(state: u32) -> &'static str {
    match state {
        SERVICE_RUNNING => "Running",
        SERVICE_PAUSED | SERVICE_PAUSE_PENDING => "Paused",
        // Resuming from a pause counts as starting.
        SERVICE_START_PENDING | windows_sys::Win32::System::Services::SERVICE_CONTINUE_PENDING => "Starting",
        SERVICE_STOP_PENDING => "Stopping",
        _ => "Stopped",
    }
}

pub fn services() -> Vec<ServiceInfo> {
    // SAFETY: null names mean this computer's active service database.
    let manager = unsafe { OpenSCManagerW(std::ptr::null(), std::ptr::null(), SC_MANAGER_ENUMERATE_SERVICE) };
    if manager.is_null() {
        return Vec::new();
    }

    let mut services = Vec::new();
    // u64 elements keep the buffer aligned for the structs written into it.
    let mut buffer = vec![0u64; 8 * 1024];
    let mut resume = 0u32;
    loop {
        let (mut needed, mut count) = (0u32, 0u32);
        // SAFETY: the size passed is the buffer's size in bytes, and the other pointers are locals.
        let done = unsafe {
            EnumServicesStatusExW(
                manager,
                SC_ENUM_PROCESS_INFO,
                SERVICE_WIN32,
                SERVICE_STATE_ALL,
                buffer.as_mut_ptr().cast(),
                std::mem::size_of_val(buffer.as_slice()) as u32,
                &mut needed,
                &mut count,
                &mut resume,
                std::ptr::null(),
            )
        };
        // SAFETY: GetLastError only reads this thread's error code.
        if done == 0 && unsafe { GetLastError() } != ERROR_MORE_DATA {
            break;
        }
        // SAFETY: the call wrote `count` entries at the start of the buffer, whose strings also
        // point into the buffer.
        let entries = unsafe {
            std::slice::from_raw_parts(buffer.as_ptr().cast::<ENUM_SERVICE_STATUS_PROCESSW>(), count as usize)
        };
        services.extend(entries.iter().map(|entry| {
            // SAFETY: both names are NUL-terminated strings written by the call above.
            let (name, description) = unsafe { (text(entry.lpServiceName), text(entry.lpDisplayName)) };
            ServiceInfo {
                name,
                description,
                scope: "System".to_string(),
                status: status_name(entry.ServiceStatusProcess.dwCurrentState).to_string(),
            }
        }));
        if done != 0 || count == 0 {
            break;
        }
    }
    // SAFETY: `manager` is the open handle from above.
    unsafe { CloseServiceHandle(manager) };

    services.sort_by_key(|s| s.name.to_lowercase());
    services
}

#[cfg(test)]
mod tests {
    #[test]
    fn lists_real_services() {
        let services = super::services();
        assert!(services.len() > 50, "{} services", services.len());
        assert!(services.iter().any(|s| s.status == "Running"));
        assert!(services.iter().all(|s| !s.name.is_empty()));
        // The event log runs on every Windows machine.
        assert!(services.iter().any(|s| s.name == "EventLog" && s.status == "Running"));
    }
}
