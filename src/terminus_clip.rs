//! Terminus (R1): a imagem colada. A da área de transferência só existia para o
//! quadro de feedback (`feedbackPasteImage`); aqui ela vira um arquivo numa
//! pasta do mod, como no Terminus em Electron (src/main/attachments.mjs): o
//! terminal recebe o caminho, e o agente abre a imagem por ele.
//!
//! Conferida pelos bytes, não pelo nome: PNG, JPG, GIF e WebP ficam como vieram;
//! BMP (o que o Windows dá sem PNG), TIFF (o do Mac) e o resto que o app lê
//! viram PNG (o Electron sempre grava PNG, e o Claude não lê BMP). Até 25 MB.

use herdr_shell::{HostModule, HostValue};
use serde_json::{Value, json};
use std::borrow::Cow;
use std::time::{SystemTime, UNIX_EPOCH};

/// O maior anexo (o ATTACH_MAX do Electron).
pub const MAX_IMAGE: usize = 25 * 1024 * 1024;

const EMPTY: &str = "a imagem veio vazia";
const TOO_BIG: &str = "imagem grande demais (máx. 25 MB)";
const NOT_IMAGE: &str = "só dá para colar imagem (PNG, JPG, GIF, WebP ou BMP)";

pub fn register(m: HostModule) -> HostModule {
    m.async_function("pasteImage", |a| {
        let dir = a.string(0)?.to_owned();
        // na thread da janela, onde a área de transferência está; gravar fica para depois
        let bytes = herdr_shell::with_current_app(|cx| {
            cx.read_from_clipboard()?.entries().iter().find_map(|e| match e {
                gpui::ClipboardEntry::Image(i) => Some(i.bytes.clone()),
                _ => None,
            })
        })
        .flatten();
        Ok(super::blocking(move || Ok(bytes.map_or(HostValue::Null, |b| crate::mods::to_host(&save(&dir, &b, SystemTime::now()))))))
    })
}

/// O tipo pela assinatura dos bytes (o `imageExt` do Electron).
pub fn image_ext(b: &[u8]) -> Option<&'static str> {
    if b.len() > 8 && b[0] == 0x89 && &b[1..4] == b"PNG" {
        Some("png")
    } else if b.len() > 3 && b[..3] == [0xff, 0xd8, 0xff] {
        Some("jpg")
    } else if b.len() > 6 && &b[..3] == b"GIF" {
        Some("gif")
    } else if b.len() > 12 && &b[..4] == b"RIFF" && &b[8..12] == b"WEBP" {
        Some("webp")
    } else if b.len() > 2 && &b[..2] == b"BM" {
        Some("bmp")
    } else {
        None
    }
}

fn to_png(bytes: &[u8]) -> Option<Vec<u8>> {
    let image = image::load_from_memory(bytes).ok()?;
    let mut png = std::io::Cursor::new(Vec::new());
    image.write_to(&mut png, image::ImageFormat::Png).ok()?;
    Some(png.into_inner())
}

/// O dia (ano, mês, dia) de um número de dias desde 1970 (o algoritmo de Howard Hinnant).
fn civil(days: i64) -> (i64, u32, u32) {
    let z = days + 719_468;
    let era = (if z >= 0 { z } else { z - 146_096 }) / 146_097;
    let doe = (z - era * 146_097) as u64;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = (doy - (153 * mp + 2) / 5 + 1) as u32;
    let m = (if mp < 10 { mp + 3 } else { mp - 9 }) as u32;
    let y = yoe as i64 + era * 400;
    (if m <= 2 { y + 1 } else { y }, m, d)
}

/// `20251209-170640`: a hora UTC como o Electron põe no nome (toISOString sem `-`, `:` e o resto).
fn stamp(now: SystemTime) -> String {
    let secs = now.duration_since(UNIX_EPOCH).map(|d| d.as_secs() as i64).unwrap_or(0);
    let (y, m, d) = civil(secs.div_euclid(86_400));
    let t = secs.rem_euclid(86_400);
    format!("{y:04}{m:02}{d:02}-{:02}{:02}{:02}", t / 3600, t / 60 % 60, t % 60)
}

/// Quatro letras e números, como o `Math.random().toString(36).slice(2, 6)` do Electron.
fn suffix(now: SystemTime) -> String {
    let nanos = now.duration_since(UNIX_EPOCH).map(|d| d.as_nanos()).unwrap_or(0);
    let mut x = (nanos as u64) ^ (u64::from(std::process::id()) << 32) ^ 0x9e37_79b9_7f4a_7c15;
    // um passo de splitmix64 espalha os bits
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58_476d_1ce4_e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d0_49bb_1331_11eb);
    x ^= x >> 31;
    const DIGITS: &[u8] = b"0123456789abcdefghijklmnopqrstuvwxyz";
    (0..4).map(|i| DIGITS[((x >> (i * 8)) % 36) as usize] as char).collect()
}

/// Grava a imagem em `dir`: `{ ok, path, size }` ou `{ error }`, as frases do Electron.
pub fn save(dir: &str, bytes: &[u8], now: SystemTime) -> Value {
    if bytes.is_empty() {
        return json!({ "error": EMPTY });
    }
    let (bytes, ext): (Cow<[u8]>, &str) = match image_ext(bytes) {
        Some(ext @ ("png" | "jpg" | "gif" | "webp")) => (Cow::Borrowed(bytes), ext),
        Some(_) => to_png(bytes).map_or((Cow::Borrowed(bytes), "bmp"), |png| (Cow::Owned(png), "png")),
        None => match to_png(bytes) {
            Some(png) => (Cow::Owned(png), "png"),
            None => return json!({ "error": NOT_IMAGE }),
        },
    };
    if bytes.len() > MAX_IMAGE {
        return json!({ "error": TOO_BIG });
    }
    let written = (|| -> Result<std::path::PathBuf, String> {
        let dir = super::files::writable(dir)?;
        std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        let path = dir.join(format!("imagem-{}-{}.{ext}", stamp(now), suffix(now)));
        std::fs::write(&path, &bytes).map_err(|e| e.to_string())?;
        Ok(path)
    })();
    match written {
        Ok(path) => json!({ "ok": true, "path": path.to_string_lossy(), "size": bytes.len() }),
        Err(e) => json!({ "error": format!("não consegui salvar a imagem: {e}") }),
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    fn encoded(format: image::ImageFormat) -> Vec<u8> {
        let img = image::DynamicImage::ImageRgb8(image::RgbImage::from_pixel(2, 2, image::Rgb([200, 10, 10])));
        let mut out = std::io::Cursor::new(Vec::new());
        img.write_to(&mut out, format).unwrap();
        out.into_inner()
    }

    #[test]
    fn image_bytes_are_known_by_their_signature() {
        assert_eq!(image_ext(&encoded(image::ImageFormat::Png)), Some("png"));
        assert_eq!(image_ext(b"\xff\xd8\xff\xe0\x00\x10JFIF"), Some("jpg"));
        assert_eq!(image_ext(b"GIF89a\x01\x00"), Some("gif"));
        assert_eq!(image_ext(b"RIFF\x24\x00\x00\x00WEBPVP8 "), Some("webp"));
        assert_eq!(image_ext(&encoded(image::ImageFormat::Bmp)), Some("bmp"));
        assert_eq!(image_ext(b"PK\x03\x04 um zip"), None);
        assert_eq!(image_ext(b"BM"), None, "too short");
    }

    #[test]
    fn the_time_in_the_name_is_utc_like_to_iso_string() {
        assert_eq!(stamp(UNIX_EPOCH), "19700101-000000");
        assert_eq!(stamp(UNIX_EPOCH + Duration::from_secs(1_765_300_000)), "20251209-170640");
        assert_eq!(stamp(UNIX_EPOCH + Duration::from_secs(951_782_400)), "20000229-000000");
        let s = suffix(SystemTime::now());
        assert!(s.len() == 4 && s.bytes().all(|b| b.is_ascii_digit() || b.is_ascii_lowercase()), "{s}");
    }

    #[test]
    fn a_pasted_image_is_saved_as_the_electron_app_does() {
        let dir = std::env::home_dir().unwrap().join(format!(".terminus-r1-clip-{}", std::process::id()));
        let at = dir.to_str().unwrap();
        let now = UNIX_EPOCH + Duration::from_secs(1_765_300_000);
        // PNG como veio
        let png = encoded(image::ImageFormat::Png);
        let r = save(at, &png, now);
        assert_eq!(r["ok"], true, "{r}");
        let path = std::path::PathBuf::from(r["path"].as_str().unwrap());
        let name = path.file_name().unwrap().to_string_lossy().into_owned();
        assert!(name.starts_with("imagem-20251209-170640-") && name.ends_with(".png") && name.len() == "imagem-20251209-170640-xxxx.png".len(), "{name}");
        assert_eq!(std::fs::read(&path).unwrap(), png);
        assert_eq!(r["size"], png.len());
        // BMP e TIFF viram PNG
        for format in [image::ImageFormat::Bmp, image::ImageFormat::Tiff] {
            let r = save(at, &encoded(format), now);
            let saved = std::fs::read(r["path"].as_str().unwrap()).unwrap();
            assert!(r["path"].as_str().unwrap().ends_with(".png") && image_ext(&saved) == Some("png"), "{format:?}: {r}");
        }
        // o que não é imagem, o vazio e o grande demais
        assert_eq!(save(at, b"isto nao e imagem", now), json!({ "error": NOT_IMAGE }));
        assert_eq!(save(at, b"", now), json!({ "error": EMPTY }));
        let mut big = b"\x89PNG\r\n\x1a\n".to_vec();
        big.resize(MAX_IMAGE + 1, 0);
        assert_eq!(save(at, &big, now), json!({ "error": TOO_BIG }));
        // fora da pasta pessoal não grava
        #[cfg(windows)]
        let outside = "C:\\terminus-r1-outside";
        #[cfg(unix)]
        let outside = "/terminus-r1-outside";
        assert!(save(outside, &png, now)["error"].as_str().unwrap().starts_with("não consegui salvar a imagem"));
        std::fs::remove_dir_all(dir).unwrap();
    }
}
