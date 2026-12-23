//! Adobe/Resolve `.cube` 3D LUTs: `LUT_3D_SIZE N`, optional `TITLE`,
//! `DOMAIN_MIN` and `DOMAIN_MAX`, then N³ lines of "r g b" with red varying
//! fastest (the same layout as `Lut`).

use crate::color::{Lut, Rgb};

const MAX_CUBE_SIZE: usize = 129;

#[derive(Debug, Clone, PartialEq)]
pub struct Cube {
    pub lut: Lut,
    pub title: Option<String>,
    pub domain_min: Rgb,
    pub domain_max: Rgb,
}

impl Cube {
    /// For the live preview, read by `parseCube` in `src/shared/cube.ts`. In bytes because a
    /// cube may hold millions of numbers: the size and the domain (`f64`), then the nodes (`f32`).
    pub fn to_bytes(&self) -> Vec<u8> {
        let head = [self.lut.size as f64].into_iter().chain(self.domain_min).chain(self.domain_max);
        let head = head.flat_map(f64::to_le_bytes);
        head.chain(self.lut.data.iter().flat_map(|v| v.to_le_bytes())).collect()
    }
}

fn number(text: &str) -> Option<f64> {
    text.parse().ok().filter(|v: &f64| v.is_finite())
}

fn triplet(parts: &[&str], line: usize) -> Result<Rgb, String> {
    let parts: [&str; 3] =
        parts.try_into().map_err(|_| format!("Linha {line}: esperava três números."))?;
    let values = parts.map(number);
    if values.contains(&None) {
        return Err(format!("Linha {line}: número inválido."));
    }
    Ok(values.map(Option::unwrap_or_default))
}

/// The error is the reason, for the person who picked the file.
pub fn parse_cube(text: &str) -> Result<Cube, String> {
    let mut size: usize = 0;
    let mut title = None;
    let mut domain_min = [0.0; 3];
    let mut domain_max = [1.0; 3];
    let mut data: Vec<f32> = Vec::new();

    for (i, line) in text.trim_start_matches('\u{feff}').lines().enumerate() {
        let (line, n) = (line.trim(), i + 1);
        if line.is_empty() || line.starts_with('#') {
            continue;
        }
        let parts: Vec<&str> = line.split_whitespace().collect();
        let (keyword, values) = (parts[0].to_uppercase(), &parts[1..]);

        if keyword.starts_with(|c: char| matches!(c, '-' | '+' | '.') || c.is_ascii_digit()) {
            if size == 0 {
                return Err("LUT_3D_SIZE precisa vir antes dos dados.".into());
            }
            if data.len() >= size.pow(3) * 3 {
                return Err("O arquivo tem mais linhas de dados que o tamanho declarado.".into());
            }
            data.extend(triplet(&parts, n)?.map(|v| v as f32));
            continue;
        }
        match keyword.as_str() {
            "TITLE" => {
                let name = line[5..].trim();
                let name = name.strip_prefix('"').unwrap_or(name);
                let name = name.strip_suffix('"').unwrap_or(name);
                title = (!name.is_empty()).then(|| name.to_owned());
            }
            "LUT_3D_SIZE" => {
                if size != 0 {
                    return Err("LUT_3D_SIZE aparece duas vezes.".into());
                }
                size = values
                    .first()
                    .and_then(|v| number(v))
                    .filter(|v| v.fract() == 0.0 && (2.0..=MAX_CUBE_SIZE as f64).contains(v))
                    .ok_or(format!("Tamanho de LUT não suportado (de 2 a {MAX_CUBE_SIZE})."))?
                    as usize;
            }
            "LUT_1D_SIZE" => {
                return Err("LUTs 1D não são suportadas; use uma LUT 3D.".into());
            }
            "DOMAIN_MIN" => domain_min = triplet(values, n)?,
            "DOMAIN_MAX" => domain_max = triplet(values, n)?,
            "LUT_3D_INPUT_RANGE" => match values {
                [lo, hi, ..] if number(lo).is_some() && number(hi).is_some() => {
                    domain_min = [number(lo).unwrap_or_default(); 3];
                    domain_max = [number(hi).unwrap_or_default(); 3];
                }
                _ => return Err(format!("Linha {n}: intervalo inválido.")),
            },
            // Other keywords (LUT_IN_VIDEO_RANGE...) do not change the colors here.
            _ => {}
        }
    }

    if size == 0 {
        return Err("Não é um arquivo .cube 3D (falta LUT_3D_SIZE).".into());
    }
    let (count, expected) = (data.len() / 3, size.pow(3));
    if count != expected {
        return Err(format!("O arquivo tem {count} linhas de dados; esperava {expected}."));
    }
    if domain_min.iter().zip(domain_max).any(|(min, max)| *min >= max) {
        return Err("DOMAIN_MIN precisa ser menor que DOMAIN_MAX.".into());
    }
    Ok(Cube { lut: Lut { size, data }, title, domain_min, domain_max })
}

/// Looks a color up in the cube, mapping it from the cube's domain first.
pub fn sample_cube(cube: &Cube, c: Rgb) -> Rgb {
    let (min, max) = (cube.domain_min, cube.domain_max);
    cube.lut.sample([0, 1, 2].map(|i| (c[i] - min[i]) / (max[i] - min[i])))
}

#[cfg(test)]
mod tests {
    use super::*;

    const IDENTITY: &str = "LUT_3D_SIZE 2\n0 0 0\n1 0 0\n0 1 0\n1 1 0\n0 0 1\n1 0 1\n0 1 1\n1 1 1";

    fn sampled(cube: &Cube, c: Rgb) -> Rgb {
        sample_cube(cube, c).map(|v| (v * 1e6).round() / 1e6)
    }

    #[test]
    fn reads_size_title_domain_and_data_skipping_comments_and_blank_lines() {
        let cube = parse_cube(&format!(
            "# made by hand\nTITLE \"Teste\"\n\nDOMAIN_MIN 0 0 0\nDOMAIN_MAX 1 1 1\n{IDENTITY}\n"
        ))
        .unwrap();
        assert_eq!((cube.lut.size, cube.title.as_deref()), (2, Some("Teste")));
        assert_eq!(cube.lut.data[3..6], [1.0, 0.0, 0.0]);
        assert_eq!(sampled(&cube, [0.3, 0.6, 0.9]), [0.3, 0.6, 0.9]);
    }

    #[test]
    fn accepts_windows_line_endings_and_an_input_range() {
        let text = format!("LUT_3D_INPUT_RANGE 0 2\r\n{}", IDENTITY.replace('\n', "\r\n"));
        let cube = parse_cube(&text).unwrap();
        assert_eq!(cube.domain_max, [2.0; 3]);
        assert_eq!(sampled(&cube, [1.0; 3]), [0.5; 3]);
    }

    #[test]
    fn packs_the_cube_for_the_page() {
        let cube = parse_cube(&format!("DOMAIN_MAX 1 2 3\n{IDENTITY}")).unwrap();
        let bytes = cube.to_bytes();
        assert_eq!(bytes.len(), 7 * 8 + 24 * 4);
        let (head, nodes) = bytes.split_at(56);
        let head: Vec<_> = head.as_chunks().0.iter().map(|b| f64::from_le_bytes(*b)).collect();
        assert_eq!(head, [2.0, 0.0, 0.0, 0.0, 1.0, 2.0, 3.0]);
        assert_eq!(nodes[12..16], 1f32.to_le_bytes());
    }

    #[test]
    fn rejects_invalid_files_with_the_reason() {
        for (text, reason) in [
            ("", "falta LUT_3D_SIZE"),
            ("LUT_1D_SIZE 16", "LUTs 1D"),
            ("LUT_3D_SIZE 1", "Tamanho"),
            ("LUT_3D_SIZE 500", "Tamanho"),
            ("LUT_3D_SIZE", "Tamanho"),
            ("LUT_3D_SIZE 2\nLUT_3D_SIZE 2", "duas vezes"),
            ("0 0 0\nLUT_3D_SIZE 2", "antes dos dados"),
            ("LUT_3D_SIZE 2\n0 0 0", "esperava 8"),
            (&format!("{IDENTITY}\n1 1 1"), "mais linhas"),
            ("LUT_3D_SIZE 2\n0 0 x", "número inválido"),
            ("LUT_3D_SIZE 2\n0 0 1e999", "número inválido"),
            ("LUT_3D_SIZE 2\n0 0", "três números"),
            ("LUT_3D_INPUT_RANGE 0", "intervalo inválido"),
            (&format!("DOMAIN_MIN 1 1 1\nDOMAIN_MAX 0 0 0\n{IDENTITY}"), "DOMAIN_MIN"),
        ] {
            let error = parse_cube(text).unwrap_err();
            assert!(error.contains(reason), "{text:?}: {error}");
        }
    }
}
