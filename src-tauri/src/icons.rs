//! Real executable icons for the process list, read from the OS.
//!
//! Windows only: the icon embedded in each process's executable is pulled out through the shell
//! (`SHGetFileInfoW`), converted to 32-bit RGBA, encoded as PNG and handed to the frontend as a
//! `data:` URL. Icons are cached by executable path, so repeated polls and several instances of
//! the same app cost one extraction. Other platforms return nothing and the frontend keeps its
//! built-in brand icons / letter tile.

use std::collections::HashMap;
use std::sync::Mutex;

/// Executable path (lowercased) → PNG data URL, or `None` when no icon could be read for it.
#[derive(Default)]
pub struct IconCache {
    // Only read on Windows; the stub build never touches it.
    #[cfg_attr(not(windows), allow(dead_code))]
    by_exe: Mutex<HashMap<String, Option<String>>>,
}

impl IconCache {
    pub fn new() -> Self {
        Self::default()
    }
}

/// Icons for the given processes as PNG data URLs; processes without a readable icon are left out.
pub fn icons_for(cache: &IconCache, processes: &[(u32, String)]) -> HashMap<u32, String> {
    imp::icons_for(cache, processes)
}

#[cfg(windows)]
mod imp {
    use super::IconCache;
    use base64::Engine as _;
    use std::collections::HashMap;
    use std::ffi::c_void;
    use std::mem::size_of;
    use std::sync::{Mutex, PoisonError};
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::Graphics::Gdi::{
        DeleteObject, GetDC, GetDIBits, GetObjectW, ReleaseDC, BITMAP, BITMAPINFO, BITMAPINFOHEADER,
        BI_RGB, DIB_RGB_COLORS, HBITMAP,
    };
    use windows_sys::Win32::System::Com::{
        CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED, COINIT_DISABLE_OLE1DDE,
    };
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::Shell::{SHGetFileInfoW, SHFILEINFOW, SHGFI_ICON, SHGFI_LARGEICON};
    use windows_sys::Win32::UI::WindowsAndMessaging::{DestroyIcon, GetIconInfo, ICONINFO, HICON};

    pub(super) fn icons_for(cache: &IconCache, processes: &[(u32, String)]) -> HashMap<u32, String> {
        let mut out = HashMap::new();
        for (pid, name) in processes {
            if let Some(icon) = icon_for(cache, *pid, name) {
                out.insert(*pid, icon);
            }
        }
        out
    }

    fn icon_for(cache: &IconCache, pid: u32, name: &str) -> Option<String> {
        let path = process_image_path(pid).or_else(|| system32_exe(name))?;
        let key = path.to_lowercase();
        if let Some(hit) = cache.by_exe.lock().unwrap_or_else(PoisonError::into_inner).get(&key) {
            return hit.clone();
        }
        // Never hold the lock while talking to the shell/GDI.
        let icon = extract_icon_png(&path).map(|png| to_data_url(&png));
        cache.by_exe.lock().unwrap_or_else(PoisonError::into_inner).insert(key, icon.clone());
        icon
    }

    /// Protected and SYSTEM processes can't be opened from a normal user session, but their
    /// executables still live in System32 under the process name (svchost.exe, csrss.exe, ...).
    pub(super) fn system32_exe(name: &str) -> Option<String> {
        let file = std::path::Path::new(name).file_name()?.to_str()?;
        if !file.to_ascii_lowercase().ends_with(".exe") {
            return None;
        }
        let root = std::env::var_os("SystemRoot")?;
        let candidate = std::path::Path::new(&root).join("System32").join(file);
        candidate.is_file().then(|| candidate.to_string_lossy().into_owned())
    }

    /// Full path of the executable behind `pid`, when the process can be opened.
    fn process_image_path(pid: u32) -> Option<String> {
        unsafe {
            let handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if handle.is_null() {
                return None;
            }
            // Long paths can exceed MAX_PATH; 32K UTF-16 units is the documented maximum.
            let mut buf = vec![0u16; 32 * 1024];
            let mut len = buf.len() as u32;
            let ok = QueryFullProcessImageNameW(handle, 0, buf.as_mut_ptr(), &mut len);
            CloseHandle(handle);
            if ok == 0 || len == 0 {
                return None;
            }
            Some(String::from_utf16_lossy(&buf[..len as usize]))
        }
    }

    /// SHGetFileInfoW isn't reliable when called from several threads at once: concurrent calls
    /// can report success with a null hIcon. Serialize extraction; the cache makes hits cheap.
    static EXTRACT_LOCK: Mutex<()> = Mutex::new(());

    /// The 32×32 shell icon of an executable, encoded as PNG bytes.
    pub(super) fn extract_icon_png(exe: &str) -> Option<Vec<u8>> {
        let _guard = EXTRACT_LOCK.lock().unwrap_or_else(PoisonError::into_inner);
        // Ask the calling worker thread for an apartment: shell extensions reached through
        // SHGetFileInfoW expect COM to be initialized.
        let hr = unsafe {
            CoInitializeEx(std::ptr::null(), (COINIT_APARTMENTTHREADED | COINIT_DISABLE_OLE1DDE) as u32)
        };
        let png = unsafe { shell_icon_png(exe) };
        if hr >= 0 {
            unsafe { CoUninitialize() };
        }
        png
    }

    unsafe fn shell_icon_png(exe: &str) -> Option<Vec<u8>> {
        let wide: Vec<u16> = exe.encode_utf16().chain(std::iter::once(0)).collect();
        let mut info: SHFILEINFOW = std::mem::zeroed();
        let ok = SHGetFileInfoW(
            wide.as_ptr(),
            0,
            &mut info,
            size_of::<SHFILEINFOW>() as u32,
            SHGFI_ICON | SHGFI_LARGEICON,
        );
        if ok == 0 || info.hIcon.is_null() {
            return None;
        }
        let png = hicon_to_png(info.hIcon);
        DestroyIcon(info.hIcon);
        png
    }

    unsafe fn hicon_to_png(hicon: HICON) -> Option<Vec<u8>> {
        let mut info: ICONINFO = std::mem::zeroed();
        if GetIconInfo(hicon, &mut info) == 0 {
            return None;
        }
        let png = if info.hbmColor.is_null() {
            None // Monochrome icons (and cursors) have no colour bitmap to convert.
        } else {
            color_bitmap_to_png(info.hbmColor, info.hbmMask)
        };
        if !info.hbmMask.is_null() {
            DeleteObject(info.hbmMask);
        }
        if !info.hbmColor.is_null() {
            DeleteObject(info.hbmColor);
        }
        png
    }

    unsafe fn color_bitmap_to_png(hbm: HBITMAP, hbm_mask: HBITMAP) -> Option<Vec<u8>> {
        let mut bmp: BITMAP = std::mem::zeroed();
        if GetObjectW(hbm, size_of::<BITMAP>() as i32, &mut bmp as *mut BITMAP as *mut c_void) == 0 {
            return None;
        }
        let (width, height) = (bmp.bmWidth, bmp.bmHeight);
        if !(1..=1024).contains(&width) || !(1..=1024).contains(&height) {
            return None;
        }

        let mut bmi: BITMAPINFO = std::mem::zeroed();
        bmi.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        bmi.bmiHeader.biWidth = width;
        bmi.bmiHeader.biHeight = -height; // negative: top-down rows
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 32;
        bmi.bmiHeader.biCompression = BI_RGB;

        let hdc = GetDC(std::ptr::null_mut());
        if hdc.is_null() {
            return None;
        }
        let mut pixels = vec![0u8; width as usize * height as usize * 4];
        let lines = GetDIBits(
            hdc,
            hbm,
            0,
            height as u32,
            pixels.as_mut_ptr() as *mut c_void,
            &mut bmi,
            DIB_RGB_COLORS,
        );
        ReleaseDC(std::ptr::null_mut(), hdc);
        if lines == 0 {
            return None;
        }

        // GDI hands back BGRA. 32-bit icons carry their own alpha channel; older 24-bit icons
        // come back with alpha 0 everywhere, so fall back to the AND mask (1 bit = transparent).
        let mut has_alpha = false;
        for px in pixels.chunks_exact_mut(4) {
            px.swap(0, 2);
            has_alpha |= px[3] != 0;
        }
        if !has_alpha {
            match mask_opaque(hbm_mask, width, height) {
                Some(opaque) => {
                    for (px, &is_opaque) in pixels.chunks_exact_mut(4).zip(opaque.iter()) {
                        px[3] = if is_opaque { 255 } else { 0 };
                    }
                }
                None => {
                    for px in pixels.chunks_exact_mut(4) {
                        px[3] = 255;
                    }
                }
            }
        }

        encode_png(width as u32, height as u32, &pixels)
    }

    /// Per-pixel "is opaque" from a 1-bit AND mask of the same size as the colour bitmap
    /// (mask bit 0 = paint the pixel, 1 = leave it transparent).
    unsafe fn mask_opaque(hbm_mask: HBITMAP, width: i32, height: i32) -> Option<Vec<bool>> {
        if hbm_mask.is_null() {
            return None;
        }
        let mut bmp: BITMAP = std::mem::zeroed();
        if GetObjectW(hbm_mask, size_of::<BITMAP>() as i32, &mut bmp as *mut BITMAP as *mut c_void) == 0 {
            return None;
        }
        if bmp.bmWidth != width || bmp.bmHeight != height {
            return None; // Combined XOR+AND masks of monochrome icons aren't colour icons.
        }
        let stride = (width as usize).div_ceil(32) * 4;
        let mut bits = vec![0u8; stride * height as usize];
        let mut bmi: BITMAPINFO = std::mem::zeroed();
        bmi.bmiHeader.biSize = size_of::<BITMAPINFOHEADER>() as u32;
        bmi.bmiHeader.biWidth = width;
        bmi.bmiHeader.biHeight = -height;
        bmi.bmiHeader.biPlanes = 1;
        bmi.bmiHeader.biBitCount = 1;
        bmi.bmiHeader.biCompression = BI_RGB;

        let hdc = GetDC(std::ptr::null_mut());
        if hdc.is_null() {
            return None;
        }
        let lines = GetDIBits(
            hdc,
            hbm_mask,
            0,
            height as u32,
            bits.as_mut_ptr() as *mut c_void,
            &mut bmi,
            DIB_RGB_COLORS,
        );
        ReleaseDC(std::ptr::null_mut(), hdc);
        if lines == 0 {
            return None;
        }
        let mut opaque = Vec::with_capacity(width as usize * height as usize);
        for y in 0..height as usize {
            for x in 0..width as usize {
                let byte = bits[y * stride + x / 8];
                let transparent = (byte >> (7 - (x % 8))) & 1 == 1;
                opaque.push(!transparent);
            }
        }
        Some(opaque)
    }

    fn encode_png(width: u32, height: u32, rgba: &[u8]) -> Option<Vec<u8>> {
        let mut out = Vec::new();
        {
            let mut encoder = png::Encoder::new(&mut out, width, height);
            encoder.set_color(png::ColorType::Rgba);
            encoder.set_depth(png::BitDepth::Eight);
            let mut writer = encoder.write_header().ok()?;
            writer.write_image_data(rgba).ok()?;
        }
        Some(out)
    }

    fn to_data_url(png: &[u8]) -> String {
        format!("data:image/png;base64,{}", base64::engine::general_purpose::STANDARD.encode(png))
    }
}

#[cfg(not(windows))]
mod imp {
    use super::IconCache;
    use std::collections::HashMap;

    pub(super) fn icons_for(_cache: &IconCache, _processes: &[(u32, String)]) -> HashMap<u32, String> {
        HashMap::new()
    }
}

#[cfg(all(test, windows))]
mod tests {
    use super::*;

    #[test]
    fn extracts_a_png_icon_from_an_executable() {
        let png = imp::extract_icon_png(r"C:\Windows\System32\notepad.exe").expect("notepad has an icon");
        assert_eq!(&png[..8], b"\x89PNG\r\n\x1a\n");
        let width = u32::from_be_bytes(png[16..20].try_into().unwrap());
        let height = u32::from_be_bytes(png[20..24].try_into().unwrap());
        assert_eq!((width, height), (32, 32), "large shell icon");
    }

    #[test]
    fn caches_icons_by_executable_path() {
        let cache = IconCache::new();
        let me = std::process::id();
        let sample = vec![(me, "test.exe".to_string()), (0, "svchost.exe".to_string())];
        let first = icons_for(&cache, &sample);
        for icon in first.values() {
            assert!(icon.starts_with("data:image/png;base64,"));
        }
        // Second call is served from the cache; the answer for the same input must be identical.
        assert_eq!(first, icons_for(&cache, &sample));
    }

    #[test]
    fn finds_system32_executables_for_protected_processes() {
        let svchost = imp::system32_exe("svchost.exe").expect("svchost.exe lives in System32");
        assert!(svchost.to_ascii_lowercase().ends_with(r"\system32\svchost.exe"), "{svchost}");
        assert!(imp::system32_exe(r"..\..\Windows\System32\svchost.exe").is_some());
        assert!(imp::system32_exe("Registry").is_none());
        assert!(imp::system32_exe("no-such-process.exe").is_none());
    }
}