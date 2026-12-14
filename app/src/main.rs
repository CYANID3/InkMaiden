//! InkMaiden - порядок в библиотеке и на читалке PocketBook. Здесь только связка: состояние и команды для окна.
//! Логика - в крейтах: pb-books (книги), pb-comics (комиксы), pb-image (страницы), pb-core (читалки, настройки).
//!
//! Всё хранится рядом с программой (если туда можно писать, иначе в %APPDATA%\InkMaiden):
//!   Config.json - общие настройки; Readers\PB743K3.json (+ .png) - читалки; PB743K3\Books|Comics|Manga|Wallpapers|Sleep_icons.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod img;
mod update;
mod books;
mod library;
mod layout;
mod convert;
mod dups;
mod backups;
mod comics;
mod desktop;
mod apps;
mod devices;
mod files;
mod fonts;
mod usb;
mod webview;

use pb_core::LockExt;
use pb_core::devices::{Device, Store, KINDS};
use pb_core::models::Models;
use pb_core::{jobs::Jobs, settings::Settings, Reader};
use serde_json::{json, Value};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// Команды, которые раньше шли в главном потоке, теперь идут в фоне (окно не подвисает), но по одной -
/// как и раньше: две записи в данные читалки не перемешаются
static SERIAL: Mutex<()> = Mutex::new(());
pub fn serial() -> std::sync::MutexGuard<'static, ()> { SERIAL.lock().unwrap_or_else(|e| e.into_inner()) }
use tauri::Manager;

pub struct App {
    pub models: Models,
    pub config: Settings,
    /// папка данных: рядом с программой или %APPDATA%\InkMaiden
    pub root: PathBuf,
    pub jobs: Jobs,
    pub comics: Mutex<comics::ComicsState>,
    pub books: Mutex<books::BooksState>,
    pub usb: Mutex<devices::UsbState>,
}

impl App {
    pub fn store(&self) -> Store { Store { dir: self.root.join(layout::SERVICE).join(layout::STORE) } }
    /// 1.21: папка читалки на компьютере - «Читалки\<имя>» (узнаётся по файлу-метке внутри, переименование читалки не теряет её)
    pub fn dev_dir(&self, id: &str) -> PathBuf {
        let name = if id == LOCAL { "Без читалки".to_string() } else { self.store().get(id).map(|d| d.name).unwrap_or_else(|| id.to_string()) };
        layout::dev_dir(&self.root, id, &name)
    }
    /// «Бэкапы\<имя читалки>»
    pub fn dev_backups(&self, id: &str) -> PathBuf {
        let d = self.dev_dir(id);
        self.root.join(layout::BACKUPS).join(d.file_name().unwrap_or_default())
    }
    /// Профиль сохранённой читалки (размер экрана, корпус, имитация e-ink); «Local» - профиль работы без читалки
    pub fn reader(&self, id: &str) -> Option<Reader> { if id == LOCAL { return Some(self.local_device().reader) } self.store().get(id).map(|d| d.reader) }
    /// модель для работы без читалки выбрана пользователем (иначе - Verse, только для просмотра)
    pub fn local_model(&self) -> Option<String> {
        self.config.get("local").get("model").and_then(|v| v.as_str()).map(String::from).filter(|c| self.models.get(c).is_some())
    }
    /// «Без читалки»: книги и комиксы работают и до первого подключения. Готовое - в папке Local рядом с программой
    /// (отдельно от папок читалок); при первом подключении его можно перенести к читалке (local_adopt).
    pub fn local_device(&self) -> Device {
        let chosen = self.local_model();
        let m = chosen.as_deref().and_then(|c| self.models.get(c)).or_else(|| self.models.get("629")).or_else(|| self.models.list.first()).expect("справочник моделей пуст");
        Device { id: LOCAL.into(), name: "Без читалки".into(), code: m.code.clone(), verified: false, remembered: 0, last_seen: 0,
            seen: Default::default(), reader: m.to_reader(LOCAL, "Без читалки"), paths: Default::default(), firmware: None,
            sleep: Default::default(), details: None, last_off: None }
    }
    pub fn device(&self, id: &str) -> Result<Device, String> { self.store().get(id).ok_or_else(|| "Такой читалки нет - подключите её, она сохранится сама.".into()) }
    /// Папка на компьютере для готового: своя у читалки → общая из настроек (paths.out) → PB743K3\Books рядом с программой
    pub fn pc_dir(&self, d: &Device, kind: &str) -> PathBuf {
        let general = self.config.get("paths").get("out").and_then(|o| o.get(kind)).and_then(|v| v.as_str()).map(String::from);
        d.paths.pc.get(kind).cloned().filter(|s| !s.trim().is_empty()).or(general.filter(|s| !s.trim().is_empty())).map(PathBuf::from)
            .unwrap_or_else(|| self.dev_dir(&d.id).join(KINDS.iter().find(|k| k.0 == kind).map(|k| k.1).unwrap_or(kind)))
    }
    /// Корень подключённой читалки
    pub fn connected_root(&self, id: &str) -> Option<PathBuf> {
        self.usb.locked().seen.iter().find(|s| s.mark.as_deref() == Some(id)).map(|s| PathBuf::from(&s.root))
    }
    pub fn behavior(&self, key: &str) -> bool { self.config.get("behavior").get(key).and_then(|v| v.as_bool()).unwrap_or(true) }
}

/// id профиля «Без читалки» (и имя его папки рядом с программой)
pub const LOCAL: &str = "Local";

/// папка рядом с программой
pub fn exe_dir() -> PathBuf { std::env::current_exe().ok().and_then(|p| p.parent().map(|p| p.to_path_buf())).unwrap_or_else(|| PathBuf::from(".")) }

fn writable(dir: &Path) -> bool {
    let t = dir.join(".inkmaiden-write-test");
    let ok = std::fs::write(&t, b"x").is_ok();
    let _ = std::fs::remove_file(t);
    ok
}

#[tauri::command(async)] // не в главном потоке: запись на диск не подвешивает окно
fn app_info(app: tauri::State<App>) -> Value {
    let lib = app.root.join(layout::LIBRARY);
    json!({
        "version": env!("CARGO_PKG_VERSION"),
        // 1.21: папки программы - окно берёт их отсюда, а не собирает само
        "lib": { "books": lib.join("Книги"), "manga": lib.join("Манга"), "comics": lib.join("Комиксы"), "fonts": lib.join("Шрифты"), "epub": crate::convert::epub_dir(&app) },
        "backups": app.root.join(layout::BACKUPS), "readersDir": app.root.join(layout::READERS), "service": app.root.join(layout::SERVICE),
        "models": app.models.list.iter().map(|m| json!({ "code": m.code, "name": m.name, "year": m.year, "display": m.display, "inches": m.inches,
            "width": m.width, "height": m.height, "color": m.color, "ppi": m.ppi(), "colorPpi": m.color_ppi, "body": m.body_mm })).collect::<Vec<_>>(),
        "modelsSource": app.models.source, "modelErrors": app.models.errors,
        "modes": pb_image::page::modes(),
        "templates": pb_comics::names::templates(),
        "config": app.config.all(),
        "root": app.root, "beside": app.root == exe_dir(),
        // первый запуск: Config.json рядом с программой не было; повреждённый файл отложен (путь) - настройки начаты заново
        "firstRun": app.config.first_run || app.config.broken.is_some(), "configBroken": app.config.broken,
    })
}

#[tauri::command(async)] // не в главном потоке: запись на диск не подвешивает окно
fn config_set(app: tauri::State<App>, key: String, value: Value) -> Result<(), String> { app.config.set(&key, value).map_err(|e| e.to_string()) }

/// Сбросить общие настройки (Config.json). Читалки и готовые файлы остаются.
#[tauri::command(async)] // не в главном потоке: запись на диск не подвешивает окно
fn config_reset(app: tauri::State<App>) -> Result<(), String> { app.config.reset().map_err(|e| e.to_string()) }

/// Удалить все файлы настроек: Config.json и папку Readers. Готовые файлы остаются.
#[tauri::command(async)] // не в главном потоке: запись на диск не подвешивает окно
fn config_delete_all(app: tauri::State<App>) -> Result<(), String> {
    app.config.reset().map_err(|e| e.to_string())?;
    app.store().forget_all().map_err(|e| e.to_string())?;
    devices::rescan(&app);
    Ok(())
}

/// окно создаётся скрытым и показывается, когда интерфейс нарисован: без белого прямоугольника при запуске
#[tauri::command]
fn window_ready(w: tauri::WebviewWindow) { let _ = w.show(); let _ = w.set_focus(); }

/// Защита от закрытия посреди записи. Окно сообщает «идёт запись» (app_busy), и тогда крестик не закрывает
/// программу сразу, а спрашивает. Второй крестик в течение 10 секунд закрывает без вопросов - на случай,
/// если окно почему-то не отвечает.
static BUSY: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
static ASKED: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
fn now_ms() -> u64 { std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0) }

#[tauri::command]
fn app_busy(on: bool) { BUSY.store(on, std::sync::atomic::Ordering::SeqCst) }

/// «Продолжить запись»: следующий крестик снова спросит
#[tauri::command]
fn app_close_keep() { ASKED.store(0, std::sync::atomic::Ordering::SeqCst) }

/// «Остановить и закрыть»: отменить фоновые задачи, дать им дописать текущий файл, выйти
#[tauri::command(async)]
fn app_exit(h: tauri::AppHandle) {
    let app = h.state::<App>();
    for id in app.jobs.active() { app.jobs.cancel(&id) }
    std::thread::sleep(std::time::Duration::from_millis(400));
    h.exit(0);
}

#[tauri::command]
fn job_cancel(app: tauri::State<App>, id: String) { app.jobs.cancel(&id) }

fn main() {
    webview::prepare();
    tauri::Builder::default()
        // картинки для окна (обложки, страницы комиксов) - байтами по ссылке, без base64
        .register_uri_scheme_protocol("inkimg", |_ctx, req| img::respond(req.uri().path()))
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|a| {
            update::cleanup(); // файл прежней версии после обновления
            let beside = exe_dir();
            let root = if writable(&beside) { beside } else {
                a.path().data_dir().map(|d| d.join("InkMaiden")).unwrap_or_else(|_| beside.join("InkMaiden-data"))
            };
            let _ = std::fs::create_dir_all(&root);
            // 1.21: новая структура папок - один раз переносит всё из прежней (Readers, PB743K3, Books…)
            let moved = layout::migrate(&root);
            let config = Settings::open(root.join(layout::SERVICE).join("Config.json"));
            layout::fix_config(&config, &root, &moved);
            // старые настройки комиксов из «Полки» - один раз
            if config.get("comics").is_null() {
                if let Some(old) = a.path().config_dir().ok().map(|d| d.join("kg.polka.pocketbook").join("settings.json")).filter(|p| p.exists()) {
                    if let Some(c) = std::fs::read_to_string(old).ok().and_then(|t| serde_json::from_str::<Value>(&t).ok()).and_then(|v| v.get("comics").cloned()) {
                        let _ = config.set("comics", c);
                    }
                }
            }
            let est = comics::load_cache(&root);
            a.manage(App {
                models: Models::load(Some(&exe_dir().join("models.json"))),
                config, root,
                jobs: Jobs::default(),
                comics: Mutex::new(comics::ComicsState { est, ..Default::default() }),
                books: Mutex::new(books::BooksState::default()),
                usb: Mutex::new(devices::UsbState::default()),
            });
            devices::watch(a.handle().clone());
            // клавиши браузера (F5 / Ctrl+R перезагружают окно - теряются правки, Ctrl+P печать, Ctrl+F поиск) - выключить,
            // в том числе внутри редакторов обоев и иконок. Копировать/вставить остаются
            #[cfg(windows)]
            if let Some(w) = a.get_webview_window("main") {
                let _ = w.with_webview(|wv| unsafe {
                    use webview2_com::Microsoft::Web::WebView2::Win32::ICoreWebView2Settings3;
                    use windows::core::Interface;
                    if let Ok(s) = wv.controller().CoreWebView2().and_then(|c| c.Settings()) {
                        if let Ok(s3) = s.cast::<ICoreWebView2Settings3>() { let _ = s3.SetAreBrowserAcceleratorKeysEnabled(false); }
                    }
                });
            }
            // запасной путь: если интерфейс почему-то не сообщил о готовности - окно всё равно появится
            let hw = a.handle().clone();
            std::thread::spawn(move || { std::thread::sleep(std::time::Duration::from_millis(2500)); if let Some(w) = hw.get_webview_window("main") { if !w.is_visible().unwrap_or(true) { let _ = w.show(); } } });
            Ok(())
        })
        .on_window_event(|w, e| {
            if let tauri::WindowEvent::CloseRequested { api, .. } = e {
                use std::sync::atomic::Ordering::SeqCst;
                let busy = BUSY.load(SeqCst) || w.state::<App>().jobs.active().iter().any(|j| j == "queue" || j == "run");
                if busy && now_ms().saturating_sub(ASKED.load(SeqCst)) > 10_000 {
                    api.prevent_close();
                    ASKED.store(now_ms(), SeqCst);
                    use tauri::Emitter;
                    let _ = w.emit("app://close-ask", ());
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            app_info, config_set, config_reset, config_delete_all, job_cancel, window_ready, app_busy, app_close_keep, app_exit,
            fonts::fonts_list, fonts::fonts_add, fonts::fonts_delete, fonts::fonts_bytes, fonts::fonts_reader_remove,
            devices::devices_state, devices::local_ready, devices::local_adopt, devices::device_update, devices::device_forget, devices::device_claim, devices::device_merge, devices::device_orphans, devices::device_rename, devices::device_diag_load, devices::devices_forget_all, devices::device_details, devices::diag_install, devices::diag_remove, devices::device_eject,
            files::read_image, books::books_cover_keep, books::books_file_info, books::books_file_parts, books::books_file_part, apps::apps_list, apps::apps_import, apps::apps_forget,
            files::works_save, files::works_list, files::works_load, files::works_delete,
            files::sleep_install, files::sleep_unpend, files::sleep_plan, files::sleep_path, files::sleep_backups, files::sleep_restore,
            files::queue_check, files::queue_sizes, update::update_check, update::update_install, update::update_done, files::queue_run, files::dir_has_files, files::ready_list, files::ready_remove, backups::backups_list, backups::backups_restore_book, backups::backups_forget_book, files::copy_files, files::open_folder, files::list_images,
            books::books_scan, books::books_process, books::books_done,
            desktop::desktop_read, desktop::desktop_apply, desktop::desktop_backups, desktop::desktop_restore, desktop::desktop_icon_save,
            books::books_cover, books::books_parts, books::books_part, books::books_render_part, books::books_check_part,
            comics::comics_scan, comics::comics_mode_opt, comics::comics_names, comics::comics_use, comics::comics_done, comics::comics_name_samples, comics::comics_preview, comics::comics_cover, convert::books_to_epub, convert::books_epub_find, dups::reader_dups, dups::reader_dups_remove, dups::library_dups, dups::library_dups_remove,
            library::library_add, library::library_count, fonts::fonts_coverage, files::reader_files, layout::layout_info, layout::backups_delete, devices::reader_tidy_plan, devices::reader_tidy_apply, comics::comics_mode_estimates,
            comics::comics_volume_estimate, comics::comics_estimate_all, comics::comics_run, comics::comics_compare,
        ])
        .run(tauri::generate_context!())
        .expect("ошибка запуска InkMaiden");
}
