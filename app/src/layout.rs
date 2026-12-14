//! 1.21: структура папки программы - общее в pb-core::layout; здесь - команды окна.
pub use pb_core::layout::*;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

fn size_of(p: &Path, depth: u32) -> (u64, u64) {
    let Ok(rd) = std::fs::read_dir(p) else { return (0, 0) };
    let mut t = (0u64, 0u64);
    for e in rd.flatten() {
        let Ok(ft) = e.file_type() else { continue };
        if ft.is_dir() { if depth < 12 { let s = size_of(&e.path(), depth + 1); t.0 += s.0; t.1 += s.1 } }
        else if e.file_name() != MARK { t.0 += 1; t.1 += e.metadata().map(|m| m.len()).unwrap_or(0) }
    }
    t
}
fn desc(top: &str, name: &str) -> &'static str {
    match (top, name) {
        (LIBRARY, "") => "ваши книги, манга, комиксы и шрифты - программа правит их здесь",
        (LIBRARY, "Книги") => "книги: правятся здесь и уходят на читалку", (LIBRARY, "Манга") => "манга: сжимается здесь",
        (LIBRARY, "Комиксы") => "комиксы: сжимаются здесь", (LIBRARY, "Шрифты") => "свои шрифты и шрифты с читалки", (LIBRARY, EPUB) => "EPUB-копии книг для другой читалки",
        (READERS, "") => "у каждой читалки своя папка: то, что сделано под её экран",
        (BACKUPS, "") => "копии на всякий случай - можно удалить в «Настройки» → «Для опытных»",
        (BACKUPS, "Библиотека") => "самые первые оригиналы файлов библиотеки", (BACKUPS, "Старое готовое") => "копии из прежней папки «Готовое» (до 1.20)",
        (SERVICE, "") => "настройки и данные программы - руками не трогать",
        (SERVICE, "Config.json") => "общие настройки", (SERVICE, STORE) => "записи сохранённых читалок (JSON и фото)",
        (SERVICE, "Кэш") => "временные данные, можно удалить", (SERVICE, "Приложения") => "приложения для рабочего стола читалки",
        (_, "Заставки") => "заставки под экран этой читалки и «Мои работы»", (_, "Иконки сна") => "иконки сна под эту читалку",
        (_, "Рабочий стол") => "копия рабочего стола читалки", (_, "Обложки") => "свои картинки обложек", (_, "Проверка читалки") => "отчёты о читалке",
        (_, "Прочее") => "прочие файлы", _ => "",
    }
}
/// 1.21: настоящая структура папки программы - для «Настройки» → «Для опытных» (до трёх уровней, с размерами)
#[tauri::command(async)]
pub fn layout_info(app: tauri::State<crate::App>) -> Value {
    let root = &app.root;
    fn node(p: &Path, top: &str, name: &str, depth: u32) -> Value {
        let (files, bytes) = if p.is_dir() { size_of(p, 0) } else { (1, std::fs::metadata(p).map(|m| m.len()).unwrap_or(0)) };
        let kids: Vec<Value> = if p.is_dir() && depth < 2 { let mut v: Vec<_> = std::fs::read_dir(p).map(|rd| rd.flatten().filter(|e| e.file_name() != MARK).collect()).unwrap_or_default();
            v.sort_by_key(|e| (!e.path().is_dir(), e.file_name().to_string_lossy().to_lowercase()));
            v.iter().map(|e| { let n = e.file_name().to_string_lossy().to_string(); node(&e.path(), top, &n, depth + 1) }).collect() } else { vec![] };
        let mark = std::fs::read_to_string(p.join(MARK)).ok().map(|s| s.trim().to_string());
        json!({ "name": name, "path": p, "dir": p.is_dir(), "desc": desc(top, if depth == 0 { "" } else { name }), "files": files, "bytes": bytes, "kids": kids, "device": mark })
    }
    let mut items = vec![];
    for top in [LIBRARY, READERS, BACKUPS, SERVICE] { items.push(node(&root.join(top), top, top, 0)); }
    // что лежит в корне сверх этого (старое, своё)
    let known = [LIBRARY, READERS, BACKUPS, SERVICE];
    let extra: Vec<Value> = std::fs::read_dir(root).map(|rd| rd.flatten().filter(|e| e.path().is_dir() && !known.contains(&e.file_name().to_string_lossy().as_ref()))
        .map(|e| json!({ "name": e.file_name().to_string_lossy(), "path": e.path() })).collect()).unwrap_or_default();
    json!({ "root": root, "items": items, "extra": extra })
}
/// Удалить бэкапы (в корзину Windows): только папки и файлы внутри «Бэкапы»
#[tauri::command(async)]
pub fn backups_delete(app: tauri::State<crate::App>, paths: Vec<String>) -> Result<usize, String> {
    let base = app.root.join(BACKUPS);
    let ok: Vec<PathBuf> = paths.iter().map(PathBuf::from).filter(|p| p.starts_with(&base) && p != &base && p.exists()
        && !p.components().any(|c| matches!(c, std::path::Component::ParentDir))).collect();
    if ok.is_empty() { return Err("Нечего удалять.".into()) }
    crate::files::to_trash(ok)
}
