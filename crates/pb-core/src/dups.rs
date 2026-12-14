//! 1.22: повторы книг и томов - на читалке и в библиотеке на компьютере.
//! Три вида: «same» - точные копии (одинаковое содержимое), «format» - та же книга в разных форматах,
//! «similar» - те же автор и название, но разные файлы (другое издание, перевод): только показываем, ничего не отмечаем.
//! Что оставить по умолчанию: читаемую на читалке → с обложкой → лучший формат → в своей папке → побольше.
//! Файлы из папок «Не трогать» (kept) видны в группах, но никогда не отмечаются лишними.

use serde::Serialize;
use std::collections::HashMap;
use std::io::Read;
use std::path::PathBuf;

#[derive(Clone, Debug, Default, Serialize)]
pub struct Item {
    pub rel: String,
    #[serde(skip)]
    pub path: PathBuf,
    pub size: u64,
    pub format: String,
    pub author: String,
    pub title: String,
    pub cover: bool,
    /// прочитано, % (None - книгу не открывали)
    pub progress: Option<u32>,
    /// в папке «Не трогать» - не убирается
    pub kept: bool,
    /// лежит в своей папке (Книги / Манга / Комиксы или папка библиотеки)
    pub home: bool,
    /// 1.23: EPUB-копия, которую сделала программа, - имя исходного файла; пара «оригинал + копия» - не повтор
    #[serde(skip)]
    pub copy_of: Option<String>,
}

#[derive(Clone, Debug, Serialize)]
pub struct Group {
    pub kind: &'static str,
    pub title: String,
    pub author: String,
    pub items: Vec<Item>,
    /// индекс в items: что оставить
    pub keep: usize,
    /// индексы в items: отмечено лишним (у «similar» пусто)
    pub extra: Vec<usize>,
    pub bytes: u64,
}

#[derive(Clone, Debug, Default, Serialize)]
pub struct Report { pub groups: Vec<Group>, pub files: usize, pub extra: usize, pub bytes: u64 }

const ARCH: [&str; 6] = ["cbz", "cbr", "zip", "rar", "cb7", "7z"];

/// для сравнения: нижний регистр, «ё» = «е», без скобок с пояснениями, только буквы и цифры
pub fn norm(s: &str) -> String {
    let mut out = String::new(); let mut depth = 0;
    for c in s.to_lowercase().chars() {
        match c {
            '(' | '[' | '{' => depth += 1,
            ')' | ']' | '}' => depth = (depth - 1).max(0),
            _ if depth > 0 => {}
            'ё' => out.push('е'),
            c if c.is_alphanumeric() => out.push(c),
            _ => out.push(' '),
        }
    }
    out.split_whitespace().collect::<Vec<_>>().join(" ")
}
/// автор без порядка слов: «Лем Станислав» = «Станислав Лем»; только первый автор
fn author_key(a: &str) -> String {
    let first = a.split([',', ';', '&']).next().unwrap_or("");
    let mut w: Vec<String> = norm(first).split(' ').filter(|x| x.chars().count() > 1).map(String::from).collect();
    w.sort(); w.join(" ")
}
fn fmt_rank(f: &str) -> u8 {
    match f { "epub" | "fb2" | "cbz" => 0, "fb2.zip" | "fb3" | "cbr" | "zip" => 1, "mobi" | "azw3" | "pdf" | "djvu" | "rar" | "cb7" | "7z" => 2, _ => 3 }
}
/// отпечаток содержимого (FNV-1a 64) - читаем только файлы, у которых есть ровесник по размеру
fn digest(p: &std::path::Path) -> Option<u64> {
    let mut f = std::fs::File::open(p).ok()?;
    let mut h: u64 = 0xcbf29ce484222325; let mut buf = vec![0u8; 1 << 16];
    loop {
        let n = f.read(&mut buf).ok()?; if n == 0 { break }
        for b in &buf[..n] { h ^= *b as u64; h = h.wrapping_mul(0x100000001b3); }
    }
    Some(h)
}
fn find_root(p: &mut [usize], i: usize) -> usize { let mut i = i; while p[i] != i { p[i] = p[p[i]]; i = p[i]; } i }

/// одна - EPUB-копия другой, сделанная программой («Сделать EPUB»)
fn copy_pair(a: &Item, b: &Item) -> bool {
    let name = |r: &str| r.rsplit(['/', '\\']).next().unwrap_or(r).to_lowercase();
    a.copy_of.as_deref().is_some_and(|s| s.to_lowercase() == name(&b.rel)) || b.copy_of.as_deref().is_some_and(|s| s.to_lowercase() == name(&a.rel))
}

pub fn find(items: Vec<Item>) -> Report {
    let n = items.len();
    let mut par: Vec<usize> = (0..n).collect();
    let join = |p: &mut Vec<usize>, a: usize, b: usize| { let (x, y) = (find_root(p, a), find_root(p, b)); if x != y { p[y] = x } };
    // 1. одинаковое содержимое: сначала по размеру, потом отпечаток
    let mut by_size: HashMap<u64, Vec<usize>> = HashMap::new();
    for (i, it) in items.iter().enumerate() { if it.size > 0 { by_size.entry(it.size).or_default().push(i) } }
    let mut hash: Vec<Option<u64>> = vec![None; n];
    for v in by_size.values().filter(|v| v.len() > 1) {
        let mut seen: HashMap<u64, usize> = HashMap::new();
        for &i in v {
            hash[i] = digest(&items[i].path);
            if let Some(h) = hash[i] { if let Some(&j) = seen.get(&h) { join(&mut par, j, i) } else { seen.insert(h, i); } }
        }
    }
    // 2. та же книга: автор + название (у томов без автора - название из имени файла)
    let mut by_key: HashMap<String, usize> = HashMap::new();
    for (i, it) in items.iter().enumerate() {
        let t = norm(&it.title); if t.is_empty() { continue }
        let a = author_key(&it.author);
        let arch = ARCH.contains(&it.format.as_str());
        if a.is_empty() && !arch && t.chars().count() < 12 { continue } // короткое название без автора - не повод сравнивать
        let key = format!("{a}|{t}");
        if let Some(&j) = by_key.get(&key) { if !copy_pair(&items[i], &items[j]) { join(&mut par, j, i) } } else { by_key.insert(key, i); }
    }
    // 3. группы
    let mut groups: HashMap<usize, Vec<usize>> = HashMap::new();
    for i in 0..n { let r = find_root(&mut par, i); groups.entry(r).or_default().push(i) }
    let mut rep = Report::default();
    let mut list: Vec<Vec<usize>> = groups.into_values().filter(|g| g.len() > 1).collect();
    list.sort_by_key(|g| norm(&items[g[0]].title));
    for g in list {
        let same_all = g.iter().all(|&i| hash[i].is_some() && hash[i] == hash[g[0]] && items[i].size == items[g[0]].size);
        let mut fmts: HashMap<&str, Vec<usize>> = HashMap::new();
        for &i in &g { fmts.entry(items[i].format.as_str()).or_default().push(i) }
        let fmt_clean = fmts.len() > 1 && fmts.values().all(|v| v.iter().all(|&i| hash[i].is_some() && hash[i] == hash[v[0]]));
        let kind = if same_all { "same" } else if fmt_clean { "format" } else { "similar" };
        let mut its: Vec<Item> = g.iter().map(|&i| items[i].clone()).collect();
        // что оставить: не из «Не трогать» (если есть такие) → читаемая → обложка → формат → своя папка → размер
        its.sort_by(|a, b| a.kept.cmp(&b.kept)
            .then(b.progress.is_some().cmp(&a.progress.is_some()))
            .then(b.progress.unwrap_or(0).cmp(&a.progress.unwrap_or(0)))
            .then(b.cover.cmp(&a.cover))
            .then(fmt_rank(&a.format).cmp(&fmt_rank(&b.format)))
            .then(b.home.cmp(&a.home))
            .then(b.size.cmp(&a.size))
            .then(a.rel.to_lowercase().cmp(&b.rel.to_lowercase())));
        let extra: Vec<usize> = if kind == "similar" { vec![] } else { (1..its.len()).filter(|&i| !its[i].kept).collect() };
        let bytes = extra.iter().map(|&i| its[i].size).sum::<u64>();
        rep.files += its.len(); rep.extra += extra.len(); rep.bytes += bytes;
        let (title, author) = (its[0].title.clone(), its[0].author.clone());
        rep.groups.push(Group { kind, title, author, items: its, keep: 0, extra, bytes });
    }
    rep
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn own_epub_copy_is_not_a_duplicate() {
        let d = std::env::temp_dir().join(format!("pb-dups-copy-{}", std::process::id()));
        std::fs::create_dir_all(&d).unwrap();
        let a = it(&d, "Книги/Лем - Солярис.fb2", b"fb2 text", "fb2", "Станислав Лем", "Солярис");
        let mut b = it(&d, "Для другой читалки/Лем - Солярис.epub", b"epub bytes!", "epub", "Станислав Лем", "Солярис");
        b.copy_of = Some("Лем - Солярис.fb2".into());
        assert!(find(vec![a.clone(), b.clone()]).groups.is_empty());
        // третья копия - уже повтор оригинала
        let c = it(&d, "Загрузки/solaris.epub", b"other epub", "epub", "Станислав Лем", "Солярис");
        assert_eq!(find(vec![a, b, c]).groups.len(), 1);
        let _ = std::fs::remove_dir_all(&d);
    }

    fn it(dir: &std::path::Path, rel: &str, body: &[u8], fmt: &str, author: &str, title: &str) -> Item {
        let p = dir.join(rel); std::fs::create_dir_all(p.parent().unwrap()).unwrap(); std::fs::write(&p, body).unwrap();
        Item { rel: rel.into(), path: p, size: body.len() as u64, format: fmt.into(), author: author.into(), title: title.into(), ..Default::default() }
    }
    #[test]
    fn finds_three_kinds_and_keeps_the_read_one() {
        let d = std::env::temp_dir().join(format!("pbdups-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        let mut a = it(&d, "Download/solaris.fb2", b"SOLARIS", "fb2", "", "solaris");
        let mut b = it(&d, "Книги/Лем - Солярис.fb2", b"SOLARIS", "fb2", "Станислав Лем", "Солярис");
        b.progress = Some(47); b.home = true;
        a.cover = true;
        let mut k = it(&d, "Polkio/books/s.fb2", b"SOLARIS", "fb2", "", "s"); k.kept = true;
        let e = it(&d, "Книги/Дюна.epub", b"DUNE-EPUB", "epub", "Фрэнк Герберт", "Дюна");
        let t = it(&d, "Книги/Дюна.txt", b"DUNE-TXT!", "txt", "Герберт Фрэнк", "Дюна (иллюстр.)");
        let m1 = it(&d, "Книги/ММ.fb2", b"MASTER-1", "fb2", "Михаил Булгаков", "Мастер и Маргарита");
        let m2 = it(&d, "Книги/ММ2.fb2", b"MASTER-22", "fb2", "Булгаков Михаил", "Мастер и Маргарита");
        let solo = it(&d, "Книги/one.epub", b"ONE", "epub", "Кто-то", "Одна книга");
        let r = find(vec![a, b, k, e, t, m1, m2, solo]);
        assert_eq!(r.groups.len(), 3, "{:?}", r.groups.iter().map(|g| (g.kind, g.items.len())).collect::<Vec<_>>());
        let g = |kind: &str| r.groups.iter().find(|g| g.kind == kind).unwrap();
        let same = g("same");
        assert_eq!(same.items.len(), 3);
        assert_eq!(same.items[same.keep].rel, "Книги/Лем - Солярис.fb2", "читаемую оставляем, даже если у другой есть обложка");
        assert_eq!(same.extra.len(), 1, "из «Не трогать» лишним не отмечаем");
        assert_eq!(same.items[same.extra[0]].rel, "Download/solaris.fb2");
        let f = g("format");
        assert_eq!(f.items[f.keep].format, "epub"); assert_eq!(f.extra.len(), 1);
        let s = g("similar");
        assert_eq!(s.items.len(), 2); assert!(s.extra.is_empty(), "похожие - решает человек");
        assert_eq!(r.extra, 2);
        let _ = std::fs::remove_dir_all(&d);
    }
    #[test]
    fn norm_and_author() {
        assert_eq!(norm("Ёжик в тумане (иллюстр.)"), "ежик в тумане");
        assert_eq!(author_key("Лем Станислав"), author_key("Станислав Лем"));
    }
}
