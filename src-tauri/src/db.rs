//! Persistence layer: a single SQLite file holding profiles, their config
//! sections, imported media records, launch usage and search history.
use crate::error::{AppError, Result};
use rusqlite::{params, Connection, OptionalExtension};
use serde::Serialize;
use serde_json::Value;
use std::collections::BTreeMap;
use std::path::Path;
use std::sync::Mutex;

pub const SCHEMA_VERSION: i64 = 1;
/// The config sections a profile consists of. Anything else is rejected.
pub const SECTIONS: &[&str] =
    &["appearance", "dock", "bar", "island", "switcher", "icons", "library", "wallpaper", "widgets", "control", "windows", "search", "shortcuts", "general"];

pub struct Db(Mutex<Connection>);

#[derive(Serialize, Clone, Debug, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Profile {
    pub id: i64,
    pub name: String,
    pub active: bool,
    pub updated_at: i64,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Asset {
    pub id: String,
    pub kind: String,
    pub name: String,
    pub path: String,
    pub mask: Option<String>,
}
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Usage {
    pub id: String,
    pub launches: i64,
    pub last: i64,
}

pub fn now() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

pub fn clean_profile_name(name: &str) -> Result<String> {
    let n: String = name.trim().chars().filter(|c| !c.is_control()).take(60).collect();
    if n.is_empty() {
        return Err(AppError::new("Give the profile a name."));
    }
    Ok(n)
}

impl Db {
    pub fn open(path: &Path) -> Result<Self> {
        Self::init(Connection::open(path)?)
    }
    fn init(c: Connection) -> Result<Self> {
        c.pragma_update(None, "journal_mode", "WAL").ok();
        c.pragma_update(None, "synchronous", "NORMAL")?;
        c.pragma_update(None, "foreign_keys", "ON")?;
        let v: i64 = c.query_row("PRAGMA user_version", [], |r| r.get(0))?;
        if v > SCHEMA_VERSION {
            return Err(AppError::new("This database was created by a newer version of Vitrine."));
        }
        c.execute_batch(
            "CREATE TABLE IF NOT EXISTS profiles(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS config(profile INTEGER NOT NULL REFERENCES profiles(id) ON DELETE CASCADE, section TEXT NOT NULL, json TEXT NOT NULL, PRIMARY KEY(profile, section));
             CREATE TABLE IF NOT EXISTS assets(id TEXT PRIMARY KEY, kind TEXT NOT NULL, name TEXT NOT NULL, created INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS usage(app TEXT PRIMARY KEY, launches INTEGER NOT NULL, last INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS history(q TEXT PRIMARY KEY COLLATE NOCASE, ts INTEGER NOT NULL);
             CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);",
        )?;
        c.pragma_update(None, "user_version", SCHEMA_VERSION)?;
        let n: i64 = c.query_row("SELECT COUNT(*) FROM profiles", [], |r| r.get(0))?;
        if n == 0 {
            c.execute("INSERT INTO profiles(name,active,updated) VALUES('Default',1,?1)", [now()])?;
        }
        Ok(Self(Mutex::new(c)))
    }
    fn c(&self) -> std::sync::MutexGuard<'_, Connection> {
        self.0.lock().unwrap_or_else(|p| p.into_inner())
    }

    pub fn active(&self) -> Result<i64> {
        let c = self.c();
        let id: Option<i64> = c.query_row("SELECT id FROM profiles WHERE active=1 LIMIT 1", [], |r| r.get(0)).optional()?;
        match id {
            Some(i) => Ok(i),
            None => {
                let i: i64 = c.query_row("SELECT MIN(id) FROM profiles", [], |r| r.get(0))?;
                c.execute("UPDATE profiles SET active=1 WHERE id=?1", [i])?;
                Ok(i)
            }
        }
    }
    pub fn profiles(&self) -> Result<Vec<Profile>> {
        let c = self.c();
        let mut s = c.prepare("SELECT id,name,active,updated FROM profiles ORDER BY id")?;
        let v = s
            .query_map([], |r| Ok(Profile { id: r.get(0)?, name: r.get(1)?, active: r.get::<_, i64>(2)? != 0, updated_at: r.get(3)? }))?
            .collect::<std::result::Result<_, _>>()?;
        Ok(v)
    }
    pub fn sections(&self, profile: i64) -> Result<BTreeMap<String, Value>> {
        let c = self.c();
        let mut s = c.prepare("SELECT section,json FROM config WHERE profile=?1")?;
        let mut out = BTreeMap::new();
        let rows = s.query_map([profile], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (k, j) = row?;
            // A corrupt section falls back to defaults instead of blocking startup.
            if let Ok(v) = serde_json::from_str(&j) {
                out.insert(k, v);
            }
        }
        Ok(out)
    }
    pub fn save_section(&self, profile: i64, section: &str, json: &Value) -> Result<()> {
        if !SECTIONS.contains(&section) {
            return Err(AppError::new(format!("Unknown settings section \"{section}\".")));
        }
        if !json.is_object() {
            return Err(AppError::new("Settings must be an object."));
        }
        let c = self.c();
        c.execute(
            "INSERT INTO config(profile,section,json) VALUES(?1,?2,?3) ON CONFLICT(profile,section) DO UPDATE SET json=excluded.json",
            params![profile, section, json.to_string()],
        )?;
        c.execute("UPDATE profiles SET updated=?2 WHERE id=?1", params![profile, now()])?;
        Ok(())
    }
    pub fn create_profile(&self, name: &str, copy_from: Option<i64>) -> Result<i64> {
        let name = clean_profile_name(name)?;
        let mut c = self.c();
        let tx = c.transaction()?;
        tx.execute("INSERT INTO profiles(name,active,updated) VALUES(?1,0,?2)", params![name, now()])?;
        let id = tx.last_insert_rowid();
        if let Some(src) = copy_from {
            tx.execute("INSERT INTO config(profile,section,json) SELECT ?1,section,json FROM config WHERE profile=?2", params![id, src])?;
        }
        tx.commit()?;
        Ok(id)
    }
    pub fn rename_profile(&self, id: i64, name: &str) -> Result<()> {
        let name = clean_profile_name(name)?;
        let n = self.c().execute("UPDATE profiles SET name=?2 WHERE id=?1", params![id, name])?;
        if n == 0 { Err(AppError::new("That profile no longer exists.")) } else { Ok(()) }
    }
    pub fn delete_profile(&self, id: i64) -> Result<()> {
        let c = self.c();
        let n: i64 = c.query_row("SELECT COUNT(*) FROM profiles", [], |r| r.get(0))?;
        if n <= 1 {
            return Err(AppError::new("You need at least one profile."));
        }
        let active: i64 = c.query_row("SELECT active FROM profiles WHERE id=?1", [id], |r| r.get(0))?;
        if active != 0 {
            return Err(AppError::new("Switch to another profile before deleting this one."));
        }
        c.execute("DELETE FROM profiles WHERE id=?1", [id])?;
        Ok(())
    }
    pub fn activate_profile(&self, id: i64) -> Result<()> {
        let mut c = self.c();
        let tx = c.transaction()?;
        let ok: i64 = tx.query_row("SELECT COUNT(*) FROM profiles WHERE id=?1", [id], |r| r.get(0))?;
        if ok == 0 {
            return Err(AppError::new("That profile no longer exists."));
        }
        tx.execute("UPDATE profiles SET active=(id=?1)", [id])?;
        tx.commit()?;
        Ok(())
    }
    pub fn clear_profile(&self, id: i64) -> Result<()> {
        self.c().execute("DELETE FROM config WHERE profile=?1", [id])?;
        Ok(())
    }

    pub fn add_asset(&self, id: &str, kind: &str, name: &str) -> Result<()> {
        self.c().execute(
            "INSERT INTO assets(id,kind,name,created) VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET kind=excluded.kind",
            params![id, kind, name, now()],
        )?;
        Ok(())
    }
    pub fn assets(&self) -> Result<Vec<(String, String, String)>> {
        let c = self.c();
        let mut s = c.prepare("SELECT id,kind,name FROM assets ORDER BY created DESC")?;
        let v = s.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))?.collect::<std::result::Result<_, _>>()?;
        Ok(v)
    }
    pub fn remove_asset(&self, id: &str) -> Result<()> {
        self.c().execute("DELETE FROM assets WHERE id=?1", [id])?;
        Ok(())
    }
    /// True when any profile still references the asset id.
    pub fn asset_in_use(&self, id: &str) -> Result<bool> {
        let n: i64 = self.c().query_row("SELECT COUNT(*) FROM config WHERE instr(json,?1)>0", [id], |r| r.get(0))?;
        Ok(n > 0)
    }

    pub fn record_launch(&self, app: &str) -> Result<()> {
        self.c().execute(
            "INSERT INTO usage(app,launches,last) VALUES(?1,1,?2) ON CONFLICT(app) DO UPDATE SET launches=launches+1,last=excluded.last",
            params![app, now()],
        )?;
        Ok(())
    }
    pub fn usage(&self) -> Result<Vec<Usage>> {
        let c = self.c();
        let mut s = c.prepare("SELECT app,launches,last FROM usage ORDER BY last DESC LIMIT 500")?;
        let v = s.query_map([], |r| Ok(Usage { id: r.get(0)?, launches: r.get(1)?, last: r.get(2)? }))?.collect::<std::result::Result<_, _>>()?;
        Ok(v)
    }
    pub fn add_history(&self, q: &str) -> Result<()> {
        let q = q.trim();
        if q.is_empty() || q.len() > 200 {
            return Ok(());
        }
        let c = self.c();
        c.execute("INSERT INTO history(q,ts) VALUES(?1,?2) ON CONFLICT(q) DO UPDATE SET ts=excluded.ts", params![q, now()])?;
        c.execute("DELETE FROM history WHERE q NOT IN (SELECT q FROM history ORDER BY ts DESC LIMIT 30)", [])?;
        Ok(())
    }
    pub fn history(&self) -> Result<Vec<String>> {
        let c = self.c();
        let mut s = c.prepare("SELECT q FROM history ORDER BY ts DESC LIMIT 12")?;
        let v = s.query_map([], |r| r.get(0))?.collect::<std::result::Result<_, _>>()?;
        Ok(v)
    }
    pub fn clear_history(&self) -> Result<()> {
        self.c().execute("DELETE FROM history", [])?;
        Ok(())
    }
    pub fn meta(&self, k: &str) -> Result<Option<String>> {
        Ok(self.c().query_row("SELECT v FROM meta WHERE k=?1", [k], |r| r.get(0)).optional()?)
    }
    pub fn set_meta(&self, k: &str, v: &str) -> Result<()> {
        self.c().execute("INSERT INTO meta(k,v) VALUES(?1,?2) ON CONFLICT(k) DO UPDATE SET v=excluded.v", params![k, v])?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn mem() -> Db {
        Db::init(Connection::open_in_memory().unwrap()).unwrap()
    }
    #[test]
    fn sections_roundtrip_and_reject_unknown() {
        let d = mem();
        let p = d.active().unwrap();
        d.save_section(p, "dock", &json!({"size": 3})).unwrap();
        d.save_section(p, "dock", &json!({"size": 4})).unwrap();
        assert_eq!(d.sections(p).unwrap()["dock"]["size"], 4);
        assert!(d.save_section(p, "nope", &json!({})).is_err());
        assert!(d.save_section(p, "dock", &json!([1])).is_err());
    }
    #[test]
    fn profile_lifecycle() {
        let d = mem();
        let a = d.active().unwrap();
        d.save_section(a, "dock", &json!({"x": 1})).unwrap();
        let b = d.create_profile("  Work ", Some(a)).unwrap();
        assert_eq!(d.sections(b).unwrap()["dock"]["x"], 1);
        d.save_section(b, "dock", &json!({"x": 2})).unwrap();
        assert_eq!(d.sections(a).unwrap()["dock"]["x"], 1, "a copy must be independent");
        assert!(d.delete_profile(a).is_err(), "the active profile is protected");
        d.activate_profile(b).unwrap();
        d.delete_profile(a).unwrap();
        assert_eq!(d.profiles().unwrap().len(), 1);
        assert_eq!(d.profiles().unwrap()[0].name, "Work");
        assert!(d.delete_profile(b).is_err(), "the last profile is protected");
        assert!(d.rename_profile(b, "   ").is_err());
    }
    #[test]
    fn survives_reopen() {
        let dir = std::env::temp_dir().join(format!("vitrine-db-{}", now()));
        std::fs::create_dir_all(&dir).unwrap();
        let f = dir.join("t.db");
        {
            let d = Db::open(&f).unwrap();
            d.save_section(d.active().unwrap(), "icons", &json!({"g": true})).unwrap();
        }
        let d = Db::open(&f).unwrap();
        assert_eq!(d.sections(d.active().unwrap()).unwrap()["icons"]["g"], true);
        drop(d);
        std::fs::remove_dir_all(&dir).ok();
    }
    #[test]
    fn history_is_unique_and_recent_first() {
        let d = mem();
        for q in ["a", "b", "A"] {
            d.add_history(q).unwrap();
            std::thread::sleep(std::time::Duration::from_millis(3));
        }
        assert_eq!(d.history().unwrap(), vec!["a".to_string(), "b".into()]);
        d.record_launch("x").unwrap();
        d.record_launch("x").unwrap();
        assert_eq!(d.usage().unwrap()[0].launches, 2);
    }
}
