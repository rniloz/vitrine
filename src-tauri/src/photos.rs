//! Receives pictures from a phone on the same network. A tiny web server, off
//! until the user turns it on, serves one page and takes images. Only someone
//! who knows the secret address from the QR code gets an answer, only images
//! are taken, and nothing leaves the temporary folder until it is accepted.
use crate::db::{now, Db};
use crate::error::{AppError, Result};
use crate::platform as os;
use serde::Serialize;
use serde_json::{json, Value};
use std::io::{Read, Write};
use std::net::{IpAddr, Ipv4Addr, Shutdown, TcpListener, TcpStream, UdpSocket};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicI64, AtomicUsize, Ordering::Relaxed};
use std::sync::{Arc, Mutex, MutexGuard};
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter, Manager};

const PORT: u16 = 48211;
const MAX_FILE: u64 = 80 << 20;
/// For everything that waits for an answer together.
const MAX_TOTAL: u64 = 600 << 20;
const MAX_COUNT: usize = 50;
const MAX_CONNECTIONS: usize = 8;
const MAX_HEAD: usize = 16 << 10;
/// Unanswered pictures are deleted after this long.
const KEEP_MS: i64 = 5 * 60_000;
/// A phone that went quiet isn't going to send the rest.
const QUIET_MS: i64 = 15_000;
const PAGE: &str = include_str!("photos.html");
const ICON: &[u8] = include_bytes!("../icons/128x128@2x.png");

#[derive(Clone)]
struct Item {
    name: String,
    ext: &'static str,
    file: PathBuf,
}
struct Offer {
    id: String,
    ip: IpAddr,
    from: &'static str,
    /// Sent one by one, without saying how many will follow.
    loose: bool,
    expected: usize,
    total: u64,
    got: u64,
    active: usize,
    next: usize,
    items: Vec<Item>,
    thumb: Option<PathBuf>,
    touched: i64,
}
impl Offer {
    fn ready(&self) -> bool {
        self.active == 0 && !self.items.is_empty() && self.items.len() >= self.expected
    }
}
/// What the island shows.
#[derive(Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct OfferView {
    id: String,
    from: &'static str,
    count: usize,
    name: Option<String>,
    total: u64,
    got: u64,
    ready: bool,
    thumb: Option<String>,
}
#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PhotoState {
    on: bool,
    listening: bool,
    /// Whether the Windows firewall lets the phone through.
    allowed: bool,
    url: Option<String>,
    qr: Option<String>,
    qr_size: i32,
    folder: String,
    error: Option<String>,
}
#[derive(Serialize)]
pub struct Saved {
    folder: String,
    files: Vec<String>,
}
#[derive(Default)]
struct Inner {
    token: String,
    offers: Vec<Offer>,
    /// How recent offers ended, so the phone can say so.
    ended: Vec<(String, &'static str)>,
    stop: Option<Arc<AtomicBool>>,
    error: Option<String>,
}
pub struct Photos {
    app: AppHandle,
    dir: PathBuf,
    folder: PathBuf,
    inner: Mutex<Inner>,
    connections: AtomicUsize,
    shown: AtomicI64,
}

/// End-to-end tests stay on this PC, which also keeps the firewall quiet.
fn isolated() -> bool {
    crate::debug_args().is_some() && std::env::var_os("VITRINE_ISOLATE").is_some()
}
fn secret() -> Result<String> {
    let mut b = [0u8; 16];
    getrandom::fill(&mut b).map_err(|_| AppError::new("Windows gave no random numbers."))?;
    Ok(b.iter().map(|b| format!("{b:02x}")).collect())
}
fn same_secret(a: &str, b: &str) -> bool {
    !a.is_empty() && a.len() == b.len() && a.bytes().zip(b.bytes()).fold(0, |d, (x, y)| d | (x ^ y)) == 0
}
fn nearby(ip: IpAddr) -> bool {
    matches!(ip, IpAddr::V4(v) if v.is_private() || v.is_link_local() || v.is_loopback())
}
/// This PC's address on its network. "Connecting" UDP only picks a route; nothing is sent.
fn address() -> Option<Ipv4Addr> {
    if isolated() {
        return Some(Ipv4Addr::LOCALHOST);
    }
    let s = UdpSocket::bind("0.0.0.0:0").ok()?;
    s.connect("192.0.2.1:9").ok()?;
    match s.local_addr().ok()?.ip() {
        IpAddr::V4(v) if nearby(IpAddr::V4(v)) && !v.is_loopback() => Some(v),
        _ => None,
    }
}
/// The type by content; the name a phone sends proves nothing.
fn image_kind(head: &[u8]) -> Option<&'static str> {
    match head {
        [0xFF, 0xD8, 0xFF, ..] => Some("jpg"),
        [0x89, b'P', b'N', b'G', 0x0D, 0x0A, 0x1A, 0x0A, ..] => Some("png"),
        [b'G', b'I', b'F', b'8', ..] => Some("gif"),
        [b'R', b'I', b'F', b'F', _, _, _, _, b'W', b'E', b'B', b'P', ..] => Some("webp"),
        [_, _, _, _, b'f', b't', b'y', b'p', brand @ ..] if [&b"heic"[..], b"heix", b"mif1", b"msf1", b"hevc"].iter().any(|b| brand.starts_with(b)) => Some("heic"),
        _ => None,
    }
}
/// A name that is safe in any folder, without its extension.
fn clean_name(raw: &str) -> String {
    let stem = raw.rsplit(['/', '\\']).next().unwrap_or("");
    let stem = stem.rsplit_once('.').map_or(stem, |(s, _)| s);
    let s: String = stem.chars().filter(|c| c.is_alphanumeric() || " _-()".contains(*c)).take(60).collect();
    let s = s.trim();
    let up = s.to_ascii_uppercase();
    let device = matches!(up.as_str(), "CON" | "PRN" | "AUX" | "NUL") || (up.len() == 4 && (up.starts_with("COM") || up.starts_with("LPT")));
    if s.is_empty() || device { "Photo".into() } else { s.into() }
}
/// Moves a file without ever replacing another one.
fn place(from: &Path, dir: &Path, name: &str, ext: &str) -> Result<PathBuf> {
    for n in 1..10_000 {
        let to = dir.join(if n == 1 { format!("{name}.{ext}") } else { format!("{name} ({n}).{ext}") });
        // Creating it first claims the name.
        match std::fs::OpenOptions::new().write(true).create_new(true).open(&to) {
            Err(e) if e.kind() == std::io::ErrorKind::AlreadyExists => continue,
            Err(e) => return Err(e.into()),
            Ok(_) => {}
        }
        if std::fs::rename(from, &to).is_err() {
            if let Err(e) = std::fs::copy(from, &to) {
                let _ = std::fs::remove_file(&to);
                return Err(e.into());
            }
            let _ = std::fs::remove_file(from);
        }
        return Ok(to);
    }
    Err(AppError::new("There are too many pictures with that name."))
}
fn decode(s: &str) -> String {
    let (b, mut out, mut i) = (s.as_bytes(), vec![], 0);
    while i < b.len() {
        let hex = (b[i] == b'%').then(|| s.get(i + 1..i + 3)).flatten().and_then(|h| u8::from_str_radix(h, 16).ok());
        out.push(hex.unwrap_or(if b[i] == b'+' { b' ' } else { b[i] }));
        i += if hex.is_some() { 3 } else { 1 };
    }
    String::from_utf8_lossy(&out).into_owned()
}

struct Request {
    method: String,
    path: String,
    query: Vec<(String, String)>,
    agent: String,
    length: Option<u64>,
    expects: bool,
    /// Start of the body that arrived with the headers.
    rest: Vec<u8>,
}
impl Request {
    fn q(&self, k: &str) -> Option<&str> {
        self.query.iter().find(|x| x.0 == k).map(|x| x.1.as_str())
    }
}
fn parse(head: &str, rest: Vec<u8>) -> Option<Request> {
    let mut lines = head.split("\r\n");
    let mut first = lines.next()?.split(' ');
    let (method, target, version) = (first.next()?, first.next()?, first.next()?);
    if !version.starts_with("HTTP/1.") || !target.starts_with('/') {
        return None;
    }
    let (path, query) = target.split_once('?').unwrap_or((target, ""));
    let mut r = Request {
        method: method.into(),
        path: path.into(),
        query: query.split('&').filter_map(|p| p.split_once('=')).map(|(k, v)| (decode(k), decode(v))).collect(),
        agent: String::new(),
        length: None,
        expects: false,
        rest,
    };
    for l in lines {
        let Some((k, v)) = l.split_once(':') else { continue };
        let v = v.trim();
        match k.to_ascii_lowercase().as_str() {
            // Two lengths, or one next to chunks, is how requests get smuggled.
            "content-length" if r.length.is_some() => return None,
            "content-length" => r.length = Some(v.parse().ok()?),
            "transfer-encoding" => return None,
            "user-agent" => r.agent = v.chars().take(300).collect(),
            "expect" => r.expects = v.eq_ignore_ascii_case("100-continue"),
            _ => {}
        }
    }
    Some(r)
}
fn read_request(s: &mut TcpStream) -> Option<Request> {
    let (mut buf, mut part, until) = (vec![], [0u8; 4096], Instant::now() + Duration::from_secs(10));
    loop {
        if let Some(i) = buf.windows(4).position(|w| w == b"\r\n\r\n") {
            let rest = buf.split_off(i + 4);
            buf.truncate(i);
            return parse(std::str::from_utf8(&buf).ok()?, rest);
        }
        if buf.len() > MAX_HEAD || Instant::now() > until {
            return None;
        }
        match s.read(&mut part) {
            Ok(n) if n > 0 => buf.extend_from_slice(&part[..n]),
            _ => return None,
        }
    }
}
fn respond(s: &mut TcpStream, status: &str, kind: &str, body: &[u8]) {
    let head = format!(
        "HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\nCache-Control: no-store\r\nReferrer-Policy: no-referrer\r\nX-Content-Type-Options: nosniff\r\nContent-Security-Policy: default-src 'none'; img-src 'self' blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'\r\n\r\n",
        body.len()
    );
    let _ = s.write_all(head.as_bytes()).and_then(|_| s.write_all(body));
    let _ = s.shutdown(Shutdown::Write);
    // Closing with unread data would make the phone miss the answer.
    let _ = s.set_read_timeout(Some(Duration::from_millis(500)));
    let (mut part, until) = ([0u8; 16384], Instant::now() + Duration::from_secs(2));
    while Instant::now() < until && matches!(s.read(&mut part), Ok(n) if n > 0) {}
}
fn reply(s: &mut TcpStream, status: &str, v: Value) {
    respond(s, status, "application/json", v.to_string().as_bytes());
}
fn device(agent: &str) -> &'static str {
    if agent.contains("iPad") { "iPad" } else if agent.contains("iPhone") || agent.contains("Darwin") { "iPhone" } else { "your phone" }
}
/// A small, upright copy for the island.
fn thumbnail(from: &Path, to: &Path) -> Result<()> {
    use image::ImageDecoder;
    let mut d = image::ImageReader::open(from)?.with_guessed_format()?.into_decoder()?;
    let turn = d.orientation().unwrap_or(image::metadata::Orientation::NoTransforms);
    let mut img = image::DynamicImage::from_decoder(d)?.thumbnail(320, 320);
    img.apply_orientation(turn);
    Ok(img.to_rgb8().save(to)?)
}

impl Photos {
    pub fn new(app: AppHandle, media: &Path, pictures: PathBuf) -> Arc<Self> {
        let dir = media.join("incoming");
        // Whatever an earlier run left behind was never accepted.
        let _ = std::fs::remove_dir_all(&dir);
        Arc::new(Self { app, dir, folder: pictures.join("Vitrine"), inner: Mutex::default(), connections: AtomicUsize::new(0), shown: AtomicI64::new(0) })
    }
    fn lock(&self) -> MutexGuard<'_, Inner> {
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }
    fn wanted(&self) -> bool {
        self.app.state::<Db>().meta("photos_on").ok().flatten().as_deref() == Some("1")
    }
    fn rule() -> Option<(String, PathBuf)> {
        let exe = std::env::current_exe().ok()?;
        // One rule per copy of Vitrine, so an old one never passes for this one.
        Some((format!("Vitrine photos ({})", &crate::media::hash_hex(exe.to_string_lossy().to_lowercase().as_bytes())[..8]), exe))
    }
    fn allowed() -> bool {
        isolated() || Self::rule().is_some_and(|(name, exe)| os::firewall::allows(&name, &exe))
    }
    /// Starts listening if the user wants it. Never before the firewall rule
    /// exists: Windows would ask by itself and remember a "no" as a block.
    pub fn start(self: &Arc<Self>) {
        if !self.wanted() || self.lock().stop.is_some() || !Self::allowed() {
            return;
        }
        let r = (|| {
            let db = self.app.state::<Db>();
            let token = match db.meta("photos_token")?.filter(|t| t.len() == 32) {
                Some(t) => t,
                None => {
                    let t = secret()?;
                    db.set_meta("photos_token", &t)?;
                    t
                }
            };
            let ip = if isolated() { Ipv4Addr::LOCALHOST } else { Ipv4Addr::UNSPECIFIED };
            // The version that was just replaced may need a moment to let go.
            let mut tries = 0;
            let l = loop {
                match TcpListener::bind((ip, PORT)) {
                    Ok(l) => break l,
                    Err(_) if tries < 6 => {
                        tries += 1;
                        std::thread::sleep(Duration::from_millis(400));
                    }
                    Err(_) => return Err(AppError::new("Another program uses the port Vitrine needs for photos.")),
                }
            };
            Ok((l, token))
        })();
        let mut i = self.lock();
        match r {
            Err(e) => i.error = Some(e.0),
            Ok((l, token)) => {
                if i.stop.is_some() {
                    return;
                }
                let stop = Arc::new(AtomicBool::new(false));
                (i.token, i.error, i.stop) = (token, None, Some(stop.clone()));
                drop(i);
                let (me, flag) = (self.clone(), stop.clone());
                std::thread::spawn(move || me.accept(l, flag));
                let me = self.clone();
                std::thread::spawn(move || me.sweep(stop));
            }
        }
    }
    pub fn stop(&self) {
        let mut i = self.lock();
        if let Some(s) = i.stop.take() {
            s.store(true, Relaxed);
            // Wakes the thread that waits for a connection.
            let _ = TcpStream::connect_timeout(&(Ipv4Addr::LOCALHOST, PORT).into(), Duration::from_millis(300));
        }
        i.offers.clear();
        i.error = None;
        drop(i);
        let _ = std::fs::remove_dir_all(&self.dir);
        self.show(true);
    }
    pub fn set(self: &Arc<Self>, on: bool) -> Result<()> {
        self.app.state::<Db>().set_meta("photos_on", if on { "1" } else { "0" })?;
        if on { self.start() } else { self.stop() }
        Ok(())
    }
    pub fn allow(self: &Arc<Self>) -> Result<()> {
        let (name, exe) = Self::rule().ok_or_else(|| AppError::new("Vitrine can't find its own program file."))?;
        if !Self::allowed() {
            os::firewall::allow(&name, &exe, PORT)?;
        }
        if !Self::allowed() {
            return Err(AppError::new("Windows didn't add the firewall rule."));
        }
        self.start();
        Ok(())
    }
    /// A new address, which makes the old QR code useless.
    pub fn renew(self: &Arc<Self>) -> Result<()> {
        let t = secret()?;
        self.app.state::<Db>().set_meta("photos_token", &t)?;
        self.lock().token = t;
        Ok(())
    }
    pub fn state(&self) -> PhotoState {
        let (listening, token, error) = { let i = self.lock(); (i.stop.is_some(), i.token.clone(), i.error.clone()) };
        let url = address().filter(|_| listening).map(|a| format!("http://{a}:{PORT}/s/{token}/"));
        let code = url.as_deref().and_then(|u| qrcodegen::QrCode::encode_text(u, qrcodegen::QrCodeEcc::Medium).ok());
        PhotoState {
            on: self.wanted(),
            listening,
            allowed: Self::allowed(),
            error: error.or_else(|| (listening && url.is_none()).then(|| "This PC isn't connected to a home network.".into())),
            url,
            qr_size: code.as_ref().map_or(0, |c| c.size()),
            qr: code.map(|c| (0..c.size()).flat_map(|y| (0..c.size()).map(move |x| (x, y))).filter(|(x, y)| c.get_module(*x, *y)).map(|(x, y)| format!("M{x} {y}h1v1h-1z")).collect()),
            folder: self.folder.to_string_lossy().into(),
        }
    }
    pub fn list(&self) -> Vec<OfferView> {
        self.lock().offers.iter().map(|o| OfferView {
            id: o.id.clone(),
            from: o.from,
            count: o.expected.max(o.items.len()),
            name: o.items.first().map(|i| format!("{}.{}", i.name, i.ext)),
            total: o.total,
            got: o.got.min(o.total),
            ready: o.ready(),
            thumb: o.thumb.as_ref().map(|t| t.to_string_lossy().into()),
        }).collect()
    }
    /// Tells the island, but not for every few kilobytes.
    fn show(&self, always: bool) {
        let t = now();
        if always || t - self.shown.load(Relaxed) > 90 {
            self.shown.store(t, Relaxed);
            let _ = self.app.emit_to("overlay", "photos", self.list());
        }
    }
    fn end(i: &mut Inner, id: &str, how: &'static str) -> Option<Offer> {
        let at = i.offers.iter().position(|o| o.id == id)?;
        i.ended.push((id.into(), how));
        if i.ended.len() > 40 {
            i.ended.remove(0);
        }
        Some(i.offers.remove(at))
    }
    pub fn answer(&self, id: &str, accept: bool) -> Result<Option<Saved>> {
        let gone = || AppError::new("Those photos are no longer here.");
        let mut o = {
            let mut i = self.lock();
            let o = i.offers.iter().find(|o| o.id == id).ok_or_else(gone)?;
            if accept && !o.ready() {
                return Err(AppError::new("The photos are still arriving."));
            }
            Self::end(&mut i, id, if accept { "accepted" } else { "declined" }).ok_or_else(gone)?
        };
        let mut files = vec![];
        let r = if accept {
            (|| {
                std::fs::create_dir_all(&self.folder)?;
                while let Some(x) = o.items.first() {
                    files.push(place(&x.file, &self.folder, &x.name, x.ext)?.to_string_lossy().into_owned());
                    o.items.remove(0);
                }
                Ok(())
            })()
        } else {
            Ok(())
        };
        if let Err(e) = r {
            // Keep what couldn't be saved, so nothing is lost.
            let mut i = self.lock();
            i.ended.retain(|x| x.0 != id);
            (o.expected, o.touched) = (o.items.len(), now());
            i.offers.push(o);
            drop(i);
            self.show(true);
            return Err(e);
        }
        let _ = std::fs::remove_dir_all(self.dir.join(id));
        self.show(true);
        Ok(accept.then(|| Saved { folder: self.folder.to_string_lossy().into(), files }))
    }

    fn accept(self: Arc<Self>, l: TcpListener, stop: Arc<AtomicBool>) {
        for s in l.incoming() {
            if stop.load(Relaxed) {
                return;
            }
            let Ok(s) = s else { continue };
            let Ok(peer) = s.peer_addr() else { continue };
            if !nearby(peer.ip()) || self.connections.load(Relaxed) >= MAX_CONNECTIONS {
                continue;
            }
            self.connections.fetch_add(1, Relaxed);
            let me = self.clone();
            std::thread::spawn(move || {
                // A picture that upsets the decoder must not use up a place.
                let _ = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| me.serve(s, peer.ip())));
                me.connections.fetch_sub(1, Relaxed);
            });
        }
    }
    /// Lets go of what nobody answered or finished sending.
    fn sweep(&self, stop: Arc<AtomicBool>) {
        while !stop.load(Relaxed) {
            std::thread::sleep(Duration::from_secs(1));
            let (t, mut gone, mut changed) = (now(), vec![], false);
            let mut i = self.lock();
            for o in i.offers.iter_mut().filter(|o| o.active == 0) {
                if t - o.touched > KEEP_MS {
                    gone.push(o.id.clone());
                } else if !o.ready() && t - o.touched > QUIET_MS {
                    if o.items.is_empty() { gone.push(o.id.clone()) } else { (o.expected, o.total, changed) = (o.items.len(), o.got, true) }
                }
            }
            for id in &gone {
                Self::end(&mut i, id, "expired");
            }
            drop(i);
            for id in &gone {
                let _ = std::fs::remove_dir_all(self.dir.join(id));
            }
            if changed || !gone.is_empty() {
                self.show(true);
            }
        }
    }
    fn serve(&self, mut s: TcpStream, ip: IpAddr) {
        let _ = s.set_read_timeout(Some(Duration::from_secs(10)));
        let _ = s.set_write_timeout(Some(Duration::from_secs(10)));
        let Some(r) = read_request(&mut s) else { return respond(&mut s, "400 Bad Request", "text/plain", b"") };
        let token = self.lock().token.clone();
        let Some((given, rest)) = r.path.strip_prefix("/s/").map(|p| p.split_once('/').unwrap_or((p, ""))) else { return respond(&mut s, "404 Not Found", "text/plain", b"Not found") };
        if !same_secret(given, &token) {
            // Also what someone sees whose code was replaced.
            return respond(&mut s, "404 Not Found", "text/html; charset=utf-8", b"<meta name=viewport content='width=device-width'><p style='font:18px system-ui;padding:40px'>This code no longer works. Scan the one in Vitrine, under Settings &gt; iPhone.");
        }
        match (r.method.as_str(), rest) {
            ("GET", "") => respond(&mut s, "200 OK", "text/html; charset=utf-8", PAGE.as_bytes()),
            ("GET", "icon.png") => respond(&mut s, "200 OK", "image/png", ICON),
            ("GET", "status") => {
                let id = r.q("batch").unwrap_or("");
                let i = self.lock();
                let state = i.offers.iter().find(|o| o.id == id).map(|o| if o.ready() { "waiting" } else { "receiving" }).or_else(|| i.ended.iter().find(|e| e.0 == id).map(|e| e.1)).unwrap_or("expired");
                drop(i);
                reply(&mut s, "200 OK", json!({ "state": state }))
            }
            ("POST", "batch") => match self.open(&r, ip) {
                Ok(id) => { self.show(true); reply(&mut s, "200 OK", json!({ "batch": id })) }
                Err(e) => reply(&mut s, "409 Conflict", json!({ "error": e.0 })),
            },
            ("POST", "photo") => match self.receive(&mut s, r, ip) {
                Ok(id) => reply(&mut s, "200 OK", json!({ "batch": id })),
                Err(e) => reply(&mut s, "409 Conflict", json!({ "error": e.0 })),
            },
            _ => respond(&mut s, "404 Not Found", "text/plain", b"Not found"),
        }
    }
    fn room(i: &Inner, more: u64) -> Result<()> {
        if i.offers.len() >= 10 || i.offers.iter().map(|o| o.total.max(o.got)).sum::<u64>().saturating_add(more) > MAX_TOTAL {
            return Err(AppError::new("Too many photos are waiting. Answer them on the PC first."));
        }
        Ok(())
    }
    fn blank(ip: IpAddr, r: &Request, loose: bool, expected: usize, total: u64) -> Result<Offer> {
        Ok(Offer { id: secret()?, ip, from: device(&r.agent), loose, expected, total, got: 0, active: 0, next: 0, items: vec![], thumb: None, touched: now() })
    }
    fn open(&self, r: &Request, ip: IpAddr) -> Result<String> {
        let (count, total) = (r.q("count").and_then(|c| c.parse::<usize>().ok()).unwrap_or(0), r.q("total").and_then(|c| c.parse::<u64>().ok()).unwrap_or(0));
        if count == 0 || count > MAX_COUNT {
            return Err(AppError::new(format!("Send up to {MAX_COUNT} photos at a time.")));
        }
        let mut i = self.lock();
        Self::room(&i, total)?;
        let o = Self::blank(ip, r, false, count, total)?;
        let id = o.id.clone();
        i.offers.push(o);
        Ok(id)
    }
    fn receive(&self, s: &mut TcpStream, r: Request, ip: IpAddr) -> Result<String> {
        let len = r.length.filter(|l| *l > 0).ok_or_else(|| AppError::new("No photo arrived."))?;
        if len > MAX_FILE {
            return Err(AppError::new("That photo is too big."));
        }
        let (id, file) = {
            let mut i = self.lock();
            let t = now();
            let at = match r.q("batch") {
                Some(b) => {
                    let at = i.offers.iter().position(|o| o.id == b && !o.loose && o.ip == ip).ok_or_else(|| AppError::new("The PC no longer waits for these photos."))?;
                    let o = &i.offers[at];
                    if o.items.len() + o.active >= o.expected || o.got.saturating_add(len) > o.total.saturating_add(1 << 20) {
                        return Err(AppError::new("More arrived than was announced."));
                    }
                    at
                }
                // The Share button sends one by one; what comes together stays together.
                None => {
                    Self::room(&i, len)?;
                    let at = match i.offers.iter().position(|o| o.loose && o.ip == ip && t - o.touched < 20_000 && o.expected < MAX_COUNT) {
                        Some(at) => at,
                        None => {
                            let o = Self::blank(ip, &r, true, 0, 0)?;
                            i.offers.push(o);
                            i.offers.len() - 1
                        }
                    };
                    i.offers[at].expected += 1;
                    i.offers[at].total += len;
                    at
                }
            };
            let o = &mut i.offers[at];
            (o.active, o.next, o.touched) = (o.active + 1, o.next + 1, t);
            (o.id.clone(), self.dir.join(&o.id).join(format!("{}.part", o.next)))
        };
        self.show(true);
        let mut read = 0;
        let r = self.store(s, &r, &id, &file, len, &mut read);
        let mut i = self.lock();
        let Some(o) = i.offers.iter_mut().find(|o| o.id == id) else {
            drop(i);
            let _ = std::fs::remove_file(&file);
            return Err(AppError::new("The PC declined."));
        };
        (o.active, o.touched) = (o.active - 1, now());
        let r = match r {
            Ok((item, thumb)) => {
                o.items.push(item);
                if o.thumb.is_none() {
                    o.thumb = thumb;
                }
                Ok(id)
            }
            Err(e) => {
                let _ = std::fs::remove_file(&file);
                (o.expected, o.got, o.total) = (o.expected - 1, o.got - read, o.total.saturating_sub(len));
                if o.expected == 0 {
                    Self::end(&mut i, &id, "failed");
                }
                Err(e)
            }
        };
        drop(i);
        self.show(true);
        r
    }
    fn store(&self, s: &mut TcpStream, r: &Request, id: &str, file: &Path, len: u64, read: &mut u64) -> Result<(Item, Option<PathBuf>)> {
        let dir = file.parent().ok_or_else(|| AppError::new("No folder."))?;
        std::fs::create_dir_all(dir)?;
        let mut out = std::fs::File::create(file)?;
        if r.expects {
            s.write_all(b"HTTP/1.1 100 Continue\r\n\r\n")?;
        }
        let (mut part, mut head) = (vec![0u8; 64 << 10], vec![]);
        let mut first = Some(&r.rest[..r.rest.len().min(len as usize)]).filter(|b| !b.is_empty());
        while *read < len {
            let chunk = match first.take() {
                Some(b) => b,
                None => {
                    let want = part.len().min((len - *read) as usize);
                    match s.read(&mut part[..want]) {
                        Ok(n) if n > 0 => &part[..n],
                        _ => return Err(AppError::new("The connection was lost.")),
                    }
                }
            };
            if head.len() < 16 {
                head.extend_from_slice(&chunk[..chunk.len().min(16)]);
                if head.len() >= 12 && image_kind(&head).is_none() {
                    return Err(AppError::new("Vitrine only takes photos."));
                }
            }
            out.write_all(chunk)?;
            {
                let mut i = self.lock();
                let o = i.offers.iter_mut().find(|o| o.id == id).ok_or_else(|| AppError::new("The PC declined."))?;
                (o.got, o.touched) = (o.got + chunk.len() as u64, now());
            }
            *read += chunk.len() as u64;
            self.show(false);
        }
        drop(out);
        let ext = image_kind(&head).ok_or_else(|| AppError::new("Vitrine only takes photos."))?;
        let mut thumb = None;
        // Windows needs an extra for HEIC, so those come without a preview.
        if ext != "heic" {
            image::ImageReader::open(file)?.with_guessed_format()?.into_dimensions().map_err(|_| AppError::new("That photo is damaged."))?;
            let to = dir.join("thumb.jpg");
            if self.lock().offers.iter().any(|o| o.id == id && o.thumb.is_none()) && !to.exists() && thumbnail(file, &to).is_ok() {
                thumb = Some(to);
            }
        }
        Ok((Item { name: clean_name(r.q("name").unwrap_or("")), ext, file: file.into() }, thumb))
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn names_are_harmless() {
        assert_eq!(clean_name("IMG_0042.HEIC"), "IMG_0042");
        assert_eq!(clean_name("..\\..\\Startup\\evil.bat"), "evil");
        assert_eq!(clean_name("../../a:b|c?.png"), "abc");
        assert_eq!(clean_name("con.jpg"), "Photo");
        assert_eq!(clean_name("LPT1.jpg"), "Photo");
        assert_eq!(clean_name(""), "Photo");
        assert_eq!(clean_name("Zdjęcie z wakacji (1).jpg"), "Zdjęcie z wakacji (1)");
        assert!(clean_name(&"a".repeat(500)).len() <= 60);
    }
    #[test]
    fn only_images_pass() {
        assert_eq!(image_kind(&[0xFF, 0xD8, 0xFF, 0xE0]), Some("jpg"));
        assert_eq!(image_kind(b"\0\0\0\x18ftypheic\0\0"), Some("heic"));
        assert_eq!(image_kind(b"\0\0\0\x18ftypmp42\0\0"), None);
        assert_eq!(image_kind(b"MZ\x90\0\x03\0\0\0"), None);
        assert_eq!(image_kind(b"<svg onload=x>"), None);
    }
    #[test]
    fn requests_are_read_strictly() {
        let r = parse("POST /s/x/photo?name=a%20b%2Ejpg&batch=1 HTTP/1.1\r\nContent-Length: 5\r\nUser-Agent: iPhone", b"hel".to_vec()).unwrap();
        assert_eq!((r.q("name"), r.q("batch"), r.length, r.rest.len()), (Some("a b.jpg"), Some("1"), Some(5), 3));
        assert!(parse("POST / HTTP/1.1\r\nContent-Length: 5\r\nContent-Length: 6", vec![]).is_none());
        assert!(parse("POST / HTTP/1.1\r\nTransfer-Encoding: chunked", vec![]).is_none());
        assert!(parse("GET http://x/ HTTP/1.1", vec![]).is_none());
        assert_eq!(decode("%zz%4"), "%zz%4");
        assert_eq!(decode("%é"), "%é");
    }
    #[test]
    fn only_neighbours_and_the_right_secret() {
        assert!(nearby("192.168.1.20".parse().unwrap()) && nearby("10.0.0.3".parse().unwrap()));
        assert!(!nearby("8.8.8.8".parse().unwrap()) && !nearby("2001:db8::1".parse().unwrap()));
        assert!(same_secret("abc", "abc") && !same_secret("abc", "abd") && !same_secret("", "") && !same_secret("ab", "abc"));
        assert_ne!(secret().unwrap(), secret().unwrap());
    }
    #[test]
    fn saving_never_replaces_a_file() {
        let d = std::env::temp_dir().join(format!("vitrine-place-{}", secret().unwrap()));
        std::fs::create_dir_all(&d).unwrap();
        std::fs::write(d.join("a.jpg"), "mine").unwrap();
        std::fs::write(d.join("1.part"), "new").unwrap();
        let to = place(&d.join("1.part"), &d, "a", "jpg").unwrap();
        assert_eq!(to, d.join("a (2).jpg"));
        assert_eq!(std::fs::read_to_string(d.join("a.jpg")).unwrap(), "mine");
        assert_eq!(std::fs::read_to_string(to).unwrap(), "new");
        assert!(!d.join("1.part").exists());
        std::fs::remove_dir_all(d).unwrap();
    }
}
