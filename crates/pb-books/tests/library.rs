//! 1.20: библиотека - книга правится прямо в своей папке, оригинал один раз уходит в «Бэкапы»,
//! переименованная не оставляет копии со старым именем, подготовленное помнится.
use pb_books::{process, scan, Job};

#[test]
fn in_place_keeps_first_original_and_marks_done() {
    let tmp = std::env::temp_dir().join(format!("inkmaiden-lib-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let lib = tmp.join("Books"); let bak = tmp.join("bak");
    std::fs::create_dir_all(lib.join("Автор")).unwrap();
    let txt = "Глава 1\n\nПервый абзац текста книги.\n\nГлава 2\n\nВторой абзац.";
    std::fs::write(lib.join("Автор").join("Повесть.txt"), txt).unwrap();
    let s = scan::scan(&lib, true);
    let b = s.books.iter().find(|b| b.rel.ends_with("Повесть.txt")).unwrap().clone();
    assert!(scan::is_in_place(&b, &lib));
    assert!(!scan::is_done_in_place(&b, &lib, None));
    let job = Job { backup: Some(bak.clone()), in_place: true, ..Default::default() };
    let d = process(&b, &lib, &job).unwrap();
    // TXT стал FB2 на месте, старого TXT в библиотеке нет, он - в «Бэкапах»
    assert!(d.path.exists() && d.path.extension().unwrap() == "fb2");
    assert!(!b.path.exists());
    assert_eq!(std::fs::read_to_string(bak.join(&b.rel)).unwrap(), txt);
    // помнится как подготовленная - по новому имени
    let s2 = scan::scan(&lib, true);
    let b2 = s2.books.iter().find(|x| x.rel.ends_with("Повесть.fb2")).unwrap().clone();
    assert!(scan::is_done_in_place(&b2, &lib, None));
    // вторая правка: оригинал в «Бэкапах» не затирается
    let job2 = Job { backup: Some(bak.clone()), in_place: true, meta: pb_books::edit::MetaEdit { title: Some("Новое".into()), ..Default::default() }, ..Default::default() };
    process(&b2, &lib, &job2).unwrap();
    assert_eq!(std::fs::read_to_string(bak.join(&b.rel)).unwrap(), txt);
    assert!(bak.join(&b2.rel).exists());
    // книгу поменяли снаружи - снова «требует обработки»
    std::thread::sleep(std::time::Duration::from_millis(1100));
    let p = lib.join(&b2.rel); let mut data = std::fs::read(&p).unwrap(); data.extend_from_slice(b"\n"); std::fs::write(&p, data).unwrap();
    assert!(!scan::is_done_in_place(&b2, &lib, None));
    let _ = std::fs::remove_dir_all(&tmp);
}
