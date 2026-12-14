//! 1.21: структура папки программы - понятная и по-русски.
//!
//! InkMaiden\
//!   InkMaiden.exe
//!   Библиотека\  Книги, Манга, Комиксы, Шрифты - ваши файлы; программа правит их здесь
//!   Читалки\     <имя читалки>\ Заставки, Иконки сна, Рабочий стол, Обложки, Проверка читалки, Прочее
//!   Бэкапы\      Библиотека\ (первые оригиналы), <имя читалки>\, Старое готовое\
//!   Служебное\   Config.json, Читалки (записи читалок), Кэш, Приложения
//!
//! migrate() один раз переносит всё из прежней структуры (Config.json, Readers, Cache, Apps, Books/Manga/Comics,
//! Шрифты, PB743K3\…) и пишет Служебное\структура.json. Ничего не удаляется: одноимённые файлы остаются на старом месте.
use crate::settings::Settings;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

pub const LIBRARY: &str = "Библиотека";
/// 1.23: EPUB-копии книг для другой читалки (в библиотеке, рядом с «Книгами»)
pub const EPUB: &str = "Для другой читалки";
pub const READERS: &str = "Читалки";
pub const BACKUPS: &str = "Бэкапы";
pub const SERVICE: &str = "Служебное";
pub const STORE: &str = "Читалки";
/// файл-метка в папке читалки: по нему папка находится, даже если читалку переименовали
pub const MARK: &str = ".inkmaiden-id";
const VERSION: u32 = 2;

/// имя папки из имени читалки: без знаков, запрещённых в Windows
pub fn safe(name: &str) -> String {
    let s: String = name.chars().map(|c| if "\\/:*?\"<>|".contains(c) || c.is_control() { '_' } else { c }).collect();
    let s = s.trim().trim_end_matches('.').trim().to_string();
    if s.is_empty() { "Читалка".into() } else { s }
}

/// «Читалки\<имя>» для читалки id: сначала ищется папка с её меткой, иначе создаётся новая
pub fn dev_dir(root: &Path, id: &str, name: &str) -> PathBuf {
    let base = root.join(READERS);
    if let Ok(rd) = std::fs::read_dir(&base) {
        for e in rd.flatten() {
            if std::fs::read_to_string(e.path().join(MARK)).map(|s| s.trim() == id).unwrap_or(false) { return e.path() }
        }
    }
    let mut p = base.join(safe(name));
    if p.exists() { p = base.join(format!("{} ({id})", safe(name))) }
    let _ = std::fs::create_dir_all(&p);
    let _ = std::fs::write(p.join(MARK), id);
    p
}

fn mv(from: &Path, to: &Path, log: &mut Vec<String>) {
    if !from.exists() || from == to { return }
    if from.is_file() {
        if to.exists() { log.push(format!("оставлен (уже есть): {}", from.display())); return }
        if let Some(d) = to.parent() { let _ = std::fs::create_dir_all(d); }
        if std::fs::rename(from, to).is_err() && std::fs::copy(from, to).is_ok() { let _ = std::fs::remove_file(from); }
        log.push(format!("{} → {}", from.display(), to.display()));
        return
    }
    match crate::files::merge_dirs(from, to) {
        Ok((m, k)) => log.push(format!("{} → {}: {m} файлов{}", from.display(), to.display(), if k > 0 { format!(", {k} оставлено (одноимённые)") } else { String::new() })),
        Err(e) => log.push(format!("{}: {e}", from.display())),
    }
}

/// Что перенесено: старый путь → новый (чтобы поправить настройки)
pub struct Moved { pub pairs: Vec<(PathBuf, PathBuf)> }

/// Перенести прежнюю структуру в новую (один раз)
pub fn migrate(root: &Path) -> Moved {
    let mut pairs = vec![];
    let svc = root.join(SERVICE);
    let mark = svc.join("структура.json");
    if std::fs::read_to_string(&mark).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|v| v["v"].as_u64()).unwrap_or(0) >= VERSION as u64 {
        return Moved { pairs }
    }
    let _ = std::fs::create_dir_all(&svc);
    let mut log = vec![];
    let lib = root.join(LIBRARY); let bk = root.join(BACKUPS);
    // 1. служебное
    mv(&root.join("Config.json"), &svc.join("Config.json"), &mut log);
    let readers_old = root.join("Readers");
    // 2. записи читалок: прочитать до переноса - нужны имена для папок
    let devices: Vec<(String, String)> = std::fs::read_dir(&readers_old).map(|rd| rd.flatten().filter(|e| e.path().extension().map(|x| x == "json").unwrap_or(false))
        .filter_map(|e| std::fs::read_to_string(e.path()).ok()).filter_map(|t| serde_json::from_str::<Value>(&t).ok())
        .filter_map(|v| Some((v["id"].as_str()?.to_string(), v["name"].as_str().unwrap_or("").to_string()))).collect()).unwrap_or_default();
    mv(&readers_old, &svc.join(STORE), &mut log);
    mv(&root.join("Cache"), &svc.join("Кэш"), &mut log);
    mv(&root.join("Apps"), &svc.join("Приложения"), &mut log);
    // 3. библиотека (1.20 лежала прямо в корне: Books, Manga, Comics) и шрифты
    for (old, new) in [("Books", "Книги"), ("Manga", "Манга"), ("Comics", "Комиксы"), ("Шрифты", "Шрифты")] {
        let (o, n) = (root.join(old), lib.join(new));
        if o.exists() { mv(&o, &n, &mut log); pairs.push((o, n)); }
    }
    // 4. папки читалок PB743K3\… → Читалки\<имя>\…, бэкапы → Бэкапы\<имя>, старое готовое → Бэкапы\Старое готовое\<имя>
    let mut ids: Vec<(String, String)> = devices;
    if root.join("Local").is_dir() { ids.push(("Local".into(), "Без читалки".into())) }
    for (id, name) in ids {
        let old = root.join(&id);
        if !old.is_dir() { continue }
        let nd = dev_dir(root, &id, if name.is_empty() { &id } else { &name });
        let nm = nd.file_name().unwrap_or_default().to_owned();
        let bdev = bk.join(&nm);
        for (o, n) in [("Wallpapers", nd.join("Заставки")), ("Sleep_icons", nd.join("Иконки сна")), ("Desktop", nd.join("Рабочий стол")),
            ("Covers", nd.join("Обложки")), ("Diagnostics", nd.join("Проверка читалки")), ("Other", nd.join("Прочее")),
            ("Бэкапы", bdev.clone()), ("Sleep_backups", bdev.join("Иконка сна")), ("Desktop_backups", bdev.join("Рабочий стол")),
            ("Books", bk.join("Старое готовое").join(&nm).join("Книги")), ("Manga", bk.join("Старое готовое").join(&nm).join("Манга")),
            ("Comics", bk.join("Старое готовое").join(&nm).join("Комиксы"))] {
            let p = old.join(o);
            if p.exists() { mv(&p, &n, &mut log); pairs.push((p, n)); }
        }
        // остальное (если было) - в папку читалки
        if let Ok(rd) = std::fs::read_dir(&old) { for e in rd.flatten() { mv(&e.path(), &nd.join(e.file_name()), &mut log) } }
        let _ = std::fs::remove_dir(&old);
        pairs.push((old, nd));
    }
    for d in [lib.join("Книги"), lib.join("Манга"), lib.join("Комиксы"), lib.join("Шрифты"), root.join(READERS), bk.clone()] { let _ = std::fs::create_dir_all(d); }
    let _ = std::fs::write(&mark, serde_json::to_string_pretty(&json!({ "v": VERSION, "log": log })).unwrap_or_default());
    Moved { pairs }
}

/// Пути в настройках, указывавшие в старые места, - на новые
pub fn fix_config(cfg: &Settings, root: &Path, m: &Moved) {
    if m.pairs.is_empty() { return }
    fn fix(v: &mut Value, pairs: &[(String, String)]) -> bool {
        match v {
            Value::String(s) => { for (o, n) in pairs { let low = s.replace('\\', "/").to_lowercase(); if low == *o || low.starts_with(&format!("{o}/")) {
                *s = format!("{n}{}", &s[o.len()..]); return true } } false }
            Value::Array(a) => a.iter_mut().fold(false, |acc, x| fix(x, pairs) | acc),
            Value::Object(o) => o.values_mut().fold(false, |acc, x| fix(x, pairs) | acc),
            _ => false,
        }
    }
    // длинные пути первыми (PB743K3\Wallpapers раньше PB743K3)
    let mut pairs: Vec<(String, String)> = m.pairs.iter().map(|(o, n)| (o.display().to_string().replace('\\', "/").to_lowercase(), n.display().to_string())).collect();
    pairs.sort_by_key(|p| std::cmp::Reverse(p.0.len()));
    for key in ["books", "comics", "fonts", "paths", "history", "named", "recent"] {
        let mut v = cfg.get(key);
        if fix(&mut v, &pairs) { let _ = cfg.set(key, v); }
    }
    let _ = root;
}


#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn migrates_old_layout_once() {
        let r = std::env::temp_dir().join(format!("inkm-layout-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&r);
        let w = |p: &str, t: &str| { let f = r.join(p); std::fs::create_dir_all(f.parent().unwrap()).unwrap(); std::fs::write(f, t).unwrap(); };
        w("Config.json", r#"{"books":{"root":"ROOT\\Books"}}"#.replace("ROOT", &r.display().to_string().replace('\\', "\\\\")).as_str());
        w("Readers/PB743K3.json", r#"{"id":"PB743K3","name":"InkPad Color 3"}"#);
        w("Books/Лем/Солярис.fb2", "книга"); w("Manga/Ито/1.cbz", "том"); w("Шрифты/Мои/PT/a.ttf", "шрифт");
        w("PB743K3/Wallpapers/w.bmp", "bmp"); w("PB743K3/Books/old.epub", "старое"); w("PB743K3/Бэкапы/Книги/x.epub", "бэкап");
        w("Cache/c.json", "{}");
        let m = migrate(&r);
        assert!(r.join("Служебное/Config.json").exists());
        assert!(r.join("Служебное/Читалки/PB743K3.json").exists());
        assert_eq!(std::fs::read_to_string(r.join("Библиотека/Книги/Лем/Солярис.fb2")).unwrap(), "книга");
        assert!(r.join("Библиотека/Манга/Ито/1.cbz").exists() && r.join("Библиотека/Шрифты/Мои/PT/a.ttf").exists());
        assert!(r.join("Читалки/InkPad Color 3/Заставки/w.bmp").exists());
        assert_eq!(std::fs::read_to_string(r.join("Читалки/InkPad Color 3").join(MARK)).unwrap(), "PB743K3");
        assert!(r.join("Бэкапы/Старое готовое/InkPad Color 3/Книги/old.epub").exists());
        assert!(r.join("Бэкапы/InkPad Color 3/Книги/x.epub").exists());
        assert!(r.join("Служебное/Кэш/c.json").exists());
        assert!(!r.join("PB743K3").exists() && !r.join("Books").exists());
        let cfg = Settings::open(r.join("Служебное/Config.json"));
        fix_config(&cfg, &r, &m);
        assert!(cfg.get("books")["root"].as_str().unwrap().ends_with("Книги"), "{}", cfg.get("books"));
        // второй раз ничего не делает; папка находится по метке после переименования
        assert!(migrate(&r).pairs.is_empty());
        assert_eq!(dev_dir(&r, "PB743K3", "Новое имя"), r.join("Читалки/InkPad Color 3"));
        let _ = std::fs::remove_dir_all(&r);
    }
}
