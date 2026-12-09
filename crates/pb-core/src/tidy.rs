//! 1.21: порядок на читалке. Книги, манга и комиксы могут лежать где угодно («Books», «Книги», «Download», в корне…).
//! plan() показывает, как станет: книги - в «Книги», манга - в «Манга», комиксы - в «Комиксы» (вложенные папки сохраняются).
//! apply() переносит файлы на самой читалке и правит пути в базе прошивки (explorer-3.db: files.folder_id), чтобы
//! не потерялись прогресс чтения и полки; картинки обложек в кэше прошивки переносятся вместе с книгой.
//! Перед правкой база копируется рядом (explorer-3.db.inkmaiden). Одноимённый файл в новом месте не перезаписывается.
use rusqlite::{Connection, OpenFlags};
use serde::{Deserialize, Serialize};
use std::path::Path;

const BOOKS: &[&str] = &["epub", "fb2", "fbz", "fb2.zip", "pdf", "djvu", "djv", "mobi", "azw", "azw3", "prc", "txt", "rtf", "doc", "docx", "chm", "odt"];
const ARCH: &[&str] = &["cbz", "cbr", "cb7", "cbt"];
const SKIP: &[&str] = &["system", "applications", "koreader", "_backup", "$recycle.bin", "system volume information", "lost+found", "fonts", "diag", "android", "lost.dir"];
/// прежние названия папок: из них файлы переезжают в новую, сама прежняя папка в пути не повторяется
const BOOK_DIRS: &[&str] = &["books", "книги", "библиотека", "download", "downloads", "загрузки"];
const MANGA_DIRS: &[&str] = &["manga", "манга"];
const COMICS_DIRS: &[&str] = &["comics", "комиксы"];

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq)]
pub struct Move { pub from: String, pub to: String, pub kind: String, pub size: u64 }
#[derive(Serialize, Default, Debug)]
pub struct Plan { pub moves: Vec<Move>, pub stay: usize, pub clash: Vec<String>, pub before: Vec<(String, usize)>, pub after: Vec<(String, usize)> }

fn ext_of(n: &str) -> String { let l = n.to_lowercase(); if l.ends_with(".fb2.zip") { "fb2.zip".into() } else { l.rsplit('.').next().unwrap_or("").to_string() } }
fn walk(root: &Path, p: &Path, depth: u32, out: &mut Vec<(String, u64)>) {
    let Ok(rd) = std::fs::read_dir(p) else { return };
    for e in rd.flatten() {
        let name = e.file_name().to_string_lossy().to_string();
        let low = name.to_lowercase();
        let Ok(t) = e.file_type() else { continue };
        if t.is_dir() { if depth < 10 && !low.starts_with('.') && !low.ends_with(".sdr") && !SKIP.contains(&low.as_str()) { walk(root, &e.path(), depth + 1, out) } continue }
        let x = ext_of(&name);
        if BOOKS.contains(&x.as_str()) || ARCH.contains(&x.as_str()) {
            let rel = e.path().strip_prefix(root).map(|r| r.to_string_lossy().replace('\\', "/")).unwrap_or_default();
            out.push((rel, e.metadata().map(|m| m.len()).unwrap_or(0)));
        }
    }
}
fn top_count(files: &[String]) -> Vec<(String, usize)> {
    let mut m: std::collections::BTreeMap<String, usize> = Default::default();
    for f in files { let d = f.rsplit_once('/').map(|x| x.0.to_string()).unwrap_or_else(|| "(корень читалки)".into()); *m.entry(d).or_default() += 1 }
    m.into_iter().collect()
}

/// Как станет. dirs - новые папки: книги, манга, комиксы (например «Книги», «Манга», «Комиксы»)
/// keep - папки «Не трогать»: их файлы не попадают в план совсем (ни «было», ни «станет»)
pub fn plan(root: &Path, books: &str, manga: &str, comics: &str, keep: &[String]) -> Plan {
    let mut files = vec![]; walk(root, root, 0, &mut files);
    files.retain(|f| !crate::devices::is_kept(&f.0, keep));
    files.sort_by_key(|f| f.0.to_lowercase()); // порядок не случайный: при совпадении имён место получает первый по алфавиту
    let mut p = Plan::default();
    let mut taken: std::collections::HashSet<String> = files.iter().map(|f| f.0.to_lowercase()).collect();
    let mut after = vec![];
    for (rel, size) in &files {
        let parts: Vec<&str> = rel.split('/').collect();
        let top = if parts.len() > 1 { parts[0].to_lowercase() } else { String::new() };
        let x = ext_of(rel);
        let arch = ARCH.contains(&x.as_str());
        let (kind, base) = if arch {
            if MANGA_DIRS.contains(&top.as_str()) { ("manga", manga) } else if COMICS_DIRS.contains(&top.as_str()) { ("comics", comics) }
            else if top == manga.to_lowercase() { ("manga", manga) } else { ("comics", comics) }
        } else { ("books", books) };
        let rest: Vec<&str> = if parts.len() > 1 && (top == base.to_lowercase() || BOOK_DIRS.contains(&top.as_str()) && kind == "books"
            || MANGA_DIRS.contains(&top.as_str()) && kind == "manga" || COMICS_DIRS.contains(&top.as_str()) && kind == "comics") { parts[1..].to_vec() } else { parts.clone() };
        let to = format!("{base}/{}", rest.join("/"));
        if to.eq_ignore_ascii_case(rel) { p.stay += 1; after.push(rel.clone()); continue }
        if taken.contains(&to.to_lowercase()) { p.clash.push(rel.clone()); after.push(rel.clone()); continue }
        taken.insert(to.to_lowercase());
        after.push(to.clone());
        p.moves.push(Move { from: rel.clone(), to, kind: kind.into(), size: *size });
    }
    p.before = top_count(&files.iter().map(|f| f.0.clone()).collect::<Vec<_>>());
    p.after = top_count(&after);
    p
}

fn columns(c: &Connection, t: &str) -> Vec<String> {
    let Ok(mut st) = c.prepare(&format!("PRAGMA table_info(\"{t}\")")) else { return vec![] };
    st.query_map([], |r| r.get::<_, String>(1)).map(|it| it.flatten().collect()).unwrap_or_default()
}

#[derive(Serialize, Default, Debug)]
pub struct Done { pub moved: usize, pub db: usize, pub covers: usize, pub failed: Vec<String> }

/// Перенести файлы на читалке и поправить базу прошивки
pub fn apply(root: &Path, moves: &[Move]) -> Done {
    let mut d = Done::default();
    let db = root.join("system").join("explorer-3").join("explorer-3.db");
    let conn = if db.exists() {
        for ext in ["", "-wal"] { let f = db.with_file_name(format!("explorer-3.db{ext}")); if f.exists() { let _ = std::fs::copy(&f, db.with_file_name(format!("explorer-3.db.inkmaiden{ext}"))); } }
        Connection::open_with_flags(&db, OpenFlags::SQLITE_OPEN_READ_WRITE).ok()
    } else { None };
    let ok_db = conn.as_ref().map(|c| { let (f, fo) = (columns(c, "files"), columns(c, "folders"));
        f.iter().any(|x| x == "folder_id") && f.iter().any(|x| x == "filename") && fo.iter().any(|x| x == "name") }).unwrap_or(false);
    let stores: Vec<_> = std::fs::read_dir(root.join("system").join("cover_chache")).map(|rd| rd.flatten().map(|e| e.path()).filter(|p| p.is_dir()).collect()).unwrap_or_default();
    for m in moves {
        let (a, b) = (root.join(&m.from), root.join(&m.to));
        if b.exists() || !a.is_file() { d.failed.push(m.from.clone()); continue }
        if let Some(dir) = b.parent() { if std::fs::create_dir_all(dir).is_err() { d.failed.push(m.from.clone()); continue } }
        if std::fs::rename(&a, &b).is_err() { d.failed.push(m.from.clone()); continue }
        d.moved += 1;
        // папка книги в базе: /mnt/ext1/<путь>
        if let (Some(c), true) = (&conn, ok_db) {
            let split = |r: &str| r.rsplit_once('/').map(|(x, y)| (format!("/mnt/ext1/{x}"), y.to_string())).unwrap_or(("/mnt/ext1".into(), r.to_string()));
            let ((od, on), (nd, nn)) = (split(&m.from), split(&m.to));
            let old: Option<(i64, Option<i64>)> = c.query_row("SELECT f.id, d.storageid FROM files f JOIN folders d ON d.id = f.folder_id WHERE f.filename = ?1 AND (d.name = ?2 OR d.name = ?3)",
                [&on, &od, &format!("{od}/")], |r| Ok((r.get(0)?, r.get(1).ok()))).ok()
                .or_else(|| c.query_row("SELECT f.id, NULL FROM files f JOIN folders d ON d.id = f.folder_id WHERE f.filename = ?1 AND (d.name = ?2 OR d.name = ?3)",
                    [&on, &od, &format!("{od}/")], |r| Ok((r.get(0)?, None))).ok());
            if let Some((fid, store)) = old {
                let folder: Option<i64> = c.query_row("SELECT id FROM folders WHERE name = ?1 OR name = ?2", [&nd, &format!("{nd}/")], |r| r.get(0)).ok()
                    .or_else(|| { let r = if columns(c, "folders").iter().any(|x| x == "storageid") { c.execute("INSERT INTO folders(storageid, name) VALUES (?1, ?2)", rusqlite::params![store.unwrap_or(1), nd]) }
                        else { c.execute("INSERT INTO folders(name) VALUES (?1)", [&nd]) }; r.ok().map(|_| c.last_insert_rowid()) });
                if let Some(fo) = folder { if c.execute("UPDATE files SET folder_id = ?1, filename = ?2 WHERE id = ?3", rusqlite::params![fo, nn, fid]).unwrap_or(0) > 0 { d.db += 1 } }
            }
        }
        for st in &stores {
            let (pa, pb) = (st.join(format!("{}.png", m.from)), st.join(format!("{}.png", m.to)));
            if pa.is_file() {
                if let Some(dir) = pb.parent() { let _ = std::fs::create_dir_all(dir); }
                if std::fs::rename(&pa, &pb).is_ok() { d.covers += 1 }
            }
        }
    }
    // опустевшие прежние папки - убрать (только пустые)
    let mut dirs: Vec<String> = moves.iter().filter_map(|m| m.from.rsplit_once('/').map(|x| x.0.to_string())).collect();
    dirs.sort_by_key(|x| std::cmp::Reverse(x.matches('/').count())); dirs.dedup();
    for x in dirs { let mut p = root.join(&x); while p != root { if std::fs::remove_dir(&p).is_err() { break } p = p.parent().map(|q| q.to_path_buf()).unwrap_or(root.to_path_buf()) } }
    d
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn plans_and_moves_keeping_db() {
        let r = std::env::temp_dir().join(format!("pbtidy-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&r);
        let w = |p: &str| { let f = r.join(p); std::fs::create_dir_all(f.parent().unwrap()).unwrap(); std::fs::write(f, p).unwrap(); };
        for f in ["Books/a.epub", "Фантастика/Лем/Солярис.fb2", "b.pdf", "Книги/c.epub", "Manga/Ито/1.cbz", "x.cbz", "system/s.epub", "koreader/k.pdf", "Download/a.epub"] { w(f) }
        std::fs::create_dir_all(r.join("system/explorer-3")).unwrap();
        let c = Connection::open(r.join("system/explorer-3/explorer-3.db")).unwrap();
        c.execute_batch("CREATE TABLE folders(id INTEGER PRIMARY KEY, storageid INTEGER, name TEXT);
            CREATE TABLE files(id INTEGER PRIMARY KEY, storageid INTEGER, folder_id INTEGER, book_id INTEGER, filename TEXT);
            INSERT INTO folders VALUES (1,1,'/mnt/ext1/Фантастика/Лем');
            INSERT INTO files VALUES (7,1,1,42,'Солярис.fb2');").unwrap();
        drop(c);
        // «Не трогать»: папка другого приложения в план не попадает
        std::fs::create_dir_all(r.join("Polkio/books")).unwrap(); std::fs::write(r.join("Polkio/books/p.epub"), b"p").unwrap();
        let kept = plan(&r, "Книги", "Манга", "Комиксы", &["polkio/".to_string()]);
        assert!(kept.moves.iter().all(|m| !m.from.starts_with("Polkio")) && !kept.clash.iter().any(|c| c.starts_with("Polkio")));
        assert!(plan(&r, "Книги", "Манга", "Комиксы", &[]).moves.iter().any(|m| m.from == "Polkio/books/p.epub"));
        std::fs::remove_dir_all(r.join("Polkio")).unwrap();
        let p = plan(&r, "Книги", "Манга", "Комиксы", &[]);
        let to = |f: &str| p.moves.iter().find(|m| m.from == f).map(|m| m.to.clone());
        assert_eq!(to("Books/a.epub").as_deref(), Some("Книги/a.epub"));
        assert_eq!(to("Фантастика/Лем/Солярис.fb2").as_deref(), Some("Книги/Фантастика/Лем/Солярис.fb2"));
        assert_eq!(to("b.pdf").as_deref(), Some("Книги/b.pdf"));
        assert_eq!(to("Manga/Ито/1.cbz").as_deref(), Some("Манга/Ито/1.cbz"));
        assert_eq!(to("x.cbz").as_deref(), Some("Комиксы/x.cbz"));
        assert!(to("Книги/c.epub").is_none() && to("system/s.epub").is_none() && to("koreader/k.pdf").is_none());
        // Download/a.epub → Книги/a.epub занято (Books/a.epub) - остаётся на месте
        assert!(p.clash.contains(&"Download/a.epub".to_string()));
        let d = apply(&r, &p.moves);
        assert_eq!(d.moved, p.moves.len()); assert_eq!(d.db, 1);
        assert!(r.join("Книги/Фантастика/Лем/Солярис.fb2").exists() && !r.join("Фантастика").exists() && !r.join("Books").exists());
        let c = Connection::open(r.join("system/explorer-3/explorer-3.db")).unwrap();
        let (fid, name): (i64, String) = c.query_row("SELECT folder_id, filename FROM files WHERE book_id = 42", [], |x| Ok((x.get(0)?, x.get(1)?))).unwrap();
        let dn: String = c.query_row("SELECT name FROM folders WHERE id = ?1", [fid], |x| x.get(0)).unwrap();
        assert_eq!((dn.as_str(), name.as_str()), ("/mnt/ext1/Книги/Фантастика/Лем", "Солярис.fb2"));
        assert!(r.join("system/explorer-3/explorer-3.db.inkmaiden").exists());
        let _ = std::fs::remove_dir_all(&r);
    }
}
