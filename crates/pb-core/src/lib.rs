//! Общее для всех разделов InkMaiden: справочник моделей, устройства, профили читалок, настройки, папки, фоновые задачи, мелочи.
//! Разделы (комиксы, книги, …) - отдельные крейты, которые используют только это ядро.

pub mod details;
pub mod desktop;
pub mod diag;
pub mod files;
pub mod fonts;
pub mod folders;
pub mod devices;
pub mod jobs;
pub mod library;
pub mod models;
pub mod readers;
pub mod settings;
pub mod layout;
pub mod tidy;
pub mod dups;
pub mod util;

pub use readers::{Reader, Readers};

/// Замок без «отравления»: если в другом потоке случилась паника, данные всё равно доступны,
/// а не роняют каждую следующую команду (раньше - `lock().unwrap()` по всей программе)
pub trait LockExt<T> { fn locked(&self) -> std::sync::MutexGuard<'_, T>; }
impl<T> LockExt<T> for std::sync::Mutex<T> {
    fn locked(&self) -> std::sync::MutexGuard<'_, T> { self.lock().unwrap_or_else(|e| e.into_inner()) }
}
