//! 1.22: команды «Повторы»: на читалке (сведения из её базы, папки «Не трогать») и в библиотеке на компьютере.
//! Убрать лишнее: с читалки - сначала копия в «Бэкапы\<читалка>\Повторы», потом удалить и убрать запись из базы;
//! на компьютере - в корзину.

use crate::App;
use pb_core::devices::is_kept;
use pb_core::dups::{find, Item, Report};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

const BOOKS: [&str; 12] = ["epub", "fb2", "fb3", "txt", "mobi", "azw3", "pdf", "djvu", "rtf", "doc", "docx", "zip"];
const ARCH: [&str; 6] = ["cbz", "cbr", "rar", "cb7", "7z", "zip"];
const HOME: [&str; 6] = ["книги", "манга", "комиксы", "books", "manga", "comics"];

fn format_of(name: &str) -> String {
    let l = name.to_lowercase();
    if l.ends_with(".fb2.zip") { return "fb2.zip".into() }
    l.rsplit_once('.').map(|(_, e)| e.to_string()).unwrap_or_default()
}
fn stem(name: &str) -> String {
    let n = name.rsplit('/').next().unwrap_or(name);
    let l = n.to_lowercase();
    let cut = if l.ends_with(".fb2.zip") { n.len() - 8 } else { n.rfind('.').unwrap_or(n.len()) };
    n[..cut].to_string()
}
/// «Автор - Название» в имени файла → (автор, название); иначе (пусто, имя)
fn from_name(name: &str) -> (String, String) {
    let s = stem(name);
    for sep in [" — ", " - ", " – "] { if let Some((a, t)) = s.split_once(sep) { return (a.trim().into(), t.trim().into()) } }
    (String::new(), s)
}

/// Повторы на читалке
#[tauri::command]
pub async fn reader_dups(app: tauri::State<'_, App>, id: String) -> Result<Report, String> {
    let root = app.connected_root(&id).ok_or("Читалка не подключена.")?;
    let keep = app.device(&id).map(|d| d.paths.keep).unwrap_or_default();
    tauri::async_runtime::spawn_blocking(move || {
        let exts: Vec<String> = BOOKS.iter().chain(ARCH.iter()).map(|s| s.to_string()).collect();
        let info = pb_core::library::infos(&root);
        let items: Vec<Item> = crate::files::reader_walk(&root, &exts).into_iter().map(|(rel, size, _)| {
            let format = format_of(&rel);
            let inf = info.get(&rel.to_lowercase());
            let (fa, ft) = from_name(&rel);
            let arch = ARCH.contains(&format.as_str());
            let title = inf.map(|i| i.title.trim().to_string()).filter(|t| !t.is_empty() && !arch).unwrap_or(ft);
            let author = inf.map(|i| i.author.trim().to_string()).filter(|a| !a.is_empty() && !arch).unwrap_or(fa);
            let top = rel.split('/').next().unwrap_or("").to_lowercase();
            Item { path: root.join(&rel), size, cover: inf.map(|i| i.cover).unwrap_or(false), progress: inf.and_then(|i| i.progress),
                kept: is_kept(&rel, &keep), home: rel.contains('/') && HOME.contains(&top.as_str()), rel, format, author, title, copy_of: None }
        }).collect();
        Ok(find(items))
    }).await.map_err(|e| e.to_string())?
}

/// Убрать лишнее с читалки: копия в «Бэкапы\<читалка>\Повторы\<путь>», потом удалить; запись - из базы читалки.
#[tauri::command(async)]
pub fn reader_dups_remove(app: tauri::State<App>, id: String, rels: Vec<String>) -> Result<Value, String> {
    let _serial = crate::serial();
    if !app.jobs.active().is_empty() { return Err("Дождитесь окончания текущей операции.".into()) }
    let root = app.connected_root(&id).ok_or("Читалка не подключена.")?;
    let keep = app.device(&id).map(|d| d.paths.keep).unwrap_or_default();
    let bak = app.dev_backups(&id).join("Повторы");
    let (mut done, mut fail) = (vec![], vec![]);
    for rel in rels {
        let rel = rel.replace('\\', "/");
        if is_kept(&rel, &keep) || rel.contains("..") { fail.push(json!({ "rel": rel, "error": "папка «Не трогать»" })); continue }
        let src = root.join(&rel);
        if !src.is_file() { fail.push(json!({ "rel": rel, "error": "файла уже нет" })); continue }
        let dst = bak.join(&rel);
        let r = dst.parent().map(std::fs::create_dir_all).unwrap_or(Ok(()))
            .and_then(|_| std::fs::copy(&src, &dst))
            .and_then(|n| if n == std::fs::metadata(&src)?.len() { Ok(()) } else { Err(std::io::Error::other("копия неполная")) })
            .and_then(|_| std::fs::remove_file(&src));
        match r { Ok(()) => done.push(rel), Err(e) => fail.push(json!({ "rel": rel, "error": e.to_string() })) }
    }
    let db = pb_core::library::forget(&root, &done);
    // опустевшие папки (кроме корня и «Не трогать») убираем
    for rel in &done { let mut p = root.join(rel); while let Some(d) = p.parent().map(Path::to_path_buf) { if d == root || is_kept(&d.strip_prefix(&root).unwrap_or(&d).to_string_lossy(), &keep) || std::fs::remove_dir(&d).is_err() { break } p = d; } }
    Ok(json!({ "removed": done.len(), "failed": fail, "db": db, "backup": bak }))
}

/// Повторы в библиотеке на компьютере: kind = books | comics, root - папка библиотеки
#[tauri::command]
pub async fn library_dups(app: tauri::State<'_, App>, kind: String, root: String) -> Result<Report, String> {
    use pb_core::LockExt;
    // книги уже прочитаны «Книгами» - берём оттуда, второй раз библиотеку не читаем
    let cached = if kind == "books" { app.books.locked().scan.as_ref().filter(|s| s.root.as_path() == Path::new(&root)).map(|s| s.books.clone()) } else { None };
    tauri::async_runtime::spawn_blocking(move || {
        let r = PathBuf::from(&root);
        if !r.is_dir() { return Ok(Report::default()) }
        let items: Vec<Item> = if kind == "books" {
            cached.unwrap_or_else(|| pb_books::scan::scan(&r, true).books).into_iter().filter(|b| b.error.is_none()).map(|b| Item {
                format: format_of(&b.rel), author: b.meta.author.clone(), title: b.meta.title.clone(), cover: b.meta.has_cover,
                copy_of: Some(b.meta.source.clone()).filter(|s| !s.is_empty()), home: true, size: b.size, rel: b.rel, path: b.path, ..Default::default() }).collect()
        } else {
            let exts: Vec<String> = ARCH.iter().chain(["pdf"].iter()).map(|s| s.to_string()).collect();
            crate::files::reader_walk(&r, &exts).into_iter().map(|(rel, size, _)| Item {
                format: format_of(&rel), title: stem(&rel), home: true, size, path: r.join(&rel), rel, ..Default::default() }).collect()
        };
        Ok(find(items))
    }).await.map_err(|e| e.to_string())?
}

/// Убрать лишнее из библиотеки на компьютере - в корзину (только внутри папки библиотеки)
#[tauri::command(async)]
pub fn library_dups_remove(root: String, rels: Vec<String>) -> Result<usize, String> {
    let _serial = crate::serial();
    let r = PathBuf::from(&root);
    let files: Vec<PathBuf> = rels.iter().filter(|x| !x.contains("..")).map(|x| r.join(x)).filter(|p| p.is_file()).collect();
    crate::files::to_trash(files)
}
