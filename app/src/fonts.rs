//! Шрифты для чтения: набор InkMaiden (встроен в программу), свои шрифты пользователя и шрифты на читалке.
//! <папка шрифтов> - «Шрифты» рядом с программой или своя из «Настройки» → «Папки»:
//!   <данные>\Шрифты\Набор\<Семейство>\...   - набор, распаковывается из программы при первом обращении
//!   <данные>\Шрифты\Мои\<Семейство>\...     - свои: копии добавленных файлов под единым именем «Семейство-Начертание.ttf»
//!   <читалка>\system\fonts\                  - сюда шрифты кладёт очередь «На читалку»; PocketBook берёт их отсюда в меню шрифтов
//! Перед добавлением каждый файл проверяется: формат (TTF/OTF - да; WOFF, WOFF2, TTC - читалка не покажет), русские
//! буквы, начертание, переменный ли шрифт, толщина. Удаление с читалки - через очередь «На читалку», с копией на компьютер.
use crate::App;
use pb_core::fonts::{analyze, checks, target, worst, Info, STYLES};
use serde_json::{json, Value};
use std::collections::BTreeMap;
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

static SET_ZIP: &[u8] = include_bytes!("../fonts-set.zip");

/// Папка шрифтов на компьютере: «Настройки» → «Папки» → «Шрифты» (paths.out.fonts, общая для всех читалок),
/// по умолчанию - «Шрифты» рядом с программой
fn base(app: &App) -> PathBuf {
    app.config.get("paths").get("out").and_then(|o| o.get("fonts")).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty())
        .map(PathBuf::from).unwrap_or_else(|| app.root.join(crate::layout::LIBRARY).join("Шрифты"))
}
fn is_font(p: &Path) -> bool { matches!(ext(p).as_str(), "ttf" | "otf") }
fn ext(p: &Path) -> String { p.extension().map(|e| e.to_string_lossy().to_lowercase()).unwrap_or_default() }

/// Набор InkMaiden: распаковать рядом с программой, если ещё нет или он от другой версии
fn ensure_set(app: &App) -> Result<PathBuf, String> {
    let dir = base(app).join("Набор");
    let stamp = dir.join(".набор");
    let want = format!("{}", SET_ZIP.len());
    // распаковано этой версией и ничего не удалено руками - готово
    let whole = || set_manifest().iter().all(|(fam, _)| dir.join(fam).join(target(fam, "Regular", "ttf")).is_file());
    if std::fs::read_to_string(&stamp).ok().as_deref() == Some(want.as_str()) && whole() { return Ok(dir) }
    let mut z = zip::ZipArchive::new(std::io::Cursor::new(SET_ZIP)).map_err(|e| e.to_string())?;
    for k in 0..z.len() {
        let mut f = z.by_index(k).map_err(|e| e.to_string())?;
        let Some(rel) = f.enclosed_name() else { continue };
        let to = dir.join(rel);
        if f.is_dir() { continue }
        if let Some(p) = to.parent() { std::fs::create_dir_all(p).map_err(|e| e.to_string())?; }
        let mut buf = Vec::with_capacity(f.size() as usize);
        std::io::copy(&mut f, &mut buf).map_err(|e| e.to_string())?;
        pb_core::files::write_checked(&to, &buf).map_err(|e| e.to_string())?;
    }
    let _ = std::fs::write(&stamp, want);
    Ok(dir)
}
fn set_manifest() -> Vec<(String, String)> {
    let Ok(mut z) = zip::ZipArchive::new(std::io::Cursor::new(SET_ZIP)) else { return vec![] };
    let Ok(mut f) = z.by_name("set.json") else { return vec![] };
    let mut s = String::new(); let _ = std::io::Read::read_to_string(&mut f, &mut s);
    serde_json::from_str::<Vec<Value>>(&s).unwrap_or_default().iter()
        .map(|v| (v["fam"].as_str().unwrap_or("").to_string(), v["note"].as_str().unwrap_or("").to_string())).collect()
}

fn read_info(p: &Path) -> Info {
    match std::fs::read(p) { Ok(d) => analyze(&d), Err(e) => Info { kind: "bad".into(), error: Some(e.to_string()), ..Default::default() } }
}
/// семейство из папки: файлы, проверки, как файлы будут называться на читалке
fn family_json(id: String, group: &str, fam: &str, note: &str, files: Vec<(PathBuf, Info)>, on_reader: &std::collections::HashSet<String>) -> Value {
    let named: Vec<(String, Info)> = files.iter().map(|(p, i)| (p.file_name().unwrap_or_default().to_string_lossy().to_string(), i.clone())).collect();
    let c = checks(&named);
    let list: Vec<Value> = files.iter().map(|(p, i)| {
        let name = p.file_name().unwrap_or_default().to_string_lossy().to_string();
        let to = if i.kind == "ttf" || i.kind == "otf" { Some(if group == "reader" { name.clone() } else { target(fam, &i.style, &i.kind) }) } else { None };
        let on = to.as_ref().map(|t| on_reader.contains(&t.to_lowercase())).unwrap_or(false);
        json!({ "path": p, "name": name, "to": to, "style": i.style, "size": std::fs::metadata(p).map(|m| m.len()).unwrap_or(0), "on": on })
    }).collect();
    let sendable: Vec<&Value> = list.iter().filter(|f| f["to"].is_string()).collect();
    let on_all = !sendable.is_empty() && sendable.iter().all(|f| f["on"] == true);
    let on_some = sendable.iter().any(|f| f["on"] == true);
    let regular = files.iter().find(|(_, i)| i.style == "Regular" && (i.kind == "ttf" || i.kind == "otf")).or_else(|| files.iter().find(|(_, i)| i.kind == "ttf" || i.kind == "otf")).map(|(p, _)| p.clone());
    json!({ "id": id, "fam": fam, "group": group, "note": note, "checks": c, "worst": worst(&c), "files": list,
        "onReader": if group == "reader" || on_all { "all" } else if on_some { "some" } else { "none" }, "preview": regular })
}
fn scan_dir(dir: &Path) -> Vec<(PathBuf, Info)> {
    let mut v: Vec<(PathBuf, Info)> = std::fs::read_dir(dir).map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_file() && (is_font(p) || matches!(ext(p).as_str(), "woff" | "woff2" | "ttc"))).collect::<Vec<PathBuf>>()).unwrap_or_default()
        .into_iter().map(|p| { let i = read_info(&p); (p, i) }).collect();
    v.sort_by_key(|(_, i)| STYLES.iter().position(|s| *s == i.style).unwrap_or(9));
    v
}

/// Все шрифты: набор, свои и те, что лежат на читалке (если она подключена). Шрифты с читалки, которые совпадают
/// с набором или своими по имени файла, отдельно не показываются - у тех отмечено «на читалке».
#[tauri::command]
pub async fn fonts_list(h: AppHandle, device: Option<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = h.state::<App>();
        let set_dir = ensure_set(&app)?;
        let my_dir = base(&app).join("Мои");
        let root = device.as_deref().and_then(|d| app.connected_root(d));
        let rdir = root.as_ref().map(|r| r.join("system").join("fonts"));
        let reader_files: Vec<PathBuf> = rdir.as_ref().and_then(|d| std::fs::read_dir(d).ok())
            .map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_file() && is_font(p)).collect()).unwrap_or_default();
        let on: std::collections::HashSet<String> = reader_files.iter().filter_map(|p| p.file_name()).map(|n| n.to_string_lossy().to_lowercase()).collect();
        let mut out = vec![]; let mut known: std::collections::HashSet<String> = Default::default();
        for (fam, note) in set_manifest() {
            let files = scan_dir(&set_dir.join(&fam));
            for (_, i) in &files { known.insert(target(&fam, &i.style, &i.kind).to_lowercase()); }
            out.push(family_json(format!("set:{fam}"), "set", &fam, &note, files, &on));
        }
        let mut mine: Vec<PathBuf> = std::fs::read_dir(&my_dir).map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect()).unwrap_or_default();
        mine.sort();
        for d in mine {
            let fam = d.file_name().unwrap_or_default().to_string_lossy().to_string();
            let files = scan_dir(&d); if files.is_empty() { continue }
            for (_, i) in &files { known.insert(target(&fam, &i.style, &i.kind).to_lowercase()); }
            out.push(family_json(format!("my:{fam}"), "my", &fam, "Ваш шрифт", files, &on));
        }
        // шрифты на читалке, положенные не через программу: по семействам из самих файлов
        let mut other: BTreeMap<String, Vec<(PathBuf, Info)>> = BTreeMap::new();
        for p in reader_files.iter().filter(|p| !known.contains(&p.file_name().unwrap_or_default().to_string_lossy().to_lowercase())) {
            let i = read_info(p);
            let fam = if i.family.is_empty() { p.file_stem().unwrap_or_default().to_string_lossy().to_string() } else { i.family.clone() };
            other.entry(fam).or_default().push((p.clone(), i));
        }
        for (fam, mut files) in other {
            files.sort_by_key(|(_, i)| STYLES.iter().position(|s| *s == i.style).unwrap_or(9));
            out.push(family_json(format!("reader:{fam}"), "reader", &fam, "Уже лежит на читалке, добавлен не через программу", files, &on));
        }
        Ok(json!({ "families": out, "connected": root.is_some(), "readerDir": rdir, "dir": base(&app) }))
    }).await.map_err(|e| e.to_string())?
}

/// Добавить свои шрифты: проверить каждый файл, разложить по семействам и скопировать подходящие под единым именем.
/// Не берутся: WOFF/WOFF2/TTC, повреждённые файлы и шрифты без русских букв (в книгах были бы квадратики),
/// и семейства, которые уже есть в наборе. Начертание к своему семейству дописывается (замена того же начертания).
#[tauri::command]
pub async fn fonts_add(h: AppHandle, paths: Vec<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let app = h.state::<App>();
        let my_dir = base(&app).join("Мои");
        let set: Vec<String> = set_manifest().into_iter().map(|(f, _)| f.to_lowercase()).collect();
        let mut fams: BTreeMap<String, Vec<(PathBuf, Info)>> = BTreeMap::new();
        let mut rejected = vec![];
        for p in paths.iter().map(PathBuf::from) {
            let name = p.file_name().unwrap_or_default().to_string_lossy().to_string();
            if std::fs::metadata(&p).map(|m| m.len() > 50 << 20).unwrap_or(true) { rejected.push(json!({ "file": name, "why": "файл не открывается или больше 50 МБ" })); continue }
            let i = read_info(&p);
            match i.kind.as_str() {
                "woff" | "woff2" => { rejected.push(json!({ "file": name, "why": format!("{} - шрифт для сайтов, читалка его не покажет. Нужен тот же шрифт в TTF или OTF", i.kind.to_uppercase()) })); continue }
                "ttc" => { rejected.push(json!({ "file": name, "why": "TTC - сборник шрифтов, читалка такие не берёт" })); continue }
                "bad" => { rejected.push(json!({ "file": name, "why": "это не шрифт или файл повреждён" })); continue }
                _ => {}
            }
            if i.cyr_missing >= 60 { rejected.push(json!({ "file": name, "why": "в шрифте нет русских букв - в книгах были бы квадратики" })); continue }
            let fam = if i.family.is_empty() { p.file_stem().unwrap_or_default().to_string_lossy().to_string() } else { i.family.clone() };
            let fam: String = fam.chars().filter(|c| !matches!(c, '\\' | '/' | ':' | '*' | '?' | '"' | '<' | '>' | '|')).collect::<String>().trim().trim_end_matches('.').to_string();
            if fam.is_empty() { rejected.push(json!({ "file": name, "why": "у шрифта нет названия" })); continue }
            if set.contains(&fam.to_lowercase()) { rejected.push(json!({ "file": name, "why": format!("«{fam}» уже есть в наборе InkMaiden") })); continue }
            fams.entry(fam).or_default().push((p, i));
        }
        let mut added = vec![];
        for (fam, files) in fams {
            // папка семейства без учёта регистра: «Lobster» и «lobster» - одно семейство
            let existing = std::fs::read_dir(&my_dir).ok().and_then(|rd| rd.flatten().map(|e| e.path()).find(|p| p.is_dir() && p.file_name().map(|n| n.to_string_lossy().to_lowercase() == fam.to_lowercase()).unwrap_or(false)));
            let merged = existing.is_some();
            let dir = existing.unwrap_or_else(|| my_dir.join(&fam));
            let fam_name = dir.file_name().unwrap_or_default().to_string_lossy().to_string();
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let mut n = 0;
            for (p, i) in &files {
                // то же начертание в другом расширении - убрать, чтобы на читалку не ушли два
                for e in ["ttf", "otf"] { let o = dir.join(target(&fam_name, &i.style, e)); if e != i.kind && o.exists() { let _ = std::fs::remove_file(o); } }
                let to = dir.join(target(&fam_name, &i.style, &i.kind));
                pb_core::files::copy_checked(p, &to).map_err(|e| format!("{}: {e}", p.display()))?;
                n += 1;
            }
            added.push(json!({ "fam": fam_name, "files": n, "merged": merged, "id": format!("my:{fam_name}") }));
        }
        Ok(json!({ "added": added, "rejected": rejected }))
    }).await.map_err(|e| e.to_string())?
}

/// Убрать свой шрифт из программы (на читалке он остаётся, пока его не уберут оттуда)
#[tauri::command(async)]
pub fn fonts_delete(app: tauri::State<App>, family: String) -> Result<(), String> {
    if family.is_empty() || family.contains(['\\', '/', ':']) || family == "." || family == ".." { return Err("Недопустимое имя.".into()) }
    let dir = base(&app).join("Мои").join(&family);
    if !dir.is_dir() { return Err("Такого шрифта нет.".into()) }
    std::fs::remove_dir_all(&dir).map_err(|e| e.to_string())
}

/// Файл шрифта для образца на экране (только из папок шрифтов программы и system/fonts читалки)
#[tauri::command(async)]
pub fn fonts_bytes(app: tauri::State<App>, path: String) -> Result<tauri::ipc::Response, String> {
    let p = PathBuf::from(&path);
    if !is_font(&p) { return Err("Это не файл шрифта.".into()) }
    // «..» в пути вывел бы за пределы папок шрифтов
    if p.components().any(|c| matches!(c, std::path::Component::ParentDir)) { return Err("Недопустимый путь.".into()) }
    let mine = p.starts_with(base(&app));
    let reader = p.parent().map(|d| d.ends_with(Path::new("system").join("fonts"))).unwrap_or(false);
    if !mine && !reader { return Err("Файл вне папок шрифтов.".into()) }
    std::fs::read(&p).map(tauri::ipc::Response::new).map_err(|e| e.to_string())
}

/// 1.20: что есть в файле шрифта: наборы знаков, имена, число знаков (для окна шрифта по двойному щелчку)
#[tauri::command(async)]
pub fn fonts_coverage(app: tauri::State<App>, path: String) -> Result<pb_core::fonts::Coverage, String> {
    let p = PathBuf::from(&path);
    if !is_font(&p) || p.components().any(|c| matches!(c, std::path::Component::ParentDir)) { return Err("Это не файл шрифта.".into()) }
    let mine = p.starts_with(base(&app));
    let reader = p.parent().map(|d| d.ends_with(Path::new("system").join("fonts"))).unwrap_or(false);
    if !mine && !reader { return Err("Файл вне папок шрифтов.".into()) }
    pb_core::fonts::coverage(&std::fs::read(&p).map_err(|e| e.to_string())?)
}

/// Убрать шрифты с читалки (из очереди «На читалку»): каждый файл сначала копируется в «Бэкапы\Шрифты» на компьютере
#[tauri::command(async)]
pub fn fonts_reader_remove(app: tauri::State<App>, device: String, files: Vec<String>) -> Result<Vec<String>, String> {
    let root = app.connected_root(&device).ok_or("Читалка не подключена.")?;
    let dir = root.join("system").join("fonts");
    let bk = crate::backups::dir(&app, &device).join("Шрифты");
    let mut log = vec![];
    for f in files {
        if f.is_empty() || f.contains(['\\', '/', ':']) || !is_font(Path::new(&f)) { return Err(format!("Недопустимое имя файла: {f}")) }
        let p = dir.join(&f);
        if !p.is_file() { log.push(format!("{f}: уже нет на читалке")); continue }
        std::fs::create_dir_all(&bk).map_err(|e| e.to_string())?;
        pb_core::files::copy_checked(&p, &bk.join(&f)).map_err(|e| format!("копия {f}: {e}"))?;
        std::fs::remove_file(&p).map_err(|e| format!("{f}: {e}"))?;
        log.push(format!("убран system/fonts/{f} (копия - в «Бэкапы\\Шрифты»)"));
    }
    Ok(log)
}

