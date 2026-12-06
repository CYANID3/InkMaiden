//! 1.20: библиотека в папке программы (InkMaiden\Books, Manga, Comics). Файлы сюда копируются
//! (перетаскиванием, кнопкой «Добавить» или из прежней папки) и дальше правятся прямо здесь.
use serde_json::{json, Value};
use std::path::{Path, PathBuf};

fn skip_dir(n: &str) -> bool {
    let l = n.to_lowercase();
    l.starts_with('.') || matches!(l.as_str(), "system" | "applications" | "koreader" | "_backup" | "$recycle.bin" | "system volume information")
}
fn ext_ok(p: &Path, exts: &[String]) -> bool {
    if exts.is_empty() { return true }
    let n = p.file_name().map(|n| n.to_string_lossy().to_lowercase()).unwrap_or_default();
    exts.iter().any(|e| n.ends_with(&format!(".{}", e.to_lowercase())))
}
#[derive(Default)]
struct Tally { copied: usize, same: usize, inside: usize, failed: Vec<String>, bytes: u64 }
fn copy_file(src: &Path, dst: &Path, t: &mut Tally) {
    if let (Ok(a), Ok(b)) = (std::fs::metadata(src), std::fs::metadata(dst)) { if a.len() == b.len() { t.same += 1; return } }
    // такое имя уже занято другим файлом - не затирать, а положить рядом с номером
    let mut d = dst.to_path_buf();
    if d.exists() {
        let stem = d.file_stem().map(|s| s.to_string_lossy().to_string()).unwrap_or_default();
        let ext = d.extension().map(|e| format!(".{}", e.to_string_lossy())).unwrap_or_default();
        for i in 2..1000 { let c = d.with_file_name(format!("{stem} ({i}){ext}")); if !c.exists() { d = c; break } }
    }
    let r = d.parent().map(std::fs::create_dir_all).unwrap_or(Ok(())).and_then(|_| std::fs::copy(src, &d));
    match r { Ok(n) => { t.copied += 1; t.bytes += n } Err(e) => t.failed.push(format!("{}: {e}", src.display())) }
}
fn copy_tree(src: &Path, dst: &Path, exts: &[String], t: &mut Tally) {
    let Ok(rd) = std::fs::read_dir(src) else { t.failed.push(src.display().to_string()); return };
    for e in rd.flatten() {
        let p = e.path(); let name = e.file_name();
        if p.is_dir() { if !skip_dir(&name.to_string_lossy()) { copy_tree(&p, &dst.join(&name), exts, t) } }
        else if ext_ok(&p, exts) { copy_file(&p, &dst.join(&name), t) }
    }
}

/// Скопировать в библиотеку: файлы - в её корень, папки - папкой (inner=true - содержимое папки прямо в корень).
/// Совпадающие по размеру файлы пропускаются, занятые имена получают « (2)». Оригиналы не трогаются.
#[tauri::command]
pub async fn library_add(paths: Vec<String>, dst: String, exts: Vec<String>, inner: Option<bool>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let dst = PathBuf::from(&dst);
        std::fs::create_dir_all(&dst).map_err(|e| format!("не создать {}: {e}", dst.display()))?;
        let mut t = Tally::default();
        for s in &paths {
            let p = PathBuf::from(s);
            let low = |x: &Path| x.to_string_lossy().replace('\\', "/").to_lowercase().trim_end_matches('/').to_string();
            // папка уже внутри библиотеки (или это сама библиотека) - копировать некуда, сказать об этом
            if low(&p) == low(&dst) || low(&p).starts_with(&format!("{}/", low(&dst))) { t.inside += 1; continue }
            if p.is_dir() {
                let to = if inner.unwrap_or(false) { dst.clone() } else { dst.join(p.file_name().unwrap_or_default()) };
                copy_tree(&p, &to, &exts, &mut t);
            } else if p.is_file() && ext_ok(&p, &exts) { copy_file(&p, &dst.join(p.file_name().unwrap_or_default()), &mut t) }
        }
        Ok(json!({ "copied": t.copied, "same": t.same, "inside": t.inside, "failed": t.failed, "bytes": t.bytes }))
    }).await.map_err(|e| e.to_string())?
}

/// Сколько подходящих файлов в папке (для вопроса «скопировать N книг?»)
#[tauri::command]
pub async fn library_count(path: String, exts: Vec<String>) -> Result<Value, String> {
    tauri::async_runtime::spawn_blocking(move || {
        fn walk(p: &Path, exts: &[String], n: &mut usize, b: &mut u64) {
            let Ok(rd) = std::fs::read_dir(p) else { return };
            for e in rd.flatten() { let q = e.path();
                if q.is_dir() { if !skip_dir(&e.file_name().to_string_lossy()) { walk(&q, exts, n, b) } }
                else if ext_ok(&q, exts) { *n += 1; *b += e.metadata().map(|m| m.len()).unwrap_or(0) } }
        }
        let (mut n, mut b) = (0, 0); walk(Path::new(&path), &exts, &mut n, &mut b);
        Ok(json!({ "count": n, "bytes": b }))
    }).await.map_err(|e| e.to_string())?
}
