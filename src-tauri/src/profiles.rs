//! Profile export/import. A `.vitrine` file is a zip with a versioned
//! `manifest.json` plus every custom image the profile references.
use crate::db::{now, Db, SECTIONS};
use crate::error::{AppError, Result};
use crate::media::{hash_hex, valid_asset_id, Media};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::BTreeMap;
use std::io::{Read, Write};
use std::path::Path;

pub const FORMAT: &str = "vitrine-profile";
pub const VERSION: u32 = 1;
const MAX_MANIFEST: u64 = 8 * 1024 * 1024;
const MAX_ASSET: u64 = 500 * 1024 * 1024;
const MAX_TOTAL: u64 = 1024 * 1024 * 1024;

#[derive(Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
struct Manifest {
    format: String,
    version: u32,
    name: String,
    exported_at: i64,
    sections: BTreeMap<String, Value>,
    #[serde(default)]
    assets: Vec<AssetRef>,
}
#[derive(Serialize, Deserialize)]
struct AssetRef {
    id: String,
    kind: String,
    name: String,
}

pub fn export(db: &Db, media: &Media, profile: i64, dest: &Path) -> Result<usize> {
    let name = db.profiles()?.into_iter().find(|p| p.id == profile).map(|p| p.name).ok_or_else(|| AppError::new("That profile no longer exists."))?;
    let sections = db.sections(profile)?;
    let blob = serde_json::to_string(&sections)?;
    let assets: Vec<AssetRef> = db
        .assets()?
        .into_iter()
        .filter(|(id, ..)| blob.contains(id.as_str()) && media.asset_path(id).map(|p| p.exists()).unwrap_or(false))
        .map(|(id, kind, name)| AssetRef { id, kind, name })
        .collect();
    let count = assets.len();
    // Write beside the target first so a failed export never leaves a broken file.
    let tmp = dest.with_extension("vitrine.tmp");
    let mut z = zip::ZipWriter::new(std::fs::File::create(&tmp)?);
    let opt = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated).large_file(true);
    let ids: Vec<String> = assets.iter().map(|a| a.id.clone()).collect();
    let m = Manifest { format: FORMAT.into(), version: VERSION, name, exported_at: now(), sections, assets };
    z.start_file("manifest.json", opt)?;
    z.write_all(&serde_json::to_vec_pretty(&m)?)?;
    for id in ids {
        z.start_file(format!("assets/{id}"), opt)?;
        std::io::copy(&mut std::fs::File::open(media.asset_path(&id)?)?, &mut z)?;
    }
    z.finish()?;
    std::fs::rename(&tmp, dest)?;
    Ok(count)
}

pub fn import(db: &Db, media: &Media, src: &Path) -> Result<i64> {
    let bad = || AppError::new("This isn't a Vitrine profile, or the file is damaged.");
    let mut z = zip::ZipArchive::new(std::fs::File::open(src)?).map_err(|_| bad())?;
    let m: Manifest = {
        let f = z.by_name("manifest.json").map_err(|_| bad())?;
        if f.size() > MAX_MANIFEST {
            return Err(bad());
        }
        let mut s = String::new();
        f.take(MAX_MANIFEST).read_to_string(&mut s).map_err(|_| bad())?;
        serde_json::from_str(&s).map_err(|_| bad())?
    };
    if m.format != FORMAT {
        return Err(bad());
    }
    if m.version > VERSION || m.version == 0 {
        return Err(AppError::new(format!("This profile uses format version {}. This version of Vitrine reads up to version {VERSION}.", m.version)));
    }
    if m.sections.iter().any(|(k, v)| !SECTIONS.contains(&k.as_str()) || !v.is_object()) {
        return Err(AppError::new("The profile contains settings this version doesn't recognise."));
    }
    // Verify every asset before touching the database.
    let mut total = 0u64;
    let mut loaded = vec![];
    for a in &m.assets {
        if !valid_asset_id(&a.id) || !matches!(a.kind.as_str(), "icon" | "wallpaper") {
            return Err(bad());
        }
        let f = z.by_name(&format!("assets/{}", a.id)).map_err(|_| AppError::new("The profile is missing one of its images."))?;
        let mut buf = vec![];
        f.take(MAX_ASSET + 1).read_to_end(&mut buf).map_err(|_| bad())?;
        total += buf.len() as u64;
        if buf.len() as u64 > MAX_ASSET || total > MAX_TOTAL {
            return Err(AppError::new("The profile's images are too large."));
        }
        if hash_hex(&buf) != a.id.split('.').next().unwrap_or("") {
            return Err(AppError::new("One of the profile's images is damaged."));
        }
        loaded.push((a, buf));
    }
    for (a, buf) in loaded {
        let ext = a.id.rsplit('.').next().unwrap_or("");
        let stored = media.store(db, &buf, ext, &a.kind, &a.name)?;
        if stored.id != a.id {
            std::fs::write(media.asset_path(&a.id)?, &buf)?;
            db.add_asset(&a.id, &a.kind, &a.name)?;
        }
    }
    let id = db.create_profile(&m.name, None)?;
    for (k, v) in &m.sections {
        db.save_section(id, k, v)?;
    }
    Ok(id)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    fn env(n: &str) -> (std::path::PathBuf, Db, Media) {
        let d = std::env::temp_dir().join(format!("vitrine-prof-{n}-{}", now()));
        std::fs::create_dir_all(&d).unwrap();
        let db = Db::open(&d.join("t.db")).unwrap();
        let m = Media::new(d.join("media")).unwrap();
        (d, db, m)
    }
    #[test]
    fn export_import_roundtrip_with_assets() {
        let (d1, db1, m1) = env("a");
        let png = crate::media::encode_png(&image::DynamicImage::new_rgba8(8, 8)).unwrap();
        let a = m1.store(&db1, &png, "png", "icon", "logo").unwrap();
        let p = db1.active().unwrap();
        db1.save_section(p, "icons", &json!({"overrides": {"x": {"asset": a.id}}})).unwrap();
        let f = d1.join("out.vitrine");
        assert_eq!(export(&db1, &m1, p, &f).unwrap(), 1);
        let (d2, db2, m2) = env("b");
        let id = import(&db2, &m2, &f).unwrap();
        assert_eq!(db2.sections(id).unwrap()["icons"]["overrides"]["x"]["asset"], json!(a.id));
        assert!(m2.asset_path(&a.id).unwrap().exists());
        for d in [d1, d2] {
            std::fs::remove_dir_all(d).ok();
        }
    }
    #[test]
    fn rejects_garbage_future_and_unknown() {
        let (d, db, m) = env("c");
        let f = d.join("bad.vitrine");
        std::fs::write(&f, b"not a zip").unwrap();
        assert!(import(&db, &m, &f).is_err());
        let write = |v: Value| {
            let mut z = zip::ZipWriter::new(std::fs::File::create(&f).unwrap());
            z.start_file("manifest.json", zip::write::SimpleFileOptions::default()).unwrap();
            z.write_all(v.to_string().as_bytes()).unwrap();
            z.finish().unwrap();
        };
        write(json!({"format": FORMAT, "version": 99, "name": "x", "exportedAt": 0, "sections": {}}));
        assert!(import(&db, &m, &f).unwrap_err().0.contains("version 99"));
        write(json!({"format": FORMAT, "version": 1, "name": "x", "exportedAt": 0, "sections": {"evil": {}}}));
        assert!(import(&db, &m, &f).is_err());
        write(json!({"format": FORMAT, "version": 1, "name": "x", "exportedAt": 0, "sections": {}, "assets": [{"id": "../../a.png", "kind": "icon", "name": "n"}]}));
        assert!(import(&db, &m, &f).is_err());
        assert_eq!(db.profiles().unwrap().len(), 1, "failed imports must not create profiles");
        std::fs::remove_dir_all(d).ok();
    }
}
