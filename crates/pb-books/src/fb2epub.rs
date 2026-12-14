//! 1.23: книга → EPUB 2 (копия для другой читалки; оригинал не меняется).
//! FB2, FB2.ZIP и TXT (через txt::to_fb2). Разделы верхних уровней - отдельные файлы и оглавление, длинные главы
//! делятся по абзацам; сноски - отдельная страница со ссылками туда и обратно; картинки из binary; обложка;
//! данные книги (авторы, серия для Calibre и читалок, аннотация, жанры, язык). Неизвестные элементы - просто текст.
//! Копия помечается внутри (dc:contributor InkMaiden и meta inkmaiden:source), чтобы «Повторы» её не трогали.

use crate::container::ZipBook;
use crate::meta::{fb2_in_zip, Format, Meta};
use crate::text::{decode_text, decode_xml, esc, today};
use crate::xml::{attr, child, children, is, parse, path, text, text1};
use base64::Engine;
use roxmltree::Node;
use std::collections::{HashMap, HashSet};

/// разделы глубже - внутри файла родителя (иначе сотни крошечных файлов)
const SPLIT_DEPTH: usize = 3;
/// примерный предел файла главы в байтах исходного FB2: больше - делится (читалки листают такие медленно)
const MAX_UNIT: usize = 250_000;

/// Шрифт для встраивания: начертание (Regular / Bold / Italic / BoldItalic), данные, расширение (ttf / otf)
pub struct FontFile { pub style: String, pub data: Vec<u8>, pub ext: String }

#[derive(Default)]
pub struct Opts {
    /// обложка (JPEG) вместо своей - если у книги её нет, а человек хочет нарисованную
    pub cover: Option<Vec<u8>>,
    /// имя семейства и файлы шрифта; пусто - не встраивать
    pub font_family: String,
    pub font: Vec<FontFile>,
    /// имя исходного файла - для пометки «сделано из …»
    pub source: String,
}

#[derive(Debug, Default, serde::Serialize)]
pub struct Report { pub chapters: usize, pub notes: usize, pub images: usize, pub cover: bool, pub warnings: Vec<String> }

/// Картинка как есть или уменьшенная: (данные, расширение, mime). None - оставить как есть.
pub type ImgFix<'f> = &'f dyn Fn(&[u8], &str) -> Option<(Vec<u8>, &'static str, &'static str)>;

pub fn can(fmt: Format) -> bool { matches!(fmt, Format::Fb2 | Format::Fb2Zip | Format::Txt) }

/// Книга → байты EPUB. meta - запасные данные (из пути/имени файла), если в книге пусто.
pub fn convert(bytes: &[u8], fmt: Format, meta: &Meta, opts: &Opts, fix: ImgFix) -> Result<(Vec<u8>, Report), String> {
    let mut warn = vec![];
    let src = match fmt {
        Format::Fb2 => decode_xml(bytes),
        Format::Fb2Zip => { let z = ZipBook::read(bytes)?; decode_xml(z.get(&fb2_in_zip(&z)?).unwrap_or_default()) }
        Format::Txt => {
            let fb = String::from_utf8(crate::txt::to_fb2(&decode_text(bytes), meta)).map_err(|e| e.to_string())?;
            let n = fb.matches("<section><title>").count();
            warn.push(if n > 0 { format!("главы нашлись по заголовкам: {n}") } else { "глав не нашлось - книга одним текстом".into() });
            fb
        }
        Format::Epub => return Err("Книга уже в EPUB".into()),
        Format::Fb3 => return Err("FB3 пока не переводится в EPUB".into()),
    };
    let doc = parse(&src)?;
    let mut b = Builder::new(&src, &doc, meta, opts, fix);
    b.report.warnings = warn;
    b.build()
}

/* ---------------------------------------------------------------- план: какие файлы из каких узлов */

struct Unit<'a, 'i> {
    file: String,
    /// узлы, которые рисуются в этот файл, и глубина их раздела
    items: Vec<(Node<'a, 'i>, usize)>,
    /// продолжение раздела (вторая и дальше части длинной главы) - без заголовка
    title: String,
}

struct Toc { label: String, file: String, depth: usize }

struct Builder<'a, 'i, 'f> {
    src: &'i str,
    doc: &'a roxmltree::Document<'i>,
    meta: &'f Meta,
    opts: &'f Opts,
    fix: ImgFix<'f>,
    units: Vec<Unit<'a, 'i>>,
    toc: Vec<Toc>,
    /// id элемента → файл, где он оказался
    where_id: HashMap<String, String>,
    /// id разделов, которые сами стали файлами: ссылка на них - на начало файла
    whole: HashSet<String>,
    notes: Vec<Node<'a, 'i>>,
    note_ids: HashSet<String>,
    /// первое место, откуда ссылаются на сноску: id сноски → (файл, id ссылки)
    note_ref: HashMap<String, (String, String)>,
    ref_ids: HashSet<String>,
    binaries: HashMap<String, (Vec<u8>, String)>,
    /// картинка: id из FB2 → (имя в книге, mime)
    images: HashMap<String, (String, &'static str)>,
    image_files: Vec<(String, Vec<u8>, &'static str)>,
    lang: String,
    report: Report,
    counter: usize,
}

fn tag<'a>(n: &Node<'a, '_>) -> &'a str { if n.is_element() { n.tag_name().name() } else { "" } }
/// id для XHTML: начинается с буквы, только латиница, цифры, «-», «_», «.»
fn xid(s: &str) -> String {
    let mut out: String = s.chars().map(|c| if c.is_ascii_alphanumeric() || matches!(c, '-' | '_' | '.') { c } else { '_' }).collect();
    if !out.starts_with(|c: char| c.is_ascii_alphabetic()) { out.insert(0, 'i') }
    out
}

impl<'a, 'i, 'f> Builder<'a, 'i, 'f> {
    fn new(src: &'i str, doc: &'a roxmltree::Document<'i>, meta: &'f Meta, opts: &'f Opts, fix: ImgFix<'f>) -> Self {
        Builder { src, doc, meta, opts, fix, units: vec![], toc: vec![], where_id: HashMap::new(), whole: HashSet::new(), notes: vec![], note_ids: HashSet::new(),
            note_ref: HashMap::new(), ref_ids: HashSet::new(), binaries: HashMap::new(), images: HashMap::new(), image_files: vec![],
            lang: "ru".into(), report: Report::default(), counter: 0 }
    }

    fn next_file(&mut self) -> String { self.counter += 1; format!("ch{:03}.xhtml", self.counter) }

    fn plan(&mut self) {
        let root = self.doc.root_element();
        let bodies: Vec<Node> = children(root, "body").collect();
        for (k, body) in bodies.iter().enumerate() {
            let name = body.attribute("name").unwrap_or("").to_lowercase();
            if k > 0 && (name.contains("note") || name.contains("comment") || name.contains("примеч") || name.contains("сноск")) {
                for s in children(*body, "section") { self.notes.push(s); }
                continue
            }
            // заголовок и эпиграф книги, всё до первого раздела - титульная страница
            let head: Vec<Node> = body.children().filter(|c| c.is_element() && tag(c) != "section").collect();
            if !head.is_empty() {
                let file = self.next_file();
                self.units.push(Unit { file, items: head.into_iter().map(|n| (n, 0)).collect(), title: String::new() });
            }
            for s in children(*body, "section") { self.section(s, 1); }
        }
        for s in self.notes.clone() { if let Some(id) = s.attribute("id") { self.note_ids.insert(id.to_string()); } }
    }

    fn section(&mut self, s: Node<'a, 'i>, depth: usize) {
        let has_sub = children(s, "section").next().is_some();
        let label = child(s, "title").map(|t| text(&t)).unwrap_or_default();
        if has_sub && depth < SPLIT_DEPTH {
            // свой текст раздела (до подразделов) - отдельный файл, подразделы - свои файлы
            let own: Vec<Node> = s.children().filter(|c| c.is_element() && tag(c) != "section").collect();
            let file = self.next_file();
            if !label.is_empty() { self.toc.push(Toc { label: label.clone(), file: file.clone(), depth }); }
            self.units.push(Unit { file, items: own.into_iter().map(|n| (n, depth)).collect(), title: label });
            if let Some(id) = s.attribute("id") { let f = self.units.last().unwrap().file.clone(); self.where_id.insert(id.into(), f); self.whole.insert(id.into()); }
            for c in children(s, "section") { self.section(c, depth + 1); }
            return
        }
        // лист (или глубже предела): весь раздел в одном файле; слишком длинный - несколько файлов по абзацам
        let file = self.next_file();
        if !label.is_empty() { self.toc.push(Toc { label: label.clone(), file: file.clone(), depth }); }
        if s.range().len() <= MAX_UNIT {
            self.units.push(Unit { file, items: vec![(s, depth)], title: label });
            return
        }
        let kids: Vec<Node> = s.children().filter(|c| c.is_element()).collect();
        let mut cur: Vec<(Node, usize)> = vec![];
        let mut size = 0;
        let mut first = Some(file);
        let flush = |b: &mut Self, cur: &mut Vec<(Node<'a, 'i>, usize)>, first: &mut Option<String>| {
            if cur.is_empty() { return }
            let f = first.take().unwrap_or_else(|| b.next_file());
            b.units.push(Unit { file: f, items: std::mem::take(cur), title: label.clone() });
        };
        for k in kids {
            let n = k.range().len();
            if size + n > MAX_UNIT && !cur.is_empty() && tag(&k) != "title" { flush(self, &mut cur, &mut first); size = 0; }
            cur.push((k, depth)); size += n;
        }
        flush(self, &mut cur, &mut first);
        if let Some(id) = s.attribute("id") { if let Some(u) = self.units.iter().rev().find(|u| u.title == label) { let f = u.file.clone(); self.where_id.insert(id.into(), f); self.whole.insert(id.into()); } }
    }

    /// где какой id и откуда ссылки на сноски
    fn index(&mut self) {
        for u in &self.units {
            for (n, _) in &u.items {
                for d in n.descendants().filter(|d| d.is_element()) {
                    if let Some(id) = d.attribute("id") { self.where_id.entry(id.into()).or_insert_with(|| u.file.clone()); }
                    if tag(&d) == "a" {
                        let href = attr(&d, "href").unwrap_or("");
                        if let Some(id) = href.strip_prefix('#') {
                            if self.note_ids.contains(id) && !self.note_ref.contains_key(id) {
                                let rid = format!("ref-{}", xid(id));
                                self.ref_ids.insert(rid.clone());
                                self.note_ref.insert(id.to_string(), (u.file.clone(), rid));
                            }
                        }
                    }
                }
            }
        }
        for s in &self.notes { for d in s.descendants() { if let Some(id) = d.attribute("id") { self.where_id.insert(id.into(), "notes.xhtml".into()); } } }
    }

    fn load_binaries(&mut self) {
        let root = self.doc.root_element();
        for b in children(root, "binary") {
            let Some(id) = b.attribute("id") else { continue };
            let raw: String = b.text().unwrap_or("").chars().filter(|c| !c.is_whitespace()).collect();
            match base64::engine::general_purpose::STANDARD.decode(raw.as_bytes()) {
                Ok(d) if !d.is_empty() => { self.binaries.insert(id.to_string(), (d, b.attribute("content-type").unwrap_or("").to_lowercase())); }
                _ => self.report.warnings.push(format!("картинка «{id}» повреждена - пропущена")),
            }
        }
    }

    /// картинка по ссылке «#id» → путь в книге (или None, если её нет)
    fn image(&mut self, href: &str) -> Option<String> {
        let id = href.trim_start_matches('#');
        if let Some((f, _)) = self.images.get(id) { return Some(f.clone()) }
        let Some((data, ct)) = self.binaries.get(id) else { self.report.warnings.push(format!("нет картинки «{id}»")); return None };
        let kind = sniff(data).unwrap_or(if ct.contains("png") { "png" } else if ct.contains("gif") { "gif" } else { "jpg" });
        let (data, ext, mime) = match (self.fix)(data, kind) { Some(x) => x, None => (data.clone(), kind, mime_of(kind)) };
        let name = format!("images/img{:03}.{ext}", self.images.len() + 1);
        self.images.insert(id.to_string(), (name.clone(), mime));
        self.image_files.push((name.clone(), data, mime));
        Some(name)
    }

    fn href(&self, h: &str, from: &str) -> String {
        match h.strip_prefix('#') {
            Some(id) => match self.where_id.get(id) {
                Some(f) if self.whole.contains(id) => f.clone(),
                Some(f) if f == from => format!("#{}", xid(id)),
                Some(f) => format!("{f}#{}", xid(id)),
                None => String::new(),
            },
            None => h.to_string(),
        }
    }

    /* ---------------------------------------------------------------- рисование */

    fn inline(&mut self, n: Node, from: &str, out: &mut String) {
        for c in n.children() {
            if c.is_text() { out.push_str(&esc(c.text().unwrap_or(""))); continue }
            if !c.is_element() { continue }
            match tag(&c) {
                "strong" => self.wrap("strong", c, from, out),
                "emphasis" => self.wrap("em", c, from, out),
                "strikethrough" => self.wrap("del", c, from, out),
                "sub" => self.wrap("sub", c, from, out),
                "sup" => self.wrap("sup", c, from, out),
                "code" => self.wrap("code", c, from, out),
                "a" => {
                    let raw = attr(&c, "href").unwrap_or("");
                    let note = raw.strip_prefix('#').filter(|id| self.note_ids.contains(*id)).map(String::from);
                    let h = self.href(raw, from);
                    if h.is_empty() { self.inline(c, from, out); continue }
                    let id = note.as_ref().and_then(|id| self.note_ref.get(id)).filter(|(f, _)| f == from).map(|(_, r)| r.clone());
                    let id = id.filter(|r| self.ref_ids.remove(r));
                    out.push_str(&format!("<a href=\"{}\"{}{}>", esc(&h), id.map(|r| format!(" id=\"{r}\"")).unwrap_or_default(), if note.is_some() { " class=\"noteref\"" } else { "" }));
                    if note.is_some() { out.push_str("<sup>"); self.inline(c, from, out); out.push_str("</sup>") } else { self.inline(c, from, out) }
                    out.push_str("</a>");
                }
                "image" => { if let Some(f) = attr(&c, "href").and_then(|h| self.image(h)) { out.push_str(&format!("<img src=\"{f}\" alt=\"\" class=\"inline\"/>")) } }
                _ => self.inline(c, from, out),
            }
        }
    }
    fn wrap(&mut self, t: &str, n: Node, from: &str, out: &mut String) { out.push_str(&format!("<{t}>")); self.inline(n, from, out); out.push_str(&format!("</{t}>")); }
    fn id_attr(n: &Node) -> String { n.attribute("id").map(|i| format!(" id=\"{}\"", xid(i))).unwrap_or_default() }
    fn para(&mut self, n: Node, cls: &str, from: &str, out: &mut String) {
        let c = if cls.is_empty() { String::new() } else { format!(" class=\"{cls}\"") };
        out.push_str(&format!("<p{c}{}>", Self::id_attr(&n)));
        self.inline(n, from, out);
        out.push_str("</p>\n");
    }

    fn block(&mut self, n: Node, depth: usize, from: &str, out: &mut String) {
        match tag(&n) {
            "p" => self.para(n, "", from, out),
            "empty-line" => out.push_str("<p class=\"empty\">&#160;</p>\n"),
            "subtitle" => self.para(n, "subtitle", from, out),
            "text-author" => self.para(n, "text-author", from, out),
            "date" => self.para(n, "date", from, out),
            "v" => self.para(n, "v", from, out),
            "title" => {
                let h = (depth + 1).clamp(1, 6);
                let cls = if depth == 0 { " class=\"book-title\"" } else { "" };
                out.push_str(&format!("<h{h}{cls}{}>", Self::id_attr(&n)));
                let mut first = true;
                for p in n.children().filter(|c| c.is_element()) {
                    if tag(&p) == "empty-line" { continue }
                    if !first { out.push_str("<br/>") }
                    first = false;
                    self.inline(p, from, out);
                }
                out.push_str(&format!("</h{h}>\n"));
            }
            "section" => self.boxed("div", "section", n, depth + 1, from, out),
            "epigraph" => self.boxed("div", "epigraph", n, depth, from, out),
            "cite" => self.boxed("div", "cite", n, depth, from, out),
            "poem" => self.boxed("div", "poem", n, depth, from, out),
            "stanza" => self.boxed("div", "stanza", n, depth, from, out),
            "annotation" => self.boxed("div", "annotation", n, depth, from, out),
            "image" => { if let Some(f) = attr(&n, "href").and_then(|h| self.image(h)) { out.push_str(&format!("<div class=\"image\"{}><img src=\"{f}\" alt=\"\"/></div>\n", Self::id_attr(&n))) } }
            "table" => {
                out.push_str(&format!("<table{}>\n", Self::id_attr(&n)));
                for tr in children(n, "tr") {
                    out.push_str("<tr>");
                    for td in tr.children().filter(|c| is(c, "td") || is(c, "th")) {
                        let t = tag(&td).to_string();
                        let mut a = String::new();
                        for k in ["colspan", "rowspan"] { if let Some(v) = td.attribute(k).filter(|v| v.chars().all(|c| c.is_ascii_digit())) { a.push_str(&format!(" {k}=\"{v}\"")) } }
                        if let Some(v) = td.attribute("align").filter(|v| matches!(*v, "left" | "right" | "center")) { a.push_str(&format!(" style=\"text-align: {v}\"")) }
                        out.push_str(&format!("<{t}{a}>")); self.inline(td, from, out); out.push_str(&format!("</{t}>"));
                    }
                    out.push_str("</tr>\n");
                }
                out.push_str("</table>\n");
            }
            _ => {
                // неизвестное: блоки внутри - как блоки, текст - абзацем
                if n.children().any(|c| c.is_element() && matches!(tag(&c), "p" | "section" | "poem" | "cite" | "table" | "title")) {
                    for c in n.children().filter(|c| c.is_element()) { self.block(c, depth, from, out) }
                } else if !text(&n).is_empty() { self.para(n, "", from, out) }
            }
        }
    }
    fn boxed(&mut self, t: &str, cls: &str, n: Node, depth: usize, from: &str, out: &mut String) {
        out.push_str(&format!("<{t} class=\"{cls}\"{}>\n", Self::id_attr(&n)));
        for c in n.children().filter(|c| c.is_element()) { self.block(c, depth, from, out) }
        out.push_str(&format!("</{t}>\n"));
    }

    fn page(&self, title: &str, body: &str) -> String {
        format!("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<!DOCTYPE html PUBLIC \"-//W3C//DTD XHTML 1.1//EN\" \"http://www.w3.org/TR/xhtml11/DTD/xhtml11.dtd\">\n<html xmlns=\"http://www.w3.org/1999/xhtml\" xml:lang=\"{}\">\n<head>\n<title>{}</title>\n<link rel=\"stylesheet\" type=\"text/css\" href=\"style.css\"/>\n</head>\n<body>\n{body}</body>\n</html>\n",
            esc(&self.lang), esc(title))
    }

    /* ---------------------------------------------------------------- сборка */

    fn build(mut self) -> Result<(Vec<u8>, Report), String> {
        let root = self.doc.root_element();
        let ti = path(root, &["description", "title-info"]);
        let lang = ti.and_then(|t| child(t, "lang")).map(|l| text(&l)).filter(|l| l.len() >= 2 && l.len() <= 8 && l.chars().all(|c| c.is_ascii_alphabetic() || c == '-')).unwrap_or_else(|| "ru".into());
        self.lang = lang.to_lowercase();
        self.load_binaries();
        self.plan();
        self.index();
        if self.units.is_empty() { return Err("в книге нет текста".into()) }

        // данные книги
        let mut authors: Vec<String> = ti.map(|t| children(t, "author").map(|a| {
            let n = [text1(child(a, "first-name")), text1(child(a, "middle-name")), text1(child(a, "last-name"))].into_iter().filter(|s| !s.is_empty()).collect::<Vec<_>>().join(" ");
            if n.is_empty() { text1(child(a, "nickname")) } else { n }
        }).filter(|s| !s.is_empty()).collect()).unwrap_or_default();
        if authors.is_empty() && !self.meta.author.is_empty() { authors.push(self.meta.author.clone()) }
        let mut title = ti.map(|t| text1(child(t, "book-title"))).unwrap_or_default();
        if title.is_empty() { title = self.meta.title.clone() }
        if title.is_empty() { title = "Без названия".into() }
        let (mut series, mut number) = (String::new(), String::new());
        if let Some(sq) = ti.and_then(|t| child(t, "sequence")) { series = sq.attribute("name").unwrap_or("").trim().into(); number = sq.attribute("number").unwrap_or("").trim().into(); }
        if series.is_empty() { series = self.meta.series.clone(); number = self.meta.number.clone(); }
        if number == "0" { number.clear() }
        let annotation = ti.and_then(|t| child(t, "annotation")).map(|a| a.children().filter(|c| c.is_element()).map(|c| text(&c)).filter(|s| !s.is_empty()).collect::<Vec<_>>().join("\n")).unwrap_or_default();
        let genres: Vec<String> = ti.map(|t| children(t, "genre").map(|g| text(&g)).filter(|g| !g.is_empty()).collect()).unwrap_or_default();
        let id = path(root, &["description", "document-info", "id"]).map(|n| text(&n)).filter(|s| !s.is_empty()).unwrap_or_else(|| format!("inkmaiden-{:x}-{:x}", pb_core::devices::now(), self.src.len()));

        // обложка: заданная или своя из книги
        let own_cover = ti.and_then(|t| path(t, &["coverpage", "image"])).and_then(|i| attr(&i, "href")).map(|h| h.trim_start_matches('#').to_string());
        let cover: Option<(Vec<u8>, &'static str, &'static str)> = match &self.opts.cover {
            Some(j) => Some((j.clone(), "jpg", "image/jpeg")),
            None => own_cover.and_then(|id| self.binaries.get(&id).cloned()).map(|(d, _)| {
                let k = sniff(&d).unwrap_or("jpg");
                (self.fix)(&d, k).unwrap_or((d, k, mime_of(k)))
            }),
        };
        self.report.cover = cover.is_some();

        // страницы
        let mut files: Vec<(String, String)> = vec![];
        let units = std::mem::take(&mut self.units);
        for u in &units {
            let mut body = String::new();
            for (n, d) in &u.items {
                if tag(n) == "section" {
                    body.push_str(&format!("<div class=\"section\"{}>\n", Self::id_attr(n)));
                    for c in n.children().filter(|c| c.is_element()) { self.block(c, *d, &u.file, &mut body) }
                    body.push_str("</div>\n");
                } else { self.block(*n, *d, &u.file, &mut body) }
            }
            if body.trim().is_empty() { body.push_str("<p class=\"empty\">&#160;</p>\n") }
            let t = if u.title.is_empty() { title.clone() } else { u.title.clone() };
            files.push((u.file.clone(), self.page(&t, &body)));
        }
        self.report.chapters = self.toc.len().max(1);
        // сноски: номер - ссылка обратно
        if !self.notes.is_empty() {
            let mut body = String::from("<h1 class=\"notes-title\">Примечания</h1>\n");
            for s in self.notes.clone() {
                let id = s.attribute("id").unwrap_or("");
                body.push_str(&format!("<div class=\"note\"{}>\n", Self::id_attr(&s)));
                for c in s.children().filter(|c| c.is_element()) {
                    if tag(&c) == "title" {
                        let label = text(&c);
                        match self.note_ref.get(id) {
                            Some((f, r)) => body.push_str(&format!("<p class=\"note-num\"><a href=\"{f}#{r}\">{}</a></p>\n", esc(&label))),
                            None => body.push_str(&format!("<p class=\"note-num\">{}</p>\n", esc(&label))),
                        }
                    } else { self.block(c, 1, "notes.xhtml", &mut body) }
                }
                body.push_str("</div>\n");
            }
            self.report.notes = self.notes.len();
            files.push(("notes.xhtml".into(), self.page("Примечания", &body)));
            self.toc.push(Toc { label: "Примечания".into(), file: "notes.xhtml".into(), depth: 1 });
        }
        self.report.images = self.image_files.len();

        // оглавление: если глав с заголовками нет - одна строка на начало книги
        if self.toc.is_empty() || self.toc.iter().all(|t| t.file == "notes.xhtml") { self.toc.insert(0, Toc { label: title.clone(), file: files[0].0.clone(), depth: 1 }); }

        // шрифт
        let fam = self.opts.font_family.trim();
        let mut font_css = String::new();
        let mut font_files: Vec<(String, &FontFile)> = vec![];
        if !fam.is_empty() && !self.opts.font.is_empty() {
            for f in &self.opts.font {
                let (w, s) = match f.style.as_str() { "Bold" => ("bold", "normal"), "Italic" => ("normal", "italic"), "BoldItalic" => ("bold", "italic"), _ => ("normal", "normal") };
                let name = format!("fonts/{}-{}.{}", xid(fam), f.style, f.ext);
                font_css.push_str(&format!("@font-face {{ font-family: \"{fam}\"; font-weight: {w}; font-style: {s}; src: url({name}); }}\n"));
                font_files.push((name, f));
            }
        }
        let css = format!("{font_css}{}", CSS.replace("/*FONT*/", &if font_files.is_empty() { String::new() } else { format!("font-family: \"{fam}\", serif;") }));

        // OPF
        let mut manifest = String::new();
        let mut spine = String::new();
        manifest.push_str("<item id=\"ncx\" href=\"toc.ncx\" media-type=\"application/x-dtbncx+xml\"/>\n<item id=\"css\" href=\"style.css\" media-type=\"text/css\"/>\n");
        if let Some((_, ext, mime)) = &cover {
            manifest.push_str(&format!("<item id=\"cover-image\" href=\"images/cover.{ext}\" media-type=\"{mime}\"/>\n<item id=\"cover\" href=\"cover.xhtml\" media-type=\"application/xhtml+xml\"/>\n"));
            spine.push_str("<itemref idref=\"cover\" linear=\"no\"/>\n");
        }
        for (k, (f, _)) in files.iter().enumerate() {
            manifest.push_str(&format!("<item id=\"p{k}\" href=\"{f}\" media-type=\"application/xhtml+xml\"/>\n"));
            spine.push_str(&format!("<itemref idref=\"p{k}\"/>\n"));
        }
        for (k, (f, _, m)) in self.image_files.iter().enumerate() { manifest.push_str(&format!("<item id=\"im{k}\" href=\"{f}\" media-type=\"{m}\"/>\n")) }
        for (k, (f, ff)) in font_files.iter().enumerate() {
            let m = if ff.ext == "otf" { "application/vnd.ms-opentype" } else { "application/x-font-truetype" };
            manifest.push_str(&format!("<item id=\"font{k}\" href=\"{f}\" media-type=\"{m}\"/>\n"));
        }
        let mut md = format!("<dc:title>{}</dc:title>\n<dc:language>{}</dc:language>\n<dc:identifier id=\"bookid\">{}</dc:identifier>\n", esc(&title), esc(&self.lang), esc(&id));
        for a in &authors { md.push_str(&format!("<dc:creator opf:role=\"aut\">{}</dc:creator>\n", esc(a))) }
        if !annotation.is_empty() { md.push_str(&format!("<dc:description>{}</dc:description>\n", esc(&annotation))) }
        for g in &genres { md.push_str(&format!("<dc:subject>{}</dc:subject>\n", esc(g))) }
        md.push_str(&format!("<dc:date>{}</dc:date>\n<dc:contributor opf:role=\"bkp\">InkMaiden</dc:contributor>\n", today()));
        if !series.is_empty() {
            md.push_str(&format!("<meta name=\"calibre:series\" content=\"{}\"/>\n", esc(&series)));
            if !number.is_empty() { md.push_str(&format!("<meta name=\"calibre:series_index\" content=\"{}\"/>\n", esc(&number))) }
        }
        if !self.opts.source.is_empty() { md.push_str(&format!("<meta name=\"inkmaiden:source\" content=\"{}\"/>\n", esc(&self.opts.source))) }
        if cover.is_some() { md.push_str("<meta name=\"cover\" content=\"cover-image\"/>\n") }
        let guide = if cover.is_some() { "<guide>\n<reference type=\"cover\" title=\"Обложка\" href=\"cover.xhtml\"/>\n</guide>\n" } else { "" };
        let opf = format!("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<package xmlns=\"http://www.idpf.org/2007/opf\" version=\"2.0\" unique-identifier=\"bookid\">\n<metadata xmlns:dc=\"http://purl.org/dc/elements/1.1/\" xmlns:opf=\"http://www.idpf.org/2007/opf\">\n{md}</metadata>\n<manifest>\n{manifest}</manifest>\n<spine toc=\"ncx\">\n{spine}</spine>\n{guide}</package>\n");

        // NCX: вложенность по глубине
        let mut nav = String::new();
        let mut open: Vec<usize> = vec![];
        for (k, t) in self.toc.iter().enumerate() {
            let d = t.depth.max(1);
            while let Some(&top) = open.last() { if top >= d { nav.push_str("</navPoint>\n"); open.pop(); } else { break } }
            nav.push_str(&format!("<navPoint id=\"n{k}\" playOrder=\"{}\"><navLabel><text>{}</text></navLabel><content src=\"{}\"/>\n", k + 1, esc(&t.label), t.file));
            open.push(d);
        }
        for _ in open { nav.push_str("</navPoint>\n") }
        let ncx = format!("<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<ncx xmlns=\"http://www.daisy.org/z3986/2005/ncx/\" version=\"2005-1\">\n<head>\n<meta name=\"dtb:uid\" content=\"{}\"/>\n<meta name=\"dtb:depth\" content=\"{}\"/>\n<meta name=\"dtb:totalPageCount\" content=\"0\"/>\n<meta name=\"dtb:maxPageNumber\" content=\"0\"/>\n</head>\n<docTitle><text>{}</text></docTitle>\n<navMap>\n{nav}</navMap>\n</ncx>\n",
            esc(&id), self.toc.iter().map(|t| t.depth).max().unwrap_or(1), esc(&title));

        // архив: mimetype первым и без сжатия
        let mut z = ZipBook { entries: vec![] };
        z.entries.push(crate::container::Entry { name: "mimetype".into(), data: b"application/epub+zip".to_vec(), stored: true });
        z.set("META-INF/container.xml", CONTAINER.as_bytes().to_vec());
        z.set("OEBPS/content.opf", opf.into_bytes());
        z.set("OEBPS/toc.ncx", ncx.into_bytes());
        z.set("OEBPS/style.css", css.into_bytes());
        if let Some((data, ext, _)) = &cover {
            z.entries.push(crate::container::Entry { name: format!("OEBPS/images/cover.{ext}"), data: data.clone(), stored: true });
            z.set("OEBPS/cover.xhtml", self.page(&title, &format!("<div class=\"cover\"><img src=\"images/cover.{ext}\" alt=\"Обложка\"/></div>\n")).into_bytes());
        }
        for (f, html) in files { z.set(&format!("OEBPS/{f}"), html.into_bytes()) }
        for (f, d, _) in std::mem::take(&mut self.image_files) { z.entries.push(crate::container::Entry { name: format!("OEBPS/{f}"), data: d, stored: true }) }
        for (f, ff) in font_files { z.set(&format!("OEBPS/{f}"), ff.data.clone()) }
        Ok((z.write()?, self.report))
    }
}

/// куда писать: своя прежняя копия этой книги - туда же; чужой файл - «Имя (2).epub», «(3)» …
pub fn target(dir: &std::path::Path, name: &str, source: &str) -> (std::path::PathBuf, bool) {
    for k in 1..1000 {
        let p = dir.join(if k == 1 { format!("{name}.epub") } else { format!("{name} ({k}).epub") });
        if !p.exists() { return (p, false) }
        let ours = std::fs::read(&p).ok().and_then(|d| crate::meta::read(&d, Format::Epub).ok()).map(|m| m.source.eq_ignore_ascii_case(source)).unwrap_or(false);
        if ours { return (p, true) }
    }
    (dir.join(format!("{name} ({}).epub", pb_core::devices::now())), false)
}

fn sniff(d: &[u8]) -> Option<&'static str> {
    if d.starts_with(&[0xFF, 0xD8]) { Some("jpg") } else if d.starts_with(b"\x89PNG") { Some("png") } else if d.starts_with(b"GIF8") { Some("gif") } else { None }
}
fn mime_of(k: &str) -> &'static str { match k { "png" => "image/png", "gif" => "image/gif", _ => "image/jpeg" } }

const CONTAINER: &str = "<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<container version=\"1.0\" xmlns=\"urn:oasis:names:tc:opendocument:xmlns:container\">\n<rootfiles>\n<rootfile full-path=\"OEBPS/content.opf\" media-type=\"application/oebps-package+xml\"/>\n</rootfiles>\n</container>\n";

const CSS: &str = "body { margin: 0; padding: 0; /*FONT*/ }
p { margin: 0; text-indent: 1.3em; text-align: justify; }
h1, h2, h3, h4, h5, h6 { text-align: center; margin: 1.2em 0 0.8em; page-break-after: avoid; line-height: 1.25; }
h1 { font-size: 1.5em; } h2 { font-size: 1.3em; } h3 { font-size: 1.15em; } h4, h5, h6 { font-size: 1em; }
h1.book-title { font-size: 1.8em; margin-top: 2em; }
.section > h2, .section > h3 { page-break-before: auto; }
p.empty { text-indent: 0; }
p.subtitle { text-align: center; text-indent: 0; margin: 0.8em 0; font-weight: bold; }
.epigraph { margin: 0.8em 0 1em 30%; font-size: 0.92em; font-style: italic; }
.epigraph p { text-indent: 0; text-align: left; }
.cite { margin: 0.8em 1.5em; }
.poem { margin: 1em 0 1em 2em; }
.stanza { margin: 0 0 0.8em; }
p.v { text-indent: 0; text-align: left; }
p.text-author { text-align: right; text-indent: 0; font-style: italic; margin-top: 0.3em; }
p.date { text-align: right; text-indent: 0; font-size: 0.9em; }
.annotation { margin: 1em 0; font-style: italic; }
.image { text-align: center; margin: 1em 0; text-indent: 0; }
.image img { max-width: 100%; max-height: 95%; }
img.inline { max-height: 1.2em; }
table { border-collapse: collapse; margin: 1em auto; }
td, th { border: 1px solid #888; padding: 0.2em 0.4em; }
a.noteref { text-decoration: none; }
h1.notes-title { font-size: 1.3em; }
.note { margin-bottom: 0.8em; font-size: 0.92em; }
p.note-num { text-indent: 0; font-weight: bold; }
.cover { text-align: center; margin: 0; padding: 0; }
.cover img { height: 100%; max-width: 100%; }
";

#[cfg(test)]
mod tests {
    use super::*;
    use crate::container::ZipBook;

    const FB: &str = r##"<?xml version="1.0" encoding="utf-8"?>
<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">
<description><title-info><genre>sf</genre><author><first-name>Анна</first-name><last-name>Лесная</last-name></author><author><nickname>Соавтор</nickname></author>
<book-title>Тихий &amp; берег</book-title><annotation><p>О книге.</p></annotation><coverpage><image l:href="#c.png"/></coverpage><lang>ru</lang><sequence name="Берега" number="2"/></title-info>
<document-info><id>abc-1</id></document-info></description>
<body><title><p>Тихий берег</p></title><epigraph><p>Эпиграф</p><text-author>Кто-то</text-author></epigraph>
<section id="p1"><title><p>Часть 1</p></title><p>Вступление части</p>
 <section><title><p>Глава 1</p><p>Начало</p></title><p>Текст <strong>жирный</strong> и <emphasis>курсив</emphasis> со сноской<a l:href="#n1" type="note">[1]</a>.</p>
  <poem><stanza><v>Строка один</v><v>Строка два</v></stanza><text-author>Поэт</text-author></poem>
  <image l:href="#pic.jpg"/><empty-line/><subtitle>* * *</subtitle>
  <table><tr><th>А</th><th colspan="2">Б</th></tr><tr><td align="right">1</td><td>2</td><td>3</td></tr></table>
  <cite><p>Цитата</p></cite><p>Ссылка на <a l:href="#p1">часть</a> и <a l:href="https://example.com">сайт</a>, <a l:href="#нет">битая</a>.</p></section>
 <section><title><p>Глава 2</p></title><p>Ещё<a l:href="#n1" type="note">[1]</a> и <strikethrough>зачёркнуто</strikethrough> x<sup>2</sup><sub>i</sub> <unknown>странное</unknown></p></section>
</section></body>
<body name="notes"><title><p>Примечания</p></title><section id="n1"><title><p>1</p></title><p>Текст сноски.</p></section></body>
<binary id="c.png" content-type="image/png">iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==</binary>
<binary id="pic.jpg" content-type="image/jpeg">/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==</binary>
</FictionBook>"##;

    #[test]
    fn own_copy_is_replaced_foreign_is_kept() {
        let d = std::env::temp_dir().join(format!("pb-epub-target-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        assert_eq!(target(&d, "Лем - Солярис", "a.fb2"), (d.join("Лем - Солярис.epub"), false));
        std::fs::write(d.join("Лем - Солярис.epub"), b"not an epub").unwrap();
        assert_eq!(target(&d, "Лем - Солярис", "a.fb2"), (d.join("Лем - Солярис (2).epub"), false));
        let fb = "<FictionBook xmlns=\"http://www.gribuser.ru/xml/fictionbook/2.0\"><description><title-info><book-title>Т</book-title></title-info></description><body><p>x</p></body></FictionBook>";
        let (e, _) = convert(fb.as_bytes(), Format::Fb2, &Default::default(), &Opts { source: "a.fb2".into(), ..Default::default() }, &|_, _| None).unwrap();
        std::fs::write(d.join("Лем - Солярис (2).epub"), e).unwrap();
        assert_eq!(target(&d, "Лем - Солярис", "A.fb2"), (d.join("Лем - Солярис (2).epub"), true));
        let _ = std::fs::remove_dir_all(&d);
    }
    fn none(_: &[u8], _: &str) -> Option<(Vec<u8>, &'static str, &'static str)> { None }

    fn open(bytes: &[u8]) -> ZipBook { ZipBook::read(bytes).unwrap() }
    fn s(z: &ZipBook, n: &str) -> String { String::from_utf8(z.get(n).unwrap_or_else(|| panic!("нет {n}")).to_vec()).unwrap() }

    #[test]
    fn fb2_to_epub_keeps_everything() {
        let (bytes, r) = convert(FB.as_bytes(), Format::Fb2, &Meta::default(), &Opts { source: "Тихий берег.fb2".into(), ..Default::default() }, &none).unwrap();
        if let Ok(d) = std::env::var("EPUB_OUT") { std::fs::write(format!("{d}/t1.epub"), &bytes).unwrap() } // для проверки epubcheck
        // mimetype первым и без сжатия
        let mut za = zip::ZipArchive::new(std::io::Cursor::new(&bytes)).unwrap();
        { let f = za.by_index(0).unwrap(); assert_eq!(f.name(), "mimetype"); assert_eq!(f.compression(), zip::CompressionMethod::Stored); }
        let z = open(&bytes);
        // все страницы и служебные файлы - правильный XML
        for e in &z.entries { if e.name.ends_with(".xhtml") || e.name.ends_with(".opf") || e.name.ends_with(".ncx") || e.name.ends_with(".xml") { crate::xml::parse(&String::from_utf8(e.data.clone()).unwrap()).unwrap_or_else(|er| panic!("{}: {er}", e.name)); } }
        let opf = s(&z, "OEBPS/content.opf");
        assert!(opf.contains("<dc:title>Тихий &amp; берег</dc:title>"));
        assert!(opf.contains("<dc:creator opf:role=\"aut\">Анна Лесная</dc:creator>") && opf.contains(">Соавтор<"));
        assert!(opf.contains("calibre:series\" content=\"Берега\"") && opf.contains("series_index\" content=\"2\""));
        assert!(opf.contains("<dc:description>О книге.</dc:description>") && opf.contains("<meta name=\"cover\" content=\"cover-image\"/>"));
        assert!(opf.contains("inkmaiden:source\" content=\"Тихий берег.fb2\"") && opf.contains(">InkMaiden<"));
        // свой же разбор EPUB видит книгу
        let m = crate::meta::epub_meta(&z).unwrap();
        assert_eq!((m.title.as_str(), m.series.as_str(), m.number.as_str(), m.has_cover), ("Тихий & берег", "Берега", "2", true));
        assert!(m.author.contains("Анна Лесная"));
        // главы: титул, часть, 2 главы, сноски
        let ncx = s(&z, "OEBPS/toc.ncx");
        for l in ["Часть 1", "Глава 1 Начало", "Глава 2", "Примечания"] { assert!(ncx.contains(&format!("<text>{l}</text>")), "{l}\n{ncx}") }
        assert!(ncx.find("Часть 1").unwrap() < ncx.find("Глава 1").unwrap());
        assert_eq!(r.chapters, 3);
        assert_eq!(r.notes, 1);
        assert_eq!(r.images, 1);
        assert!(r.cover);
        let all: String = z.entries.iter().filter(|e| e.name.ends_with(".xhtml")).map(|e| String::from_utf8(e.data.clone()).unwrap()).collect();
        for x in ["<strong>жирный</strong>", "<em>курсив</em>", "<p class=\"v\">Строка один</p>", "<p class=\"text-author\">Поэт</p>", "<th colspan=\"2\">Б</th>",
            "style=\"text-align: right\"", "<div class=\"cite\">", "<del>зачёркнуто</del>", "<sup>2</sup>", "<sub>i</sub>", "странное", "href=\"https://example.com\"",
            "<div class=\"epigraph\">", "<h1 class=\"book-title\">Тихий берег</h1>", "Глава 1<br/>Начало", "<img src=\"images/img001.jpg\"", "Текст сноски."] {
            assert!(all.contains(x), "нет {x}");
        }
        // битая ссылка - просто текст; сноска - туда и обратно
        assert!(all.contains("битая</p>") || all.contains(", битая"));
        assert!(all.contains("class=\"noteref\"") && all.contains("notes.xhtml#n1"));
        let notes = s(&z, "OEBPS/notes.xhtml");
        let back = notes.split("note-num\"><a href=\"").nth(1).unwrap().split('"').next().unwrap().to_string();
        let (f, rid) = back.split_once('#').unwrap();
        assert!(s(&z, &format!("OEBPS/{f}")).contains(&format!("id=\"{rid}\"")), "обратная ссылка {back}");
        // ссылка на часть ведёт в её файл
        assert!(all.contains("<a href=\"ch002.xhtml\">часть</a>"), "ссылка на часть");
        // картинка и обложка в архиве и в manifest
        assert!(z.get("OEBPS/images/img001.jpg").is_some() && z.get("OEBPS/images/cover.png").is_some());
        // ровно один id на ссылку-сноску (вторая ссылка на ту же сноску без id)
        assert_eq!(all.matches("id=\"ref-n1\"").count(), 1);
    }

    #[test]
    fn txt_font_and_long_chapter() {
        let mut t = String::from("Глава 1\n\n");
        for i in 0..4000 { t.push_str(&format!("Абзац номер {i} с текстом, достаточно длинным для проверки деления главы на части.\n\n")); }
        t.push_str("Глава 2\n\nКонец.\n");
        let meta = Meta { author: "Иван Петров".into(), title: "Длинная".into(), ..Default::default() };
        let font = vec![FontFile { style: "Regular".into(), data: vec![0, 1, 0, 0, 9], ext: "ttf".into() }, FontFile { style: "Bold".into(), data: vec![0, 1, 0, 0, 8], ext: "ttf".into() }];
        let (bytes, r) = convert(t.as_bytes(), Format::Txt, &meta, &Opts { font_family: "PT Serif".into(), font, ..Default::default() }, &none).unwrap();
        if let Ok(d) = std::env::var("EPUB_OUT") { std::fs::write(format!("{d}/t2.epub"), &bytes).unwrap() }
        let z = open(&bytes);
        let pages = z.entries.iter().filter(|e| e.name.starts_with("OEBPS/ch")).count();
        assert!(pages >= 3, "длинная глава не поделилась: {pages}");
        assert_eq!(r.chapters, 2);
        assert!(r.warnings[0].contains("главы нашлись по заголовкам: 2"));
        let css = s(&z, "OEBPS/style.css");
        assert!(css.contains("font-family: \"PT Serif\"; font-weight: bold") && css.contains("url(fonts/PT_Serif-Regular.ttf)") && css.contains("font-family: \"PT Serif\", serif;"));
        assert!(z.get("OEBPS/fonts/PT_Serif-Bold.ttf").is_some());
        assert!(s(&z, "OEBPS/content.opf").contains("fonts/PT_Serif-Regular.ttf"));
        let m = crate::meta::epub_meta(&z).unwrap();
        assert_eq!((m.title.as_str(), m.author.as_str()), ("Длинная", "Иван Петров"));
        // без обложки - нет страницы обложки
        assert!(z.get("OEBPS/cover.xhtml").is_none());
        // EPUB не переводится
        assert!(convert(&bytes, Format::Epub, &meta, &Opts::default(), &none).is_err());
    }

    #[test]
    fn given_cover_and_no_title() {
        let fb = r#"<FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0"><description><title-info></title-info></description><body><p>Просто текст</p></body></FictionBook>"#;
        let meta = Meta { title: "Из имени".into(), ..Default::default() };
        let (bytes, r) = convert(fb.as_bytes(), Format::Fb2, &meta, &Opts { cover: Some(vec![0xFF, 0xD8, 1, 2]), ..Default::default() }, &none).unwrap();
        if let Ok(d) = std::env::var("EPUB_OUT") { std::fs::write(format!("{d}/t3.epub"), &bytes).unwrap() }
        let z = open(&bytes);
        assert!(r.cover && z.get("OEBPS/cover.xhtml").is_some());
        assert!(s(&z, "OEBPS/content.opf").contains("<dc:title>Из имени</dc:title>"));
        assert!(s(&z, "OEBPS/toc.ncx").contains("<text>Из имени</text>"));
        assert!(s(&z, "OEBPS/ch001.xhtml").contains("Просто текст"));
    }
}
