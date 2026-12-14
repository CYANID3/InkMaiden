//! Проверка конвертера на настоящих книгах: cargo run -p pb-books --example to_epub -- <книга> <выход.epub>
fn main() {
    let a: Vec<String> = std::env::args().collect();
    let p = std::path::Path::new(&a[1]);
    let fmt = pb_books::Format::of(&a[1]).expect("формат");
    let meta = pb_books::meta::path_meta(&p.file_name().unwrap().to_string_lossy());
    let opts = pb_books::fb2epub::Opts { source: p.file_name().unwrap().to_string_lossy().into(), ..Default::default() };
    let (b, r) = pb_books::fb2epub::convert(&std::fs::read(p).unwrap(), fmt, &meta, &opts, &|_, _| None).unwrap();
    std::fs::write(&a[2], b).unwrap();
    println!("{r:?}");
}
