//! File search. Uses the Windows Search index through its documented OLE DB
//! provider, and falls back to a time-boxed scan of the user's own folders.
use super::{mta, take, wide};
use crate::error::{AppError, Result};
use crate::platform::types::{FileHit, FileSearch};
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};
use windows::core::{BSTR, GUID, PCWSTR};
use windows::Win32::System::Com::*;
use windows::Win32::System::Variant::VARIANT;
use windows::Win32::UI::Shell::*;

unsafe fn call(d: &IDispatch, name: &str, flags: DISPATCH_FLAGS, mut args: Vec<VARIANT>) -> windows::core::Result<VARIANT> {
    let w = wide(name);
    let mut id = 0i32;
    d.GetIDsOfNames(&GUID::zeroed(), &PCWSTR(w.as_ptr()), 1, 0x400, &mut id)?;
    args.reverse();
    let p = DISPPARAMS { rgvarg: args.as_mut_ptr(), cArgs: args.len() as u32, ..Default::default() };
    let mut out = VARIANT::default();
    d.Invoke(id, &GUID::zeroed(), 0x400, flags, &p, Some(&mut out), None, None)?;
    Ok(out)
}
unsafe fn get(d: &IDispatch, name: &str, args: Vec<VARIANT>) -> windows::core::Result<VARIANT> {
    call(d, name, DISPATCH_PROPERTYGET | DISPATCH_METHOD, args)
}

/// Escapes user text for a LIKE pattern inside the search SQL dialect.
pub fn like(q: &str) -> String {
    let mut s = String::new();
    for c in q.chars().filter(|c| !c.is_control()).take(100) {
        match c {
            '\'' => s.push_str("''"),
            '%' | '_' | '[' => {
                s.push('[');
                s.push(c);
                s.push(']');
            }
            _ => s.push(c),
        }
    }
    s
}
/// `ItemPathDisplay` is localised on non-English Windows ("C:\\Użytkownicy"),
/// so real paths are taken from the item URL (`file:C:/Users/...`).
fn url_path(u: &str) -> Option<PathBuf> {
    let p = u.strip_prefix("file:")?.trim_start_matches("///").replace('/', "\\");
    Some(PathBuf::from(p))
}
unsafe fn indexed(q: &str, limit: usize) -> windows::core::Result<Vec<PathBuf>> {
    let conn: IDispatch = CoCreateInstance(&CLSIDFromProgID(PCWSTR(wide("ADODB.Connection").as_ptr()))?, None, CLSCTX_INPROC_SERVER)?;
    call(&conn, "Open", DISPATCH_METHOD, vec![VARIANT::from("Provider=Search.CollatorDSO;Extended Properties='Application=Windows';")])?;
    let words: Vec<String> = q.split_whitespace().take(6).map(|w| format!("System.FileName LIKE '%{}%'", like(w))).collect();
    let sql = format!("SELECT TOP {} System.ItemUrl FROM SystemIndex WHERE SCOPE='file:' AND {} ORDER BY System.DateModified DESC", limit * 4, words.join(" AND "));
    let rs = IDispatch::try_from(&call(&conn, "Execute", DISPATCH_METHOD, vec![VARIANT::from(sql.as_str())])?)?;
    let mut out = vec![];
    while !bool::try_from(&get(&rs, "EOF", vec![])?)? && out.len() < limit * 4 {
        let fields = IDispatch::try_from(&get(&rs, "Fields", vec![])?)?;
        let f = IDispatch::try_from(&get(&fields, "Item", vec![VARIANT::from(0i32)])?)?;
        if let Ok(s) = BSTR::try_from(&get(&f, "Value", vec![])?) {
            out.extend(url_path(&s.to_string()));
        }
        call(&rs, "MoveNext", DISPATCH_METHOD, vec![])?;
    }
    let _ = call(&conn, "Close", DISPATCH_METHOD, vec![]);
    Ok(out)
}

fn user_folders() -> Vec<PathBuf> {
    [FOLDERID_Desktop, FOLDERID_Documents, FOLDERID_Downloads, FOLDERID_Pictures, FOLDERID_Music, FOLDERID_Videos]
        .iter()
        .filter_map(|f| unsafe { SHGetKnownFolderPath(f, KF_FLAG_DEFAULT, None).ok().map(|p| PathBuf::from(take(p))) })
        .collect()
}
/// Breadth-first so shallow, more relevant files win when time runs out.
pub fn scan(roots: Vec<PathBuf>, q: &str, limit: usize, budget: Duration) -> (Vec<PathBuf>, bool) {
    let words: Vec<String> = q.to_lowercase().split_whitespace().map(String::from).collect();
    let end = Instant::now() + budget;
    let mut queue: std::collections::VecDeque<PathBuf> = roots.into();
    let mut out = vec![];
    while let Some(d) = queue.pop_front() {
        for e in std::fs::read_dir(d).into_iter().flatten().flatten() {
            if Instant::now() > end || out.len() >= limit * 2 {
                return (out, false);
            }
            let name = e.file_name().to_string_lossy().to_lowercase();
            if words.iter().all(|w| name.contains(w)) {
                out.push(e.path());
            }
            if e.file_type().map(|t| t.is_dir()).unwrap_or(false) && !name.starts_with('.') && name != "node_modules" {
                queue.push_back(e.path());
            }
        }
    }
    (out, true)
}
fn describe(p: &Path) -> Option<FileHit> {
    let m = std::fs::metadata(p).ok()?;
    Some(FileHit {
        path: p.to_string_lossy().into(),
        name: p.file_name()?.to_string_lossy().into(),
        is_dir: m.is_dir(),
        size: m.len(),
        modified: m.modified().ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_millis() as i64).unwrap_or(0),
    })
}
pub fn search(q: String, limit: usize) -> Result<FileSearch> {
    let q = q.trim().to_string();
    if q.chars().count() < 2 {
        return Err(AppError::new("Type at least two characters to search files."));
    }
    mta(move || {
        let (paths, source, note) = match unsafe { indexed(&q, limit) } {
            Ok(v) => (v, "index", None),
            Err(_) => {
                let (v, done) = scan(user_folders(), &q, limit, Duration::from_millis(1500));
                let n = if done { "Windows Search is off, so only your personal folders were searched." } else { "Windows Search is off. Your personal folders were only partly searched." };
                (v, "scan", Some(n.to_string()))
            }
        };
        let lq = q.to_lowercase();
        let mut hits: Vec<FileHit> = paths.iter().filter_map(|p| describe(p)).collect();
        hits.sort_by_key(|h| {
            let n = h.name.to_lowercase();
            let noisy = h.path.contains("\\AppData\\") || h.path.contains("\\node_modules\\") || h.path.contains("\\.");
            (noisy, if n == lq || n.split('.').next() == Some(&lq) { 0 } else if n.starts_with(&lq) { 1 } else { 2 }, std::cmp::Reverse(h.modified))
        });
        hits.truncate(limit);
        Ok(FileSearch { hits, source: source.into(), note })
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn like_escapes_sql_and_wildcards() {
        assert_eq!(like("o'b%_["), "o''b[%][_][[]");
    }
    #[test]
    fn scan_finds_nested_files() {
        let d = std::env::temp_dir().join(format!("vitrine-scan-{}", std::process::id()));
        std::fs::create_dir_all(d.join("a/b")).unwrap();
        std::fs::write(d.join("a/b/Quarterly Report.txt"), "x").unwrap();
        let (v, done) = scan(vec![d.clone()], "report quarter", 5, Duration::from_secs(5));
        assert!(done && v.len() == 1);
        std::fs::remove_dir_all(d).ok();
    }
}

/// Reads the real index of this PC: `cargo test live_ -- --ignored --nocapture`
#[cfg(test)]
mod live {
    #[test]
    #[ignore]
    fn live_index_returns_files() {
        let r = super::search("roblox".into(), 8).unwrap();
        println!("{} hits from {}", r.hits.len(), r.source);
        assert!(r.hits.iter().all(|h| std::path::Path::new(&h.path).exists()));
    }
}
