//! 1.23: картинки книги для EPUB-копии - не больше 1600×2000 и 1 МБ, иначе уменьшить в JPEG.

/// Картинки для читалки: больше 1600×2000 или тяжелее 1 МБ - уменьшить и сохранить JPEG (прозрачное - на белом)
pub fn fit_image(d: &[u8], kind: &str) -> Option<(Vec<u8>, &'static str, &'static str)> {
    if kind == "gif" { return None }
    let img = image::load_from_memory(d).ok()?;
    let big = img.width() > 1600 || img.height() > 2000;
    if !big && d.len() <= 1 << 20 { return None }
    let img = if big { img.resize(1600, 2000, image::imageops::FilterType::Lanczos3) } else { img };
    let rgba = img.to_rgba8();
    let mut rgb = image::RgbImage::new(rgba.width(), rgba.height());
    for (x, y, p) in rgba.enumerate_pixels() {
        let a = p[3] as u32;
        let mix = |c: u8| ((c as u32 * a + 255 * (255 - a)) / 255) as u8;
        rgb.put_pixel(x, y, image::Rgb([mix(p[0]), mix(p[1]), mix(p[2])]));
    }
    let mut out = std::io::Cursor::new(vec![]);
    image::codecs::jpeg::JpegEncoder::new_with_quality(&mut out, 85).encode_image(&rgb).ok()?;
    let out = out.into_inner();
    (big || out.len() < d.len()).then_some((out, "jpg", "image/jpeg"))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn big_image_shrinks() {
        let img = image::RgbImage::from_pixel(3000, 1000, image::Rgb([200, 10, 10]));
        let mut png = std::io::Cursor::new(vec![]);
        img.write_to(&mut png, image::ImageFormat::Png).unwrap();
        let (j, ext, _) = fit_image(&png.into_inner(), "png").unwrap();
        assert_eq!(ext, "jpg");
        let r = image::load_from_memory(&j).unwrap();
        assert!(r.width() <= 1600 && r.height() <= 2000);
        let small = image::RgbImage::from_pixel(10, 10, image::Rgb([1, 2, 3]));
        let mut p = std::io::Cursor::new(vec![]);
        small.write_to(&mut p, image::ImageFormat::Png).unwrap();
        assert!(fit_image(&p.into_inner(), "png").is_none());
    }
}
