//! Библиотека читалки: её база system/explorer-3/explorer-3.db (SQLite). Сколько книг, сколько читается и прочитано,
//! что открывали последним. Для чтения базу копируем во временную папку (вместе с журналом -wal) и читаем копию.
//! Схема базы не документирована, поэтому каждая колонка проверяется перед запросом; чего нет - того не показываем.
//!
//! Книгами считаются только записи, у которых есть файл книжного формата вне служебных папок
//! (system, applications, koreader, скрытые, *.sdr) и этот файл действительно лежит на читалке.
//! Сторонние программы (KOReader) кладут в память тысячи своих файлов - их прошивка тоже заносит в базу.
//!
//! refresh_books - после замены книги на читалке: убрать её картинку из кэша обложек прошивки и записать
//! новые название и автора в базу (сама прошивка заменённую книгу не перечитывает).

use rusqlite::{Connection, OpenFlags};
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::Path;

const BOOK_EXT: &[&str] = &["epub", "fb2", "fbz", "pdf", "djvu", "djv", "mobi", "azw", "azw3", "prc", "txt", "rtf", "doc", "docx",
    "htm", "html", "chm", "cbz", "cbr", "cbt", "cb7", "tcr", "acsm", "odt"];
const SKIP_DIRS: &[&str] = &["system", "applications", "koreader", "_backup", "$recycle.bin", "system volume information", "lost+found", "fonts", "diag"];

fn columns(c: &Connection, table: &str) -> Vec<String> {
    let Ok(mut st) = c.prepare(&format!("PRAGMA table_info(\"{table}\")")) else { return vec![] };
    st.query_map([], |r| r.get::<_, String>(1)).map(|it| it.flatten().collect()).unwrap_or_default()
}
fn tables(c: &Connection) -> Vec<String> {
    let Ok(mut st) = c.prepare("SELECT name FROM sqlite_master WHERE type='table'") else { return vec![] };
    st.query_map([], |r| r.get::<_, String>(0)).map(|it| it.flatten().collect()).unwrap_or_default()
}
fn has(v: &[String], n: &str) -> bool { v.iter().any(|x| x.eq_ignore_ascii_case(n)) }

/// Путь в базе (/mnt/ext1/Books/x.epub) → путь от корня памяти; None - не внутренняя память
fn on_flash(full: &str) -> Option<String> {
    let f = full.replace('\\', "/");
    for p in ["/mnt/ext1/", "/mnt/ext1"] { if let Some(r) = f.strip_prefix(p) { return Some(r.trim_start_matches('/').to_string()) } }
    None
}

/// Похоже ли на книгу пользователя: книжный формат и не служебная папка
pub fn is_user_book(path: &str) -> bool {
    let p = path.replace('\\', "/");
    let mut parts: Vec<&str> = p.split('/').filter(|s| !s.is_empty()).collect();
    let Some(name) = parts.pop() else { return false };
    if name.starts_with('.') { return false }
    for d in &parts {
        let l = d.to_lowercase();
        if l.starts_with('.') || l.ends_with(".sdr") || SKIP_DIRS.contains(&l.as_str()) { return false }
    }
    let low = name.to_lowercase();
    if low.ends_with(".fb2.zip") { return true }
    low.rsplit_once('.').map(|(_, e)| BOOK_EXT.contains(&e)).unwrap_or(false)
}

pub fn read(root: &Path) -> Value {
    let src = root.join("system").join("explorer-3").join("explorer-3.db");
    if !src.exists() { return Value::Null }
    // своя папка на каждое чтение: два чтения в одну секунду (две читалки, или повторное обновление) раньше
    // делили папку и одно удаляло копию базы из-под другого
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = std::env::temp_dir().join(format!("inkmaiden-lib-{}-{}-{n}", std::process::id(), crate::devices::now()));
    let _ = std::fs::create_dir_all(&tmp);
    for ext in ["", "-wal", "-shm"] {
        let from = src.with_file_name(format!("explorer-3.db{ext}"));
        if from.exists() { let _ = std::fs::copy(&from, tmp.join(format!("explorer-3.db{ext}"))); }
    }
    let r = query(&tmp.join("explorer-3.db"), Some(root)).unwrap_or_else(|e| json!({ "error": e }));
    let _ = std::fs::remove_dir_all(&tmp);
    r
}

/// id книг, у которых есть настоящий файл; None - в базе нет таблиц файлов (тогда считаем всё, как раньше)
fn real_books(c: &Connection, root: Option<&Path>) -> Option<HashSet<i64>> {
    let (f, d) = (columns(c, "files"), columns(c, "folders"));
    if !(has(&f, "book_id") && has(&f, "filename") && has(&f, "folder_id") && has(&d, "id") && has(&d, "name")) { return None }
    let mut st = c.prepare("SELECT f.book_id, d.name, f.filename FROM files f JOIN folders d ON d.id = f.folder_id").ok()?;
    let rows: Vec<(Option<i64>, Option<String>, Option<String>)> = st.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).ok()?.flatten().collect();
    let mut out = HashSet::new();
    for (id, dir, name) in rows {
        let (Some(id), Some(dir), Some(name)) = (id, dir, name) else { continue };
        let full = format!("{}/{}", dir.trim_end_matches('/'), name);
        if !is_user_book(&full) { continue }
        if let (Some(root), Some(rel)) = (root, on_flash(&full)) {
            if !is_user_book(&rel) || !root.join(&rel).is_file() { continue }
        }
        out.insert(id);
    }
    Some(out)
}

fn query(db: &Path, root: Option<&Path>) -> Result<Value, String> {
    let c = Connection::open_with_flags(db, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(|e| e.to_string())?;
    let books = columns(&c, "books_impl");
    if books.is_empty() { return Err("в базе нет таблицы книг".into()) }
    let records: i64 = c.query_row("SELECT COUNT(*) FROM books_impl", [], |r| r.get(0)).map_err(|e| e.to_string())?;
    let real = real_books(&c, root);
    let ok = |id: i64| real.as_ref().map(|s| s.contains(&id)).unwrap_or(true);
    let total = real.as_ref().map(|s| s.len() as i64).unwrap_or(records);
    let set = columns(&c, "books_settings");
    let mut out = json!({ "total": total, "records": records, "tables": tables(&c) });
    if has(&set, "bookid") && has(&set, "completed") {
        let ids = |sql: &str| -> Option<i64> {
            let mut st = c.prepare(sql).ok()?;
            let v: HashSet<i64> = st.query_map([], |r| r.get::<_, i64>(0)).ok()?.flatten().filter(|i| ok(*i)).collect();
            Some(v.len() as i64)
        };
        out["finished"] = json!(ids("SELECT DISTINCT bookid FROM books_settings WHERE completed = 1"));
        if has(&set, "cpage") {
            out["reading"] = json!(ids("SELECT DISTINCT bookid FROM books_settings WHERE IFNULL(completed,0) = 0 AND IFNULL(cpage,0) > 1"));
        }
    }
    if has(&set, "opentime") && has(&set, "bookid") && has(&books, "title") {
        let author = if has(&books, "author") { "b.author" } else if has(&books, "first_author") { "b.first_author" } else { "''" };
        let pages = if has(&set, "cpage") && has(&set, "npage") { "s.cpage, s.npage" } else { "0, 0" };
        let sql = format!("SELECT b.id, b.title, {author}, {pages}, s.opentime FROM books_settings s JOIN books_impl b ON b.id = s.bookid WHERE s.opentime > 0 ORDER BY s.opentime DESC LIMIT 40");
        if let Ok(mut st) = c.prepare(&sql) {
            let rows: Vec<Value> = st.query_map([], |r| Ok((r.get::<_, i64>(0)?, json!({
                "title": r.get::<_, Option<String>>(1)?, "author": r.get::<_, Option<String>>(2)?,
                "page": r.get::<_, Option<i64>>(3)?, "pages": r.get::<_, Option<i64>>(4)?, "opened": r.get::<_, Option<i64>>(5)?,
            })))).map(|it| it.flatten().filter(|(id, _)| ok(*id)).map(|(_, v)| v).take(3).collect()).unwrap_or_default();
            out["recent"] = json!(rows);
        }
    }
    Ok(out)
}

/// 1.22: что знает о файле библиотека читалки: название, автор, прочитано ли и есть ли обложка
#[derive(Clone, Debug, Default)]
pub struct Info { pub title: String, pub author: String, pub progress: Option<u32>, pub cover: bool }

/// Сведения по всем файлам из базы читалки: путь от корня (в нижнем регистре) → Info. Книги не открываются -
/// быстро даже для тысяч книг. Читаем копию базы (прошивка может держать оригинал открытым).
pub fn infos(root: &Path) -> HashMap<String, Info> {
    let src = root.join("system").join("explorer-3").join("explorer-3.db");
    let mut out = HashMap::new();
    if !src.exists() { return out }
    static SEQ: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
    let n = SEQ.fetch_add(1, std::sync::atomic::Ordering::Relaxed);
    let tmp = std::env::temp_dir().join(format!("inkmaiden-inf-{}-{}-{n}", std::process::id(), crate::devices::now()));
    let _ = std::fs::create_dir_all(&tmp);
    for ext in ["", "-wal", "-shm"] {
        let from = src.with_file_name(format!("explorer-3.db{ext}"));
        if from.exists() { let _ = std::fs::copy(&from, tmp.join(format!("explorer-3.db{ext}"))); }
    }
    if let Ok(c) = Connection::open_with_flags(tmp.join("explorer-3.db"), OpenFlags::SQLITE_OPEN_READ_WRITE) {
        let (f, d, b, st, th) = (columns(&c, "files"), columns(&c, "folders"), columns(&c, "books_impl"), columns(&c, "books_settings"), columns(&c, "thumbnails"));
        if has(&f, "book_id") && has(&f, "filename") && has(&f, "folder_id") && has(&d, "name") && has(&b, "id") {
            let title = if has(&b, "title") { "b.title" } else { "''" };
            let author = if has(&b, "author") { "b.author" } else if has(&b, "first_author") { "b.first_author" } else { "''" };
            let prog = if has(&st, "bookid") && has(&st, "cpage") && has(&st, "npage") {
                let done = if has(&st, "completed") { "MAX(IFNULL(s.completed,0))" } else { "0" };
                format!("(SELECT MAX(IFNULL(s.cpage,0)) FROM books_settings s WHERE s.bookid = b.id), (SELECT MAX(IFNULL(s.npage,0)) FROM books_settings s WHERE s.bookid = b.id), (SELECT {done} FROM books_settings s WHERE s.bookid = b.id)")
            } else { "0, 0, 0".into() };
            let cover = if has(&th, "book_id") { "(SELECT COUNT(*) FROM thumbnails t WHERE t.book_id = b.id)" } else { "0" };
            let sql = format!("SELECT d.name, f.filename, {title}, {author}, {prog}, {cover} FROM files f JOIN folders d ON d.id = f.folder_id LEFT JOIN books_impl b ON b.id = f.book_id");
            if let Ok(mut q) = c.prepare(&sql) {
                let rows = q.query_map([], |r| Ok((r.get::<_, Option<String>>(0)?, r.get::<_, Option<String>>(1)?, r.get::<_, Option<String>>(2)?, r.get::<_, Option<String>>(3)?,
                    r.get::<_, Option<i64>>(4)?, r.get::<_, Option<i64>>(5)?, r.get::<_, Option<i64>>(6)?, r.get::<_, Option<i64>>(7)?)));
                if let Ok(rows) = rows {
                    for (dir, name, t, a, cp, np, done, cv) in rows.flatten() {
                        let (Some(dir), Some(name)) = (dir, name) else { continue };
                        let Some(rel) = on_flash(&format!("{}/{}", dir.trim_end_matches('/'), name)) else { continue };
                        let (cp, np) = (cp.unwrap_or(0), np.unwrap_or(0));
                        let progress = if done.unwrap_or(0) > 0 { Some(100) } else if cp > 1 && np > 0 { Some(((cp * 100) / np).clamp(1, 99) as u32) } else { None };
                        out.insert(rel.to_lowercase(), Info { title: t.unwrap_or_default(), author: a.unwrap_or_default(), progress, cover: cv.unwrap_or(0) > 0 });
                    }
                }
            }
        }
    }
    let _ = std::fs::remove_dir_all(&tmp);
    out
}

/// 1.22: файлы убраны с читалки - убрать их записи из базы (files) и картинки из кэша обложек. Прогресс чтения других
/// книг не трогается. Перед правкой - копия базы рядом (explorer-3.db.inkmaiden). Возвращает, сколько записей убрано.
pub fn forget(root: &Path, rels: &[String]) -> usize {
    let cache = root.join("system").join("cover_chache");
    if let Ok(rd) = std::fs::read_dir(&cache) {
        for st in rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()) {
            for r in rels { let _ = std::fs::remove_file(st.join(format!("{}.png", r.replace('\\', "/")))); }
        }
    }
    let db = root.join("system").join("explorer-3").join("explorer-3.db");
    if !db.exists() || rels.is_empty() { return 0 }
    for ext in ["", "-wal"] {
        let f = db.with_file_name(format!("explorer-3.db{ext}"));
        if f.exists() { let _ = std::fs::copy(&f, db.with_file_name(format!("explorer-3.db.inkmaiden{ext}"))); }
    }
    let Ok(c) = Connection::open_with_flags(&db, OpenFlags::SQLITE_OPEN_READ_WRITE) else { return 0 };
    let _ = c.busy_timeout(std::time::Duration::from_secs(3));
    let (f, d) = (columns(&c, "files"), columns(&c, "folders"));
    if !(has(&f, "filename") && has(&f, "folder_id") && has(&d, "name") && has(&d, "id")) { return 0 }
    let mut n = 0;
    for r in rels {
        let r = r.replace('\\', "/");
        let (dir, name) = match r.rsplit_once('/') { Some((d, n)) => (format!("/mnt/ext1/{d}"), n.to_string()), None => ("/mnt/ext1".to_string(), r.clone()) };
        n += c.execute("DELETE FROM files WHERE filename = ?1 AND folder_id IN (SELECT id FROM folders WHERE name = ?2 OR name = ?3)",
            rusqlite::params![name, dir, format!("{dir}/")]).unwrap_or(0);
    }
    n
}

/// Книга, которую только что заменили на читалке: путь от корня памяти и её новые данные (пустое - не менять)
#[derive(Clone, Debug, Default)]
pub struct Replaced { pub rel: String, pub title: String, pub author: String, pub series: String, pub number: String, pub size: u64 }

/// Что сделано после замены: сколько миниатюр убрано из кэша обложек и сколько записей библиотеки обновлено
#[derive(Clone, Debug, Default, serde::Serialize)]
pub struct Refreshed { pub covers: usize, pub titles: usize, pub error: Option<String> }

/// Прошивка не перечитывает заменённую книгу: в списке остаются прежние обложка и название.
/// Обложка - картинка в system/cover_chache/<хранилище>/<путь книги>.png (так прошивка называет папку): её удаляем,
/// прошивка нарисует новую. Название и автор - в explorer-3.db (books_impl): записываем новые, прогресс чтения не трогаем.
/// Перед правкой база копируется рядом: explorer-3.db.inkmaiden (+ -wal).
pub fn refresh_books(root: &Path, items: &[Replaced]) -> Refreshed {
    let mut out = Refreshed::default();
    if items.is_empty() { return out }
    // 1. кэш обложек: во всех хранилищах (1 - внутренняя память), без БД
    let cache = root.join("system").join("cover_chache");
    if let Ok(rd) = std::fs::read_dir(&cache) {
        let stores: Vec<_> = rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect();
        for it in items {
            let rel = it.rel.replace('\\', "/");
            for st in &stores {
                let png = st.join(format!("{rel}.png"));
                if png.is_file() && std::fs::remove_file(&png).is_ok() { out.covers += 1 }
            }
        }
    }
    // 2. название и автор в библиотеке
    match retitle(root, items) { Ok(n) => out.titles = n, Err(e) => out.error = Some(e) }
    out
}

fn first_letter(s: &str) -> String { s.chars().find(|c| c.is_alphanumeric()).map(|c| c.to_uppercase().collect()).unwrap_or_default() }
/// «Аркадий Натанович Стругацкий, Борис …» → «Стругацкий» (так хранит прошивка)
fn first_author(a: &str) -> String {
    a.split([',', ';', '&']).next().unwrap_or("").split_whitespace().last().unwrap_or("").to_string()
}

fn retitle(root: &Path, items: &[Replaced]) -> Result<usize, String> {
    let db = root.join("system").join("explorer-3").join("explorer-3.db");
    if !db.exists() || items.iter().all(|i| i.title.trim().is_empty()) { return Ok(0) }
    for ext in ["", "-wal"] {
        let from = db.with_file_name(format!("explorer-3.db{ext}"));
        if from.exists() { std::fs::copy(&from, db.with_file_name(format!("explorer-3.db.inkmaiden{ext}"))).map_err(|e| e.to_string())?; }
    }
    let c = Connection::open_with_flags(&db, OpenFlags::SQLITE_OPEN_READ_WRITE).map_err(|e| e.to_string())?;
    let _ = c.busy_timeout(std::time::Duration::from_secs(3));
    let (f, d, b) = (columns(&c, "files"), columns(&c, "folders"), columns(&c, "books_impl"));
    if !(has(&f, "book_id") && has(&f, "filename") && has(&f, "folder_id") && has(&d, "name") && has(&b, "id") && has(&b, "title")) { return Ok(0) }
    let tx = c.unchecked_transaction().map_err(|e| e.to_string())?;
    let mut n = 0;
    for it in items {
        let title = it.title.trim();
        if title.is_empty() { continue }
        let r = it.rel.replace('\\', "/");
        let (dir, name) = r.rsplit_once('/').map(|(a, b)| (format!("/mnt/ext1/{a}"), b.to_string())).unwrap_or(("/mnt/ext1".into(), r.clone()));
        let ids: Vec<i64> = tx.prepare("SELECT f.book_id FROM files f JOIN folders d ON d.id = f.folder_id WHERE f.filename = ?1 AND (d.name = ?2 OR d.name = ?3)")
            .and_then(|mut st| st.query_map([&name, &dir, &format!("{dir}/")], |r| r.get::<_, Option<i64>>(0)).map(|it| it.flatten().flatten().collect()))
            .map_err(|e| e.to_string())?;
        let author = it.author.trim();
        // только колонки, которые есть в этой прошивке
        let mut set: Vec<(&str, rusqlite::types::Value)> = vec![("title", title.to_string().into())];
        if has(&b, "sort_title") { set.push(("sort_title", title.to_string().into())) }
        if has(&b, "first_title_letter") { set.push(("first_title_letter", first_letter(title).into())) }
        if !author.is_empty() {
            if has(&b, "author") { set.push(("author", author.to_string().into())) }
            let fa = first_author(author);
            if has(&b, "firstauthor") && !fa.is_empty() { set.push(("firstauthor", fa.clone().into())) }
            if has(&b, "first_author_letter") && !fa.is_empty() { set.push(("first_author_letter", first_letter(&fa).into())) }
        }
        if has(&b, "series") { set.push(("series", it.series.trim().to_string().into())) }
        if has(&b, "numinseries") { set.push(("numinseries", it.number.trim().parse::<i64>().unwrap_or(0).into())) }
        if has(&b, "size") && it.size > 0 { set.push(("size", (it.size as i64).into())) }
        let sql = format!("UPDATE books_impl SET {} WHERE id = ?{}", set.iter().enumerate().map(|(i, (k, _))| format!("\"{k}\" = ?{}", i + 1)).collect::<Vec<_>>().join(", "), set.len() + 1);
        for id in ids {
            let mut vals: Vec<rusqlite::types::Value> = set.iter().map(|(_, v)| v.clone()).collect();
            vals.push(id.into());
            n += tx.execute(&sql, rusqlite::params_from_iter(vals)).map_err(|e| e.to_string())?;
        }
    }
    tx.commit().map_err(|e| e.to_string())?;
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    fn mk(tag: &str) -> std::path::PathBuf {
        let root = std::env::temp_dir().join(format!("pblib-{tag}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(root.join("system/explorer-3")).unwrap();
        root
    }
    #[test]
    fn reads_copy_of_db() {
        let root = mk("a");
        let c = Connection::open(root.join("system/explorer-3/explorer-3.db")).unwrap();
        c.execute_batch("CREATE TABLE books_impl(id INTEGER PRIMARY KEY, title TEXT, author TEXT);
            CREATE TABLE books_settings(bookid INTEGER, profileid INTEGER, cpage INTEGER, npage INTEGER, completed INTEGER, opentime INTEGER);
            INSERT INTO books_impl VALUES (1,'Солярис','Лем'),(2,'Пикник','Стругацкие'),(3,'Дюна','Герберт');
            INSERT INTO books_settings VALUES (1,1,120,120,1,100),(2,1,40,200,0,300),(3,1,1,500,0,0);").unwrap();
        drop(c);
        let v = read(&root);
        assert_eq!(v["total"], 3); assert_eq!(v["finished"], 1); assert_eq!(v["reading"], 1);
        assert_eq!(v["recent"][0]["title"], "Пикник"); assert_eq!(v["recent"][0]["page"], 40);
        let _ = std::fs::remove_dir_all(root);
    }
    #[test]
    fn counts_only_real_user_books() {
        let root = mk("b");
        std::fs::create_dir_all(root.join("Books")).unwrap();
        std::fs::create_dir_all(root.join("koreader/help")).unwrap();
        std::fs::write(root.join("Books/a.epub"), b"x").unwrap();
        std::fs::write(root.join("koreader/help/quick.html"), b"x").unwrap();
        let c = Connection::open(root.join("system/explorer-3/explorer-3.db")).unwrap();
        c.execute_batch("CREATE TABLE books_impl(id INTEGER PRIMARY KEY, title TEXT, author TEXT);
            CREATE TABLE folders(id INTEGER PRIMARY KEY, storageid INTEGER, name TEXT);
            CREATE TABLE files(id INTEGER PRIMARY KEY, storageid INTEGER, folder_id INTEGER, book_id INTEGER, filename TEXT);
            CREATE TABLE books_settings(bookid INTEGER, profileid INTEGER, cpage INTEGER, npage INTEGER, completed INTEGER, opentime INTEGER);
            CREATE TABLE thumbnails(id INTEGER PRIMARY KEY, book_id INTEGER, data BLOB);
            INSERT INTO books_impl VALUES (1,'A','x'),(2,'help','k'),(3,'gone','g'),(4,'sdr','s');
            INSERT INTO folders VALUES (1,1,'/mnt/ext1/Books'),(2,1,'/mnt/ext1/koreader/help'),(3,1,'/mnt/ext1/Books/a.sdr');
            INSERT INTO files VALUES (1,1,1,1,'a.epub'),(2,1,2,2,'quick.html'),(3,1,1,3,'gone.epub'),(4,1,3,4,'x.txt');
            INSERT INTO books_settings VALUES (1,1,5,100,0,10),(2,1,9,9,1,20);
            INSERT INTO thumbnails VALUES (1,1,x'00'),(2,2,x'00');").unwrap();
        drop(c);
        let v = read(&root);
        assert_eq!(v["total"], 1); assert_eq!(v["records"], 4); assert_eq!(v["finished"], 0); assert_eq!(v["reading"], 1);
        assert_eq!(v["recent"].as_array().unwrap().len(), 1);
        std::fs::create_dir_all(root.join("system/cover_chache/1/Books")).unwrap();
        std::fs::write(root.join("system/cover_chache/1/Books/a.epub.png"), b"png").unwrap();
        std::fs::write(root.join("system/cover_chache/1/Books/other.epub.png"), b"png").unwrap();
        let r = refresh_books(&root, &[Replaced { rel: "Books/a.epub".into(), title: "Новое название".into(), author: "Аркадий Стругацкий, Борис Стругацкий".into(), series: "Миры".into(), number: "2".into(), size: 9 }]);
        assert_eq!((r.covers, r.titles, r.error), (1, 1, None));
        assert!(!root.join("system/cover_chache/1/Books/a.epub.png").exists());
        assert!(root.join("system/cover_chache/1/Books/other.epub.png").exists());
        let c = Connection::open(root.join("system/explorer-3/explorer-3.db")).unwrap();
        let t: (String, String) = c.query_row("SELECT title, author FROM books_impl WHERE id = 1", [], |r| Ok((r.get(0)?, r.get(1)?))).unwrap();
        assert_eq!(t, ("Новое название".to_string(), "Аркадий Стругацкий, Борис Стругацкий".to_string()));
        let set: i64 = c.query_row("SELECT cpage FROM books_settings WHERE bookid = 1", [], |r| r.get(0)).unwrap();
        assert_eq!(set, 5, "прогресс чтения не тронут");
        assert!(root.join("system/explorer-3/explorer-3.db.inkmaiden").exists());
        let _ = std::fs::remove_dir_all(root);
    }
    #[test]
    fn user_book_filter() {
        assert!(is_user_book("Books/Лем/Солярис.fb2.zip"));
        assert!(!is_user_book("koreader/help/quick.html"));
        assert!(!is_user_book(".hidden/a.epub"));
        assert!(!is_user_book("Books/a.sdr/metadata.epub.lua"));
        assert!(!is_user_book("Books/cover.jpg"));
        assert_eq!(first_author("Аркадий Натанович Стругацкий, Борис Натанович Стругацкий"), "Стругацкий");
        assert_eq!(first_letter("«Пикник»"), "П");
    }
    /// схема настоящей базы PocketBook (InkPad Color 3, прошивка 6.x, 29.11.2026)
    #[test]
    fn retitle_on_real_schema() {
        let root = mk("c");
        let c = Connection::open(root.join("system/explorer-3/explorer-3.db")).unwrap();
        c.execute_batch("CREATE TABLE books_impl(  id INTEGER PRIMARY KEY AUTOINCREMENT, title TEXT, first_title_letter TEXT, author TEXT, firstauthor TEXT, first_author_letter TEXT, series TEXT, numinseries INTEGER, size INTEGER, creationtime INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL DEFAULT 0, date_added TEXT,  ts_added INTEGER,  isbn TEXT,  hidden INTEGER INTEGER NOT NULL DEFAULT 0,  sort_title TEXT,  resource_id TEXT);
            CREATE TABLE folders( id INTEGER PRIMARY KEY AUTOINCREMENT, storageid INTEGER, name TEXT, UNIQUE(storageid, name) ON CONFLICT FAIL);
            CREATE TABLE files( id INTEGER PRIMARY KEY AUTOINCREMENT,  storageid INTEGER,  folder_id INTEGER,  book_id INTEGER,  filename TEXT, size INTEGER, modification_time INTEGER,  fast_hash TEXT,  ext TEXT);
            CREATE VIRTUAL TABLE search USING fts5(book_id UNINDEXED, title, author);
            CREATE TRIGGER trigger_on_update_books_impl AFTER UPDATE ON books_impl FOR EACH ROW WHEN NEW.title != OLD.title OR NEW.author != OLD.author BEGIN  UPDATE search SET title = NEW.title, author = NEW.author WHERE book_id = NEW.id;  END;
            INSERT INTO books_impl(id,title,first_title_letter,author,firstauthor,first_author_letter,series,numinseries,size,sort_title) VALUES (719,'Трудно быть богом.','Т','А. Стругацкий','Стругацкий','С','',0,100,'Трудно быть богом.');
            INSERT INTO search VALUES (719,'Трудно быть богом.','А. Стругацкий');
            INSERT INTO folders VALUES (1,1,'/mnt/ext1/Книги');
            INSERT INTO files VALUES (723,1,1,719,'Стругацкие - Трудно быть богом.epub',100,1,x'00','epub');").unwrap();
        drop(c);
        let r = refresh_books(&root, &[Replaced { rel: "Книги/Стругацкие - Трудно быть богом.epub".into(), title: "Трудно быть богом".into(), author: "Аркадий Стругацкий".into(), size: 200, ..Default::default() }]);
        assert_eq!(r.titles, 1, "{:?}", r.error);
        let c = Connection::open(root.join("system/explorer-3/explorer-3.db")).unwrap();
        let v: (String, String, String, i64) = c.query_row("SELECT title, sort_title, firstauthor, size FROM books_impl WHERE id = 719", [], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?))).unwrap();
        assert_eq!(v, ("Трудно быть богом".into(), "Трудно быть богом".into(), "Стругацкий".into(), 200));
        let s: String = c.query_row("SELECT title FROM search WHERE book_id = 719", [], |r| r.get(0)).unwrap();
        assert_eq!(s, "Трудно быть богом", "поиск прошивки тоже обновлён");
        let _ = std::fs::remove_dir_all(root);
    }
    /// 1.22: сведения для повторов (название, прогресс, обложка) и «забыть» убранный файл
    #[test]
    fn infos_and_forget() {
        let root = mk("inf");
        std::fs::create_dir_all(root.join("Книги")).unwrap();
        let c = Connection::open(root.join("system/explorer-3/explorer-3.db")).unwrap();
        c.execute_batch("CREATE TABLE books_impl(id INTEGER PRIMARY KEY, title TEXT, author TEXT);
            CREATE TABLE folders(id INTEGER PRIMARY KEY, storageid INTEGER, name TEXT);
            CREATE TABLE files(id INTEGER PRIMARY KEY, storageid INTEGER, folder_id INTEGER, book_id INTEGER, filename TEXT);
            CREATE TABLE books_settings(bookid INTEGER, profileid INTEGER, cpage INTEGER, npage INTEGER, completed INTEGER, opentime INTEGER);
            CREATE TABLE thumbnails(id INTEGER PRIMARY KEY, book_id INTEGER, data BLOB);
            INSERT INTO books_impl VALUES (1,'Солярис','Станислав Лем'),(2,'Солярис','');
            INSERT INTO folders VALUES (1,1,'/mnt/ext1/Книги'),(2,1,'/mnt/ext1/Download');
            INSERT INTO files VALUES (1,1,1,1,'Лем - Солярис.fb2'),(2,1,2,2,'solaris.fb2');
            INSERT INTO books_settings VALUES (1,1,47,100,0,10);
            INSERT INTO thumbnails VALUES (1,1,x'00');").unwrap();
        drop(c);
        let m = infos(&root);
        let a = m.get("книги/лем - солярис.fb2").unwrap();
        assert_eq!((a.title.as_str(), a.author.as_str(), a.progress, a.cover), ("Солярис", "Станислав Лем", Some(47), true));
        assert_eq!(m.get("download/solaris.fb2").unwrap().progress, None);
        assert_eq!(forget(&root, &["Download/solaris.fb2".to_string()]), 1);
        let c = Connection::open(root.join("system/explorer-3/explorer-3.db")).unwrap();
        let n: i64 = c.query_row("SELECT COUNT(*) FROM files", [], |r| r.get(0)).unwrap();
        assert_eq!(n, 1, "запись читаемой книги осталась");
        let _ = std::fs::remove_dir_all(root);
    }
}