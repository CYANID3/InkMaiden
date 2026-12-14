//! Проверка файлов шрифтов для читалки: формат, семейство, начертание, русские буквы, переменный ли, толщина,
//! и имя файла на читалке. Используется разделом «Шрифты».
use serde::Serialize;

pub const STYLES: [&str; 4] = ["Regular", "Bold", "Italic", "BoldItalic"];
/// русские буквы, без которых в книгах будут квадратики
const CYR: &str = "АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯабвгдеёжзийклмнопрстуфхцчшщъыьэюя";

/// Что известно о файле шрифта
#[derive(Serialize, Clone, Debug, Default)]
pub struct Info {
    /// ttf / otf; woff, woff2, ttc, bad - читалка не покажет
    pub kind: String,
    pub family: String,
    /// Regular / Bold / Italic / BoldItalic
    pub style: String,
    pub weight: u16,
    pub variable: bool,
    /// сколько русских букв нет в шрифте
    pub cyr_missing: usize,
    pub error: Option<String>,
}

pub fn analyze(data: &[u8]) -> Info {
    let tag = data.get(0..4).unwrap_or(&[]);
    let kind = match tag { b"wOFF" => "woff", b"wOF2" => "woff2", b"ttcf" => "ttc", b"OTTO" => "otf", [0, 1, 0, 0] | b"true" => "ttf", _ => "bad" };
    let mut i = Info { kind: kind.into(), ..Default::default() };
    if kind != "ttf" && kind != "otf" { return i }
    let face = match ttf_parser::Face::parse(data, 0) { Ok(f) => f, Err(e) => { i.kind = "bad".into(); i.error = Some(format!("{e:?}")); return i } };
    let name = |id: u16| face.names().into_iter().filter(|n| n.name_id == id).find_map(|n| n.to_string());
    i.variable = face.is_variable();
    // у переменного шрифта «семейство» - имя толщины по умолчанию («Montserrat Thin»); общее имя - в «типографском семействе»
    let (first, second) = if i.variable { (ttf_parser::name_id::TYPOGRAPHIC_FAMILY, ttf_parser::name_id::FAMILY) } else { (ttf_parser::name_id::FAMILY, ttf_parser::name_id::TYPOGRAPHIC_FAMILY) };
    i.family = name(first).or_else(|| name(second)).unwrap_or_default().trim().to_string();
    // «Семейство Bold» в имени семейства у некоторых шрифтов - убрать хвост, иначе начертания разойдутся по разным семействам
    for t in [" Bold Italic", " BoldItalic", " Italic", " Bold", " Regular", " Book"] {
        if i.family.len() > t.len() && i.family.to_lowercase().ends_with(&t.to_lowercase()) { let n = i.family.len() - t.len(); i.family.truncate(n); }
    }
    i.weight = face.weight().to_number();
    let bold = face.is_bold() || i.weight >= 600;
    let italic = face.is_italic() || face.is_oblique();
    i.style = match (bold, italic) { (true, true) => "BoldItalic", (true, false) => "Bold", (false, true) => "Italic", _ => "Regular" }.into();
    i.cyr_missing = CYR.chars().filter(|c| face.glyph_index(*c).is_none()).count();
    i
}

/// 1.23: можно ли встраивать шрифт в книгу: флаг лицензии в файле (OS/2 fsType); «запрещено» - нет, нет флага - да
pub fn embeddable(data: &[u8]) -> bool {
    ttf_parser::Face::parse(data, 0).map(|f| !matches!(f.permissions(), Some(ttf_parser::Permissions::Restricted))).unwrap_or(false)
}

/// 1.20: окно шрифта - какие наборы знаков в нём есть, чего нет, как он называется внутри
#[derive(Serialize, Clone, Debug, Default)]
pub struct Group { pub name: &'static str, pub total: usize, pub missing: String, pub important: bool }
#[derive(Serialize, Clone, Debug, Default)]
pub struct Coverage { pub groups: Vec<Group>, pub names: Vec<(String, String)>, pub glyphs: u16, pub axes: Vec<String> }
const GROUPS: [(&str, &str, bool); 10] = [
    ("Русские буквы", CYR, true),
    ("Латинские буквы", "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz", true),
    ("Цифры", "0123456789", true),
    ("Знаки препинания", ".,:;!?…-–—()[]«»„“”'\"/", true),
    ("Кыргызские и казахские буквы", "ҢңӨөҮүӘәҒғҚқҰұҺһІі", false),
    ("Украинские и белорусские буквы", "ЄєІіЇїҐґЎў", false),
    ("Буквы с ударениями (европейские)", "ÀÁÂÄÇÈÉÊËÌÍÎÏÑÒÓÔÖÙÚÛÜßàáâäçèéêëìíîïñòóôöùúûü", false),
    ("Греческие буквы", "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρστυφχψω", false),
    ("Знаки и символы", "№§°±×÷€$%&*@#©®™•·→←", false),
    ("Ударение в словарях (комбинируемый знак)", "\u{0301}", false),
];
pub fn coverage(data: &[u8]) -> Result<Coverage, String> {
    let face = ttf_parser::Face::parse(data, 0).map_err(|e| format!("Шрифт не читается: {e:?}"))?;
    let groups = GROUPS.iter().map(|(n, chars, imp)| Group { name: n, total: chars.chars().count(),
        missing: chars.chars().filter(|c| face.glyph_index(*c).is_none()).collect(), important: *imp }).collect();
    let label = |id: u16| match id { 1 => "Семейство", 2 => "Начертание", 4 => "Полное имя", 5 => "Версия", 8 => "Изготовитель", 9 => "Автор", 13 => "Лицензия", 16 => "Типографское семейство", 17 => "Типографское начертание", _ => "" };
    let mut names: Vec<(String, String)> = vec![];
    for id in [1u16, 2, 16, 17, 4, 8, 9, 5, 13] {
        if let Some(v) = face.names().into_iter().filter(|n| n.name_id == id).find_map(|n| n.to_string()) {
            let v: String = v.trim().chars().take(240).collect();
            if !v.is_empty() && !names.iter().any(|(_, x)| *x == v) { names.push((label(id).to_string(), v)) }
        }
    }
    let axes = face.variation_axes().into_iter().map(|a| format!("{} {}-{}", a.tag, a.min_value, a.max_value)).collect();
    Ok(Coverage { groups, names, glyphs: face.number_of_glyphs(), axes })
}

/// Имя файла на читалке: одно семейство - одно имя, «PTSerif-Bold.ttf»
pub fn target(family: &str, style: &str, ext: &str) -> String {
    let fam: String = family.chars().filter(|c| c.is_alphanumeric() || *c == '_').collect();
    format!("{}-{style}.{ext}", if fam.is_empty() { "Font".into() } else { fam })
}

#[derive(Serialize)]
pub struct Check { pub st: &'static str, pub t: String, #[serde(skip_serializing_if = "Option::is_none")] pub s: Option<String> }
fn ok(t: &str) -> Check { Check { st: "ok", t: t.into(), s: None } }
fn warn(t: &str, s: &str) -> Check { Check { st: "warn", t: t.into(), s: Some(s.into()) } }
fn bad(t: &str, s: &str) -> Check { Check { st: "bad", t: t.into(), s: Some(s.into()) } }

/// Проверки семейства по его файлам
pub fn checks(files: &[(String, Info)]) -> Vec<Check> {
    let mut out = vec![];
    let good: Vec<&(String, Info)> = files.iter().filter(|(_, i)| i.kind == "ttf" || i.kind == "otf").collect();
    for (n, i) in files.iter().filter(|(_, i)| i.kind != "ttf" && i.kind != "otf") {
        out.push(match i.kind.as_str() {
            "woff" | "woff2" => bad(&format!("Шрифт для сайтов ({})", i.kind.to_uppercase()), &format!("{n}: читалка его не покажет. Найдите этот же шрифт в формате TTF или OTF")),
            "ttc" => bad("Сборник шрифтов в одном файле (TTC)", &format!("{n}: читалка такие не берёт. Нужны отдельные файлы TTF - обычный, жирный, курсив")),
            _ => bad("Это не шрифт или файл повреждён", n),
        });
    }
    if good.is_empty() { return out }
    let kinds: Vec<String> = { let mut k: Vec<String> = good.iter().map(|(_, i)| i.kind.to_uppercase()).collect(); k.sort(); k.dedup(); k };
    out.insert(0, ok(&format!("Читалка его откроет (формат {})", kinds.join(", "))));
    let miss = good.iter().map(|(_, i)| i.cyr_missing).max().unwrap_or(0);
    out.push(if miss == 0 { ok("Русский текст покажет полностью, с «ё»") }
        else if miss >= 60 { bad("Нет русских букв", "в книгах вместо текста будут квадратики - для русских книг не подойдёт") }
        else { warn(&format!("Нет некоторых русских букв ({miss})"), "на их месте в книгах будут квадратики - чаще всего это «ё»") });
    let have: std::collections::HashSet<&str> = good.iter().map(|(_, i)| i.style.as_str()).collect();
    if good.iter().any(|(_, i)| i.variable) {
        out.push(warn("Одна толщина на всё", "это «переменный» шрифт: читалка покажет только одну толщину, без настоящего жирного"));
    } else {
        let missing: Vec<&str> = [("Bold", "жирного"), ("Italic", "курсива"), ("BoldItalic", "жирного курсива")].iter()
            .filter(|(k, _)| !have.contains(k)).map(|(_, t)| *t).collect();
        if missing.is_empty() { out.push(ok("Есть жирный и курсив")) }
        else if missing.len() == 3 { out.push(warn("Нет жирного и курсива", "выделенные места в книгах будут обычным шрифтом")) }
        else { out.push(warn(&format!("Нет {}", missing.join(" и ")), "эти места в книгах будут обычным шрифтом")) }
    }
    if have.len() < good.len() { out.push(warn("Есть лишние файлы", "несколько файлов одинаковые по виду - на читалку уйдёт один")) }
    if good.iter().any(|(_, i)| i.style == "Regular" && i.weight > 0 && i.weight < 350) { out.push(warn("Тонкий шрифт", "на экране читалки может выглядеть бледно")) }
    out
}
pub fn worst(c: &[Check]) -> &'static str { if c.iter().any(|c| c.st == "bad") { "bad" } else if c.iter().any(|c| c.st == "warn") { "warn" } else { "ok" } }


#[cfg(test)]
mod tests {
    use super::*;
    static SET_ZIP: &[u8] = include_bytes!("../../../app/fonts-set.zip");
    #[test]
    fn set_is_valid() {
        let mut z = zip::ZipArchive::new(std::io::Cursor::new(SET_ZIP)).unwrap();
        let mut s = String::new(); std::io::Read::read_to_string(&mut z.by_name("set.json").unwrap(), &mut s).unwrap();
        let m: Vec<serde_json::Value> = serde_json::from_str(&s).unwrap(); assert_eq!(m.len(), 6);
        for v in m {
            let fam = v["fam"].as_str().unwrap();
            let mut files = vec![];
            for st in STYLES {
                let n = format!("{fam}/{}", target(fam, st, "ttf"));
                let mut f = z.by_name(&n).unwrap_or_else(|_| panic!("{n}"));
                let mut b = vec![]; std::io::Read::read_to_end(&mut f, &mut b).unwrap();
                let i = analyze(&b);
                assert_eq!(i.style, st, "{n}"); assert_eq!(i.cyr_missing, 0, "{n}"); assert!(!i.variable); assert_eq!(i.family, fam, "{n}");
                files.push((n, i));
            }
            assert_eq!(worst(&checks(&files)), "ok", "{fam}");
        }
    }
    #[test]
    fn rejects_web_fonts() { assert_eq!(analyze(b"wOF2xxxx").kind, "woff2"); assert_eq!(analyze(b"ttcfxxxx").kind, "ttc"); assert_eq!(analyze(b"PK\x03\x04").kind, "bad"); assert_eq!(analyze(b"\0\x01\0\0junk").kind, "bad"); }
    #[test]
    fn names() { assert_eq!(target("PT Serif", "BoldItalic", "ttf"), "PTSerif-BoldItalic.ttf"); assert_eq!(target("Source Serif 4", "Regular", "otf"), "SourceSerif4-Regular.otf"); assert_eq!(target("???", "Bold", "ttf"), "Font-Bold.ttf"); }
    #[test]
    fn partial_family() {
        let i = |st: &str| Info { kind: "ttf".into(), family: "X".into(), style: st.into(), weight: 400, ..Default::default() };
        let c = checks(&[("a".into(), i("Regular"))]); assert_eq!(worst(&c), "warn");
        assert!(c.iter().any(|c| c.t == "Нет жирного и курсива"));
        let mut thin = i("Regular"); thin.weight = 200; let c = checks(&[("a".into(), thin), ("b".into(), i("Bold")), ("c".into(), i("Italic")), ("d".into(), i("BoldItalic"))]);
        assert!(c.iter().any(|c| c.t == "Тонкий шрифт"));
        let mut nocyr = i("Regular"); nocyr.cyr_missing = 66; assert_eq!(worst(&checks(&[("a".into(), nocyr)])), "bad");
    }
}
