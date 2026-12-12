//! The company name Windows programs carry in their version resource.

use std::ffi::c_void;
use std::os::windows::ffi::OsStrExt;
use std::path::Path;
use windows_sys::Win32::Storage::FileSystem::{GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW};

fn wide(s: &std::ffi::OsStr) -> Vec<u16> {
    s.encode_wide().chain(Some(0)).collect()
}

/// Looks up `key` in a version resource. Returns a pointer into `info` and the value's length (in
/// bytes for binary values, in characters for strings).
fn query(info: &[u32], key: &str) -> Option<(*const c_void, usize)> {
    let key = wide(std::ffi::OsStr::new(key));
    let mut value: *mut c_void = std::ptr::null_mut();
    let mut len = 0u32;
    // SAFETY: `info` was filled by GetFileVersionInfoW and `key` is NUL-terminated.
    let found = unsafe { VerQueryValueW(info.as_ptr().cast(), key.as_ptr(), &mut value, &mut len) };
    (found != 0 && len > 0).then_some((value as *const c_void, len as usize))
}

pub fn company_name(exe: &Path) -> Option<String> {
    let path = wide(exe.as_os_str());
    // SAFETY: `path` is NUL-terminated, and `info` is at least `size` bytes long.
    let info = unsafe {
        let size = GetFileVersionInfoSizeW(path.as_ptr(), std::ptr::null_mut());
        if size == 0 {
            return None;
        }
        let mut info = vec![0u32; (size as usize).div_ceil(4)];
        if GetFileVersionInfoW(path.as_ptr(), 0, size, info.as_mut_ptr().cast()) == 0 {
            return None;
        }
        info
    };

    // The strings are stored per language; try the file's first language, then US English.
    let first = query(&info, "\\VarFileInfo\\Translation").filter(|&(_, len)| len >= 4).map(|(ptr, _)| {
        // SAFETY: a translation entry is two u16s: language and code page.
        let [lang, page] = unsafe { *ptr.cast::<[u16; 2]>() };
        format!("{lang:04x}{page:04x}")
    });
    first.into_iter().chain(["040904b0".to_string()]).find_map(|language| {
        let (ptr, len) = query(&info, &format!("\\StringFileInfo\\{language}\\CompanyName"))?;
        // SAFETY: a string value is `len` UTF-16 units inside `info`.
        let units = unsafe { std::slice::from_raw_parts(ptr.cast::<u16>(), len) };
        let name = String::from_utf16_lossy(units).trim_end_matches('\0').trim().to_string();
        (!name.is_empty()).then_some(name)
    })
}
