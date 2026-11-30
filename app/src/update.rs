//! Обновление программы из релизов GitHub (CYANID3/InkMaiden).
//! Проверка: последний релиз → его тег сравнивается с версией программы. Обновление: скачать InkMaiden.exe
//! (или zip, где он лежит) рядом с программой, сверить размер и контрольную сумму, затем подменить файл:
//! работающий exe в Windows нельзя перезаписать, но можно переименовать - он становится InkMaiden.exe.old,
//! новый встаёт на его место, программа запускает новую копию и закрывается. Старый файл удаляется при
//! следующем запуске. Если что-то пошло не так на подмене - прежний файл возвращается на место.
use serde_json::{json, Value};
use std::io::Read;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Emitter};

const API: &str = "https://api.github.com/repos/CYANID3/InkMaiden/releases/latest";
pub const PAGE: &str = "https://github.com/CYANID3/InkMaiden/releases";

/// «1.19.21», «v1.19.21», «InkMaiden 1.19.21» → [1, 19, 21]
pub fn parse_ver(s: &str) -> Vec<u64> {
    let start = s.find(|c: char| c.is_ascii_digit()).unwrap_or(s.len());
    s[start..].split(|c: char| !c.is_ascii_digit() && c != '.').next().unwrap_or("")
        .split('.').filter_map(|p| p.parse().ok()).collect()
}
/// новее ли `a`, чем `b` (недостающие части - нули)
pub fn newer(a: &str, b: &str) -> bool {
    let (x, y) = (parse_ver(a), parse_ver(b));
    if x.is_empty() { return false }
    for i in 0..x.len().max(y.len()) {
        let (p, q) = (x.get(i).copied().unwrap_or(0), y.get(i).copied().unwrap_or(0));
        if p != q { return p > q }
    }
    false
}

/// файл для Windows среди файлов релиза: InkMaiden.exe, иначе любой .exe, иначе zip с программой
pub fn pick_asset(assets: &[Value]) -> Option<&Value> {
    let name = |a: &Value| a["name"].as_str().unwrap_or("").to_ascii_lowercase();
    assets.iter().find(|a| name(a) == "inkmaiden.exe")
        .or_else(|| assets.iter().find(|a| name(a).ends_with(".exe")))
        .or_else(|| assets.iter().find(|a| { let n = name(a); n.ends_with(".zip") && n.contains("win") }))
        .or_else(|| assets.iter().find(|a| name(a).ends_with(".zip") && !name(a).contains("src")))
}

fn agent() -> ureq::Agent {
    ureq::AgentBuilder::new().timeout_connect(std::time::Duration::from_secs(15)).timeout_read(std::time::Duration::from_secs(60))
        .user_agent(concat!("InkMaiden/", env!("CARGO_PKG_VERSION"))).build()
}
fn net_err(e: ureq::Error) -> String {
    match e {
        ureq::Error::Status(403, _) | ureq::Error::Status(429, _) => "GitHub временно ограничил проверки. Попробуйте через час.".into(),
        ureq::Error::Status(404, _) => "На GitHub пока нет ни одного выпуска программы.".into(),
        ureq::Error::Status(c, _) => format!("GitHub ответил ошибкой {c}. Попробуйте позже."),
        ureq::Error::Transport(_) => "Нет связи с GitHub. Проверьте интернет и попробуйте ещё раз.".into(),
    }
}

/// Последний выпуск: есть ли новее, что в нём нового и какой файл скачивать
#[tauri::command]
pub async fn update_check() -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(|| {
        let r: Value = agent().get(API).set("Accept", "application/vnd.github+json").call().map_err(net_err)?
            .into_json().map_err(|_| "GitHub прислал непонятный ответ. Попробуйте позже.".to_string())?;
        let tag = r["tag_name"].as_str().unwrap_or("").to_string();
        let cur = env!("CARGO_PKG_VERSION");
        let assets = r["assets"].as_array().cloned().unwrap_or_default();
        let a = pick_asset(&assets).cloned();
        Ok(json!({
            "current": cur, "latest": tag, "newer": newer(&tag, cur),
            "title": r["name"].as_str().filter(|s| !s.trim().is_empty()).unwrap_or(&tag),
            "notes": r["body"].as_str().unwrap_or(""), "page": r["html_url"].as_str().unwrap_or(PAGE), "date": r["published_at"],
            "asset": a.map(|a| json!({ "name": a["name"], "size": a["size"], "url": a["browser_download_url"], "digest": a["digest"] })),
        }))
    }).await.map_err(|e| e.to_string())?
}

#[derive(serde::Deserialize)]
pub struct Asset { name: String, size: u64, url: String, digest: Option<String> }

/// Скачать и поставить новую версию, затем перезапустить программу
#[tauri::command]
pub async fn update_install(h: AppHandle, asset: Asset) -> Result<(), String> {
    let exe = std::env::current_exe().map_err(|_| "Не нашёл файл программы.".to_string())?;
    let h2 = h.clone();
    let new_exe = tauri::async_runtime::spawn_blocking(move || download(&h2, &asset, &exe).map(|p| (p, exe)))
        .await.map_err(|e| e.to_string())??;
    let (fresh, exe) = new_exe;
    swap(&fresh, &exe)?;
    // новая копия запускается сама; эта закрывается
    std::process::Command::new(&exe).spawn().map_err(|_| "Новая версия установлена, но не запустилась. Запустите InkMaiden ещё раз.".to_string())?;
    h.exit(0);
    Ok(())
}

fn download(h: &AppHandle, a: &Asset, exe: &Path) -> Result<PathBuf, String> {
    let dir = exe.parent().ok_or("Не нашёл папку программы.")?;
    let part = dir.join("InkMaiden.update.part");
    let resp = agent().get(&a.url).call().map_err(net_err)?;
    let total = resp.header("Content-Length").and_then(|v| v.parse::<u64>().ok()).unwrap_or(a.size);
    let mut rd = resp.into_reader();
    let mut out = std::fs::File::create(&part).map_err(|e| if e.kind() == std::io::ErrorKind::PermissionDenied {
        "Нет доступа к папке программы, поэтому обновить её здесь нельзя. Скачайте новую версию со страницы выпусков и замените файл вручную.".to_string()
    } else { format!("Не удалось сохранить обновление: {e}") })?;
    let mut buf = vec![0u8; 256 * 1024];
    let (mut done, mut last) = (0u64, std::time::Instant::now());
    let mut hash = <sha2::Sha256 as sha2::Digest>::new();
    loop {
        let n = rd.read(&mut buf).map_err(|_| { let _ = std::fs::remove_file(&part); "Связь прервалась во время скачивания. Попробуйте ещё раз.".to_string() })?;
        if n == 0 { break }
        std::io::Write::write_all(&mut out, &buf[..n]).map_err(|e| { let _ = std::fs::remove_file(&part); format!("Не удалось сохранить обновление: {e}") })?;
        sha2::Digest::update(&mut hash, &buf[..n]);
        done += n as u64;
        if last.elapsed().as_millis() > 150 { last = std::time::Instant::now(); let _ = h.emit("update://progress", json!({ "done": done, "total": total })); }
    }
    drop(out);
    let _ = h.emit("update://progress", json!({ "done": done, "total": total }));
    let bad = |m: &str| { let _ = std::fs::remove_file(&part); m.to_string() };
    if a.size > 0 && done != a.size { return Err(bad("Файл скачался не целиком. Попробуйте ещё раз.")) }
    // контрольная сумма, если GitHub её дал («sha256:…»)
    if let Some(d) = a.digest.as_deref().and_then(|d| d.strip_prefix("sha256:")) {
        let got: String = sha2::Digest::finalize(hash).iter().map(|b| format!("{b:02x}")).collect();
        if !got.eq_ignore_ascii_case(d) { return Err(bad("Скачанный файл не совпал с выпуском на GitHub. Попробуйте ещё раз.")) }
    }
    let fresh = dir.join("InkMaiden.update.exe");
    if a.name.to_ascii_lowercase().ends_with(".zip") {
        // из архива - программа (InkMaiden.exe в любой папке архива)
        let f = std::fs::File::open(&part).map_err(|e| e.to_string())?;
        let mut z = zip::ZipArchive::new(f).map_err(|_| bad("Архив обновления повреждён."))?;
        let idx = (0..z.len()).find(|&i| z.by_index(i).map(|e| e.name().to_ascii_lowercase().ends_with("inkmaiden.exe")).unwrap_or(false))
            .ok_or_else(|| bad("В архиве обновления нет InkMaiden.exe."))?;
        {
            let mut e = z.by_index(idx).map_err(|_| bad("Архив обновления повреждён."))?;
            let mut o = std::fs::File::create(&fresh).map_err(|e| format!("Не удалось сохранить обновление: {e}"))?;
            std::io::copy(&mut e, &mut o).map_err(|_| bad("Архив обновления повреждён."))?;
        }
        drop(z); let _ = std::fs::remove_file(&part);
    } else {
        let _ = std::fs::remove_file(&fresh);
        std::fs::rename(&part, &fresh).map_err(|e| format!("Не удалось сохранить обновление: {e}"))?;
    }
    // это программа для Windows (начинается с «MZ»), а не страница с ошибкой
    let mut head = [0u8; 2];
    let ok = std::fs::File::open(&fresh).and_then(|mut f| f.read_exact(&mut head)).is_ok() && &head == b"MZ";
    if !ok { let _ = std::fs::remove_file(&fresh); return Err("Скачался не тот файл. Обновите программу вручную со страницы выпусков.".into()) }
    Ok(fresh)
}

/// подмена: работающий exe → .old, новый → на его место; при ошибке всё возвращается как было
pub fn swap(fresh: &Path, exe: &Path) -> Result<(), String> {
    let old = exe.with_extension("exe.old");
    let _ = std::fs::remove_file(&old);
    std::fs::rename(exe, &old).map_err(|_| "Не удалось заменить файл программы. Закройте другие копии InkMaiden и попробуйте ещё раз.".to_string())?;
    if std::fs::rename(fresh, exe).is_err() {
        let _ = std::fs::rename(&old, exe);
        return Err("Не удалось поставить новую версию - прежняя осталась на месте. Попробуйте ещё раз.".into());
    }
    Ok(())
}

/// при запуске: убрать файл прежней версии, оставшийся после обновления (он мог быть ещё занят - несколько попыток)
/// Программу только что обновили (рядом лежал файл прежней версии) - один раз сказать об этом
static JUST_UPDATED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

#[tauri::command]
pub fn update_done() -> bool { JUST_UPDATED.swap(false, std::sync::atomic::Ordering::SeqCst) }

pub fn cleanup() {
    if let Ok(exe) = std::env::current_exe() {
        if exe.with_extension("exe.old").exists() { JUST_UPDATED.store(true, std::sync::atomic::Ordering::SeqCst); }
    }
    std::thread::spawn(|| {
        let Ok(exe) = std::env::current_exe() else { return };
        let old = exe.with_extension("exe.old");
        let dir = exe.parent().map(Path::to_path_buf);
        for _ in 0..10 {
            if !old.exists() || std::fs::remove_file(&old).is_ok() { break }
            std::thread::sleep(std::time::Duration::from_secs(1));
        }
        if let Some(d) = dir { for n in ["InkMaiden.update.part", "InkMaiden.update.exe"] { let _ = std::fs::remove_file(d.join(n)); } }
    });
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn versions() {
        assert_eq!(parse_ver("v1.19.21"), vec![1, 19, 21]);
        assert_eq!(parse_ver("InkMaiden 1.20"), vec![1, 20]);
        assert!(newer("1.19.22", "1.19.21"));
        assert!(newer("1.20", "1.19.99"));
        assert!(!newer("1.19.17", "1.19.21"));
        assert!(!newer("1.19.21", "1.19.21"));
        assert!(!newer("", "1.0.0"));
    }
    #[test]
    fn picks_exe() {
        let a = vec![json!({"name": "InkMaiden-1.19.21-src.zip"}), json!({"name": "InkMaiden.exe"})];
        assert_eq!(pick_asset(&a).unwrap()["name"], "InkMaiden.exe");
        let b = vec![json!({"name": "InkMaiden-1.19.21-src.zip"}), json!({"name": "InkMaiden-1.19.21-win64.zip"})];
        assert_eq!(pick_asset(&b).unwrap()["name"], "InkMaiden-1.19.21-win64.zip");
    }
    #[test]
    fn swap_and_back() {
        let d = std::env::temp_dir().join(format!("imupd{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let (exe, fresh) = (d.join("InkMaiden.exe"), d.join("InkMaiden.update.exe"));
        std::fs::write(&exe, b"old").unwrap(); std::fs::write(&fresh, b"new").unwrap();
        swap(&fresh, &exe).unwrap();
        assert_eq!(std::fs::read(&exe).unwrap(), b"new");
        assert_eq!(std::fs::read(d.join("InkMaiden.exe.old")).unwrap(), b"old");
        // нового файла нет - прежний остаётся на месте
        assert!(swap(&d.join("nope.exe"), &exe).is_err());
        assert_eq!(std::fs::read(&exe).unwrap(), b"new");
        let _ = std::fs::remove_dir_all(d);
    }
}
