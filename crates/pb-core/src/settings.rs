//! Настройки: один JSON-файл (Config.json рядом с программой), у каждого раздела свой ключ ("comics", "books", "paths", …).

use serde_json::{Map, Value};
use std::path::PathBuf;
use std::sync::Mutex;

pub struct Settings {
    path: PathBuf,
    data: Mutex<Map<String, Value>>,
    /// файла настроек при запуске не было - первый запуск
    pub first_run: bool,
    /// файл был повреждён: куда он отложен (не удаляется - вдруг пригодится)
    pub broken: Option<PathBuf>,
}

fn parse(t: &str) -> Option<Map<String, Value>> { serde_json::from_str::<Value>(t).ok().and_then(|v| v.as_object().cloned()) }

impl Settings {
    /// Открыть Config.json. Нет файла - первый запуск (пустые настройки). Файл не читается как JSON - он переименовывается
    /// в Config.broken-<время>.json, программа запускается с пустыми настройками. Запись оборвалась (есть только .tmp) -
    /// берётся .tmp.
    pub fn open(path: PathBuf) -> Settings {
        let tmp = path.with_extension("json.tmp");
        let (data, first_run, broken) = match std::fs::read(&path) {
            Ok(bytes) => match parse(&String::from_utf8_lossy(&bytes)) {
                Some(m) => (m, false, None),
                None => {
                    let to = path.with_file_name(format!("Config.broken-{}.json", crate::devices::now()));
                    let moved = std::fs::rename(&path, &to).is_ok();
                    (Map::new(), false, Some(if moved { to } else { path.clone() }))
                }
            },
            Err(_) => match std::fs::read_to_string(&tmp).ok().and_then(|t| parse(&t)) {
                Some(m) => { let _ = std::fs::rename(&tmp, &path); (m, false, None) }
                None => (Map::new(), true, None),
            },
        };
        Settings { data: Mutex::new(data), path, first_run, broken }
    }
    pub fn get(&self, key: &str) -> Value { self.data.lock().unwrap().get(key).cloned().unwrap_or(Value::Null) }
    pub fn all(&self) -> Value { Value::Object(self.data.lock().unwrap().clone()) }
    pub fn set(&self, key: &str, v: Value) -> std::io::Result<()> {
        let mut d = self.data.lock().unwrap();
        d.insert(key.to_string(), v);
        self.write(&d)
    }
    fn write(&self, d: &Map<String, Value>) -> std::io::Result<()> {
        let path = self.path();
        if let Some(p) = path.parent() { std::fs::create_dir_all(p)?; }
        let tmp = path.with_extension("json.tmp");
        std::fs::write(&tmp, serde_json::to_string_pretty(&Value::Object(d.clone())).unwrap())?;
        std::fs::rename(tmp, &path)
    }
    pub fn path(&self) -> PathBuf { self.path.clone() }
    /// Сбросить всё: файл удаляется, программа работает с настройками по умолчанию.
    pub fn reset(&self) -> std::io::Result<()> {
        self.data.lock().unwrap().clear();
        let p = self.path();
        if p.exists() { std::fs::remove_file(p)?; }
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn set_reset() {
        let dir = std::env::temp_dir().join(format!("pbset-{}", std::process::id()));
        let a = dir.join("a/Config.json");
        let s = Settings::open(a.clone());
        s.set("theme", serde_json::json!("dark")).unwrap();
        assert!(a.exists());
        assert_eq!(Settings::open(a.clone()).get("theme"), "dark");
        s.reset().unwrap();
        assert!(!a.exists() && s.get("theme").is_null());
        let _ = std::fs::remove_dir_all(dir);
    }
    /// нет файла - первый запуск; повреждённый - откладывается, не перезаписывается; оборванная запись - берётся .tmp
    #[test]
    fn first_run_broken_and_tmp() {
        let dir = std::env::temp_dir().join(format!("pbset2-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let a = dir.join("Config.json");
        let s = Settings::open(a.clone());
        assert!(s.first_run && s.broken.is_none());
        s.set("welcomed", serde_json::json!(true)).unwrap();
        assert!(!Settings::open(a.clone()).first_run);
        std::fs::write(&a, "{ broken").unwrap();
        let s = Settings::open(a.clone());
        assert!(!s.first_run && s.get("welcomed").is_null());
        let b = s.broken.clone().unwrap();
        assert!(b.exists() && std::fs::read_to_string(&b).unwrap() == "{ broken", "повреждённый файл отложен как есть");
        assert!(!a.exists());
        std::fs::write(dir.join("Config.json.tmp"), r#"{"theme":"light"}"#).unwrap();
        let s = Settings::open(a.clone());
        assert_eq!(s.get("theme"), "light");
        assert!(a.exists() && !s.first_run);
        let _ = std::fs::remove_dir_all(dir);
    }
}
