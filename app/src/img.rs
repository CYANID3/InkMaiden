//! Картинки для окна без base64: байты лежат здесь, а в окно уходит короткая ссылка `inkimg://…/<номер>`.
//! Так данных на треть меньше и окну не нужно разбирать длинную строку. Содержимое по ссылке не меняется,
//! поэтому окно может держать её в своём кэше; здесь хранится не больше ~120 МБ (старые уходят первыми).
use std::borrow::Cow;
use std::collections::{HashMap, VecDeque};
use std::sync::Mutex;

const LIMIT: usize = 120 * 1024 * 1024;

#[derive(Default)]
struct Store { map: HashMap<u64, (Vec<u8>, &'static str)>, order: VecDeque<u64>, bytes: usize, next: u64 }
static STORE: Mutex<Option<Store>> = Mutex::new(None);

/// адрес протокола в окне: в Windows (WebView2) свои протоколы открываются как http://<имя>.localhost
pub const BASE: &str = if cfg!(windows) { "http://inkimg.localhost" } else { "inkimg://localhost" };

/// положить картинку и получить ссылку для <img src>
pub fn url(bytes: Vec<u8>, mime: &'static str) -> String {
    let mut g = STORE.lock().unwrap_or_else(|e| e.into_inner());
    let s = g.get_or_insert_with(Store::default);
    s.next += 1;
    let id = s.next;
    s.bytes += bytes.len();
    s.map.insert(id, (bytes, mime));
    s.order.push_back(id);
    while s.bytes > LIMIT && s.order.len() > 1 {
        if let Some(old) = s.order.pop_front() { if let Some((b, _)) = s.map.remove(&old) { s.bytes -= b.len() } }
    }
    format!("{BASE}/{id}")
}

/// ответ протокола: картинка по номеру из адреса или 404
pub fn respond(path: &str) -> tauri::http::Response<Cow<'static, [u8]>> {
    let id: u64 = path.trim_matches('/').parse().unwrap_or(0);
    let hit = STORE.lock().unwrap_or_else(|e| e.into_inner()).as_ref().and_then(|s| s.map.get(&id).cloned());
    let b = tauri::http::Response::builder().header("Access-Control-Allow-Origin", "*");
    match hit {
        Some((bytes, mime)) => b.status(200).header("Content-Type", mime).header("Cache-Control", "public, max-age=31536000, immutable")
            .body(Cow::Owned(bytes)).unwrap(),
        None => b.status(404).body(Cow::Borrowed(&[][..])).unwrap(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn stores_and_serves() {
        let u = url(vec![1, 2, 3], "image/jpeg");
        let r = respond(u.rsplit('/').next().unwrap());
        assert_eq!(r.status(), 200);
        assert_eq!(r.body().as_ref(), &[1, 2, 3]);
        assert_eq!(respond("999999999").status(), 404);
    }
}
