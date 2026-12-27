//! The one firewall rule that lets a phone reach Vitrine. Reading rules needs
//! no rights; adding one asks for an administrator through Windows' own prompt.
use super::{mta, sta, wide};
use crate::error::{AppError, Result};
use std::path::Path;
use windows::core::{w, BSTR, PCWSTR};
use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
use windows::Win32::NetworkManagement::WindowsFirewall::{INetFwPolicy2, NetFwPolicy2, NET_FW_ACTION_ALLOW};
use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
use windows::Win32::System::SystemInformation::GetSystemDirectoryW;
use windows::Win32::System::Threading::{GetExitCodeProcess, WaitForSingleObject};
use windows::Win32::UI::Shell::{ShellExecuteExW, SEE_MASK_FLAG_NO_UI, SEE_MASK_NOASYNC, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW};
use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

/// Whether the rule exists, is on and is meant for this very program.
pub fn allows(name: &str, exe: &Path) -> bool {
    let (name, exe) = (name.to_string(), exe.to_string_lossy().to_string());
    mta(move || unsafe {
        let p: INetFwPolicy2 = CoCreateInstance(&NetFwPolicy2, None, CLSCTX_ALL)?;
        let r = p.Rules()?.Item(&BSTR::from(name))?;
        Ok(r.Enabled()?.as_bool() && r.Action()? == NET_FW_ACTION_ALLOW && r.ApplicationName()?.to_string().eq_ignore_ascii_case(&exe))
    })
    .unwrap_or(false)
}
/// Only this program, only this port, only from the same network.
pub fn allow(name: &str, exe: &Path, port: u16) -> Result<()> {
    let exe = exe.to_string_lossy();
    if exe.contains('"') || name.contains('"') {
        return Err(AppError::new("Vitrine is in a folder with an unusual name."));
    }
    let args = wide(&format!("advfirewall firewall add rule name=\"{name}\" dir=in action=allow program=\"{exe}\" protocol=TCP localport={port} remoteip=localsubnet profile=any"));
    sta(move || unsafe {
        let mut b = [0u16; 260];
        GetSystemDirectoryW(Some(&mut b));
        let netsh = wide(&format!("{}\\netsh.exe", super::from_wide(&b)));
        let mut i = SHELLEXECUTEINFOW {
            cbSize: size_of::<SHELLEXECUTEINFOW>() as u32,
            fMask: SEE_MASK_NOASYNC | SEE_MASK_FLAG_NO_UI | SEE_MASK_NOCLOSEPROCESS,
            lpVerb: w!("runas"),
            lpFile: PCWSTR(netsh.as_ptr()),
            lpParameters: PCWSTR(args.as_ptr()),
            nShow: SW_HIDE.0,
            ..Default::default()
        };
        ShellExecuteExW(&mut i).map_err(|e| if e.code().0 as u32 == 0x800704C7 { AppError::new("Nothing was changed. Vitrine needs this to receive photos.") } else { e.into() })?;
        let mut code = 1;
        let done = WaitForSingleObject(i.hProcess, 30_000) == WAIT_OBJECT_0 && GetExitCodeProcess(i.hProcess, &mut code).is_ok();
        let _ = CloseHandle(i.hProcess);
        if done && code == 0 { Ok(()) } else { Err(AppError::new("Windows didn't add the firewall rule.")) }
    })
}
