//! 1.23: «Сделать EPUB» - копия книги в EPUB для другой читалки. Оригинал не меняется.
//! Куда: папка «Для другой читалки» в библиотеке программы (своя - «Настройки» → «Папки») или рядом с книгой.
//! Своя прежняя копия этой же книги заменяется; чужой файл с тем же именем не трогается - новая копия «… (2).epub».
use crate::App;
use base64::Engine;
use pb_books::fb2epub::{convert, FontFile, Opts};
use serde::Deserialize;
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use tauri::{AppHandle, Manager};

/// папка EPUB-копий: своя из «Настроек» (paths.out.epub) или «Библиотека\Для другой читалки»
pub fn epub_dir(app: &App) -> PathBuf {
    app.config.get("paths").get("out").and_then(|o| o.get("epub")).and_then(|v| v.as_str()).map(str::trim).filter(|s| !s.is_empty())
        .map(PathBuf::from).unwrap_or_else(|| app.root.join(crate::layout::LIBRARY).join(crate::layout::EPUB))
}

#[derive(Deserialize)]
pub struct FontArg { pub path: String, pub style: String }

#[derive(Deserialize)]
pub struct EpubArgs {
    pub index: usize,
    /// true - рядом с книгой; false - в папку EPUB-копий
    #[serde(default)]
    pub beside: bool,
    /// имя файла без «.epub»: «Автор - Название»
    pub name: String,
    /// нарисованная обложка (JPEG, base64) - только если у книги нет своей
    #[serde(default)]
    pub cover: Option<String>,
    #[serde(default)]
    pub font_family: String,
    #[serde(default)]
    pub fonts: Vec<FontArg>,
}

/// Одна книга → EPUB. Ответ: путь, размер, сколько глав, сносок, картинок, есть ли обложка, что проверить.
#[tauri::command]
pub async fn books_to_epub(h: AppHandle, args: EpubArgs) -> Result<Value, String> {
    let (book, dir) = {
        let app = h.state::<App>();
        use pb_core::LockExt;
        let b = app.books.locked().scan.as_ref().and_then(|s| s.books.get(args.index)).cloned().ok_or("Нет такой книги.")?;
        let d = if args.beside { b.path.parent().map(Path::to_path_buf).ok_or("Нет папки книги")? } else { epub_dir(&app) };
        (b, d)
    };
    if !pb_books::fb2epub::can(book.format) { return Err(format!("{} в EPUB не переводится", book.format.label())) }
    let name = args.name.trim().trim_end_matches(".epub").to_string();
    if name.is_empty() || !pb_books::scan::safe_name(&format!("{name}.epub")) { return Err(format!("Неподходящее имя файла: {name}")) }
    let cover = match args.cover { Some(c) => Some(base64::engine::general_purpose::STANDARD.decode(c).map_err(|e| e.to_string())?), None => None };
    tauri::async_runtime::spawn_blocking(move || {
        let _serial = crate::serial();
        let mut warn = vec![];
        // шрифт: только TTF/OTF; если файл шрифта запрещает встраивание - без шрифта, с пометкой
        let mut font = vec![];
        for f in &args.fonts {
            let Ok(d) = std::fs::read(&f.path) else { warn.push(format!("шрифт не прочитался: {}", f.path)); continue };
            let i = pb_core::fonts::analyze(&d);
            if i.kind != "ttf" && i.kind != "otf" { continue }
            if !pb_core::fonts::embeddable(&d) { warn.push(format!("шрифт «{}» запрещает встраивание - книга без него", args.font_family)); font.clear(); break }
            font.push(FontFile { style: f.style.clone(), data: d, ext: i.kind.clone() });
        }
        let source = book.path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let opts = Opts { cover, font_family: if font.is_empty() { String::new() } else { args.font_family.clone() }, font, source: source.clone() };
        let src = std::fs::read(&book.path).map_err(|e| format!("Книга не читается: {e}"))?;
        let (data, mut rep) = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| convert(&src, book.format, &book.meta, &opts, &pb_image::book::fit_image)))
            .unwrap_or_else(|_| Err("не удалось сделать EPUB (внутренняя ошибка)".into()))?;
        rep.warnings.extend(warn);
        std::fs::create_dir_all(&dir).map_err(|e| format!("Не создать папку {}: {e}", dir.display()))?;
        let (dst, replaced) = pb_books::fb2epub::target(&dir, &name, &source);
        pb_core::files::write_checked(&dst, &data)?;
        Ok(json!({ "path": dst, "name": dst.file_name().map(|n| n.to_string_lossy().to_string()), "bytes": data.len(), "replaced": replaced,
            "chapters": rep.chapters, "notes": rep.notes, "images": rep.images, "cover": rep.cover, "warnings": rep.warnings }))
    }).await.map_err(|e| e.to_string())?
}

/// Есть ли уже EPUB-копия книги: ищется по пометке «сделано из <имя файла>» в папке копий (и рядом с книгой)
#[tauri::command]
pub async fn books_epub_find(h: AppHandle, index: usize, name: String) -> Result<Value, String> {
    let (book, dir) = {
        let app = h.state::<App>();
        use pb_core::LockExt;
        let b = app.books.locked().scan.as_ref().and_then(|s| s.books.get(index)).cloned().ok_or("Нет такой книги.")?;
        (b, epub_dir(&app))
    };
    tauri::async_runtime::spawn_blocking(move || {
        let source = book.path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        let name = name.trim().trim_end_matches(".epub").to_string();
        for d in [Some(dir), book.path.parent().map(Path::to_path_buf)].into_iter().flatten() {
            for k in 1..6 {
                let p = d.join(if k == 1 { format!("{name}.epub") } else { format!("{name} ({k}).epub") });
                let Ok(data) = std::fs::read(&p) else { if k == 1 { continue } else { break } };
                if pb_books::meta::read(&data, pb_books::Format::Epub).map(|m| m.source.eq_ignore_ascii_case(&source)).unwrap_or(false) {
                    let at = std::fs::metadata(&p).and_then(|m| m.modified()).ok().and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok()).map(|d| d.as_secs()).unwrap_or(0);
                    return Ok(json!({ "path": p, "name": p.file_name().map(|n| n.to_string_lossy().to_string()), "bytes": data.len(), "at": at }))
                }
            }
        }
        Ok(Value::Null)
    }).await.map_err(|e| e.to_string())?
}
