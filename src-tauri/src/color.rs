//! The color math: operations baked into a 3D LUT, tetrahedral interpolation,
//! vignette and rounding.
//!
//! The live preview does the same math in TypeScript (`src/shared/lut.ts`,
//! `vignette.ts`, `process.ts` and `presets/operations.ts`). Both sides are
//! tested against `fixtures/compat.json`, recorded from the Electron version:
//! a change on one side only breaks a test.

use crate::cube::{Cube, sample_cube};
use crate::presets::{Operation, Preset, Vignette};

pub type Rgb = [f64; 3];

const DEFAULT_LUT_SIZE: usize = 33;

/// Largest channel gain of white balance at ±1.
const WB_STRENGTH: f64 = 0.15;

/// Rec. 601, as in the approved dark.py script.
fn luma(c: Rgb) -> f64 {
    c[0] * 0.299 + c[1] * 0.587 + c[2] * 0.114
}

/// Blends the value with a smoothstep S-curve (amount > 0) or away from it
/// (amount < 0). Outside [0, 1] it continues in a straight line with the
/// curve's slope at the edge, so there is no kink for the LUT to smear.
fn curve(v: f64, amount: f64) -> f64 {
    if v < 0.0 {
        v * (1.0 - amount)
    } else if v > 1.0 {
        1.0 + (v - 1.0) * (1.0 - amount)
    } else {
        let s = v * v * (3.0 - 2.0 * v);
        v + amount * (s - v)
    }
}

/// Applies one operation to a color in [0, 1] (values may leave the range; clipping is last).
fn apply_operation(c: Rgb, op: &Operation) -> Rgb {
    match *op {
        Operation::WhiteBalance { temperature, tint } => {
            let (t, g) = (temperature * WB_STRENGTH, tint * WB_STRENGTH);
            [c[0] * (1.0 + t), c[1] * (1.0 - g), c[2] * (1.0 - t)]
        }
        Operation::Exposure { stops } => {
            let k = 2f64.powf(stops);
            c.map(|v| v * k)
        }
        Operation::Contrast { amount } => c.map(|v| curve(v, amount)),
        Operation::Saturation { amount } => {
            let l = luma(c);
            c.map(|v| l + (v - l) * amount)
        }
        Operation::Gamma { gamma, gain } => c.map(|v| v.max(0.0).powf(gamma) * gain),
        Operation::ShadowTint { rgb } => {
            let k = 1.0 - luma(c);
            [c[0] + k * rgb[0], c[1] + k * rgb[1], c[2] + k * rgb[2]]
        }
        Operation::Fade { black, white } => {
            let span = white - black;
            c.map(|v| black + v * span)
        }
    }
}

/// 3D lookup table: `size`³ nodes over [0, 1]³, RGB triplets stored with red
/// varying fastest (the `.cube` order). Values are not clipped: clipping
/// happens after the vignette.
#[derive(Debug, Clone, PartialEq)]
pub struct Lut {
    pub size: usize,
    pub data: Vec<f32>,
}

impl Lut {
    pub fn compile(size: usize, transform: impl Fn(Rgb) -> Rgb) -> Self {
        let step = 1.0 / (size - 1) as f64;
        let mut data = Vec::with_capacity(size.pow(3) * 3);
        for b in 0..size {
            for g in 0..size {
                for r in 0..size {
                    let node = [r as f64 * step, g as f64 * step, b as f64 * step];
                    data.extend(transform(node).map(|v| v as f32));
                }
            }
        }
        Self { size, data }
    }

    /// Tetrahedral interpolation at a color in [0, 1].
    pub fn sample(&self, c: Rgb) -> Rgb {
        let n = (self.size - 1) as f64;
        let at = c.map(|v| {
            let f = v.clamp(0.0, 1.0) * n;
            let node = f.floor().min(n - 1.0);
            (node as usize, f - node)
        });
        self.interpolate(at.map(|a| a.0), at.map(|a| a.1))
    }

    /// Shared core: a corner and fractional offsets in [0, 1]. The cube around the point is split
    /// in 6 tetrahedra along its main diagonal; each result is a weighted sum of 4 corners.
    #[inline(always)]
    fn interpolate(&self, node: [usize; 3], [dr, dg, db]: Rgb) -> Rgb {
        let (sr, sg, sb) = (3, 3 * self.size, 3 * self.size * self.size);
        // Weights and offsets of the corners visited along the chosen path.
        let (w0, w1, w2, w3, o1, o2) = if dr >= dg {
            if dg >= db {
                (1.0 - dr, dr - dg, dg - db, db, sr, sr + sg)
            } else if dr >= db {
                (1.0 - dr, dr - db, db - dg, dg, sr, sr + sb)
            } else {
                (1.0 - db, db - dr, dr - dg, dg, sb, sb + sr)
            }
        } else if db >= dg {
            (1.0 - db, db - dg, dg - dr, dr, sb, sb + sg)
        } else if db >= dr {
            (1.0 - dg, dg - db, db - dr, dr, sg, sg + sb)
        } else {
            (1.0 - dg, dg - dr, dr - db, db, sg, sg + sr)
        };
        let o3 = sr + sg + sb;
        let base = node[0] * sr + node[1] * sg + node[2] * sb;
        let corners = &self.data[base..base + o3 + 3];
        let at = |offset: usize| f64::from(corners[offset]);
        [0, 1, 2].map(|c| w0 * at(c) + w1 * at(c + o1) + w2 * at(c + o2) + w3 * at(c + o3))
    }
}

/// Darkening factor at pixel (x, y) of a w×h image. The radius is normalized
/// per axis (1 at the middle of each edge, about 1.41 at the corners), so the
/// vignette follows the image's aspect ratio and does not depend on its size.
fn vignette_factor(x: f64, y: f64, w: f64, h: f64, v: &Vignette) -> f64 {
    let nx = (x - w / 2.0) / (w / 2.0);
    let ny = (y - h / 2.0) / (h / 2.0);
    let over = (nx * nx + ny * ny).sqrt() - v.start;
    if over > 0.0 { 1.0 - v.amount * over.powf(v.power) } else { 1.0 }
}

/// Clips and truncates, as `(clip(a, 0, 1) * 255).astype(uint8)`.
fn to_byte(v: f64) -> u8 {
    if v <= 0.0 {
        0
    } else if v >= 1.0 {
        255
    } else {
        (v * 255.0) as u8
    }
}

/// Size of the LUT for a cube of `size` nodes: the first multiple of its grid with at least the
/// default resolution. Every node of the cube is a node of the LUT, so nothing is lost.
fn lut_size(size: usize) -> usize {
    (size - 1) * (DEFAULT_LUT_SIZE - 1).div_ceil(size - 1) + 1
}

/// Whether versions up to 0.2.0 used another size, which blurred the cube.
pub fn lut_size_changed(size: usize) -> bool {
    lut_size(size) != size.max(DEFAULT_LUT_SIZE)
}

/// Everything needed to edit a photo with a preset.
#[derive(Debug)]
pub struct Compiled {
    lut: Lut,
    vignette: Option<Vignette>,
    /// Written into the metadata of the edited photos.
    pub mark: String,
}

impl Compiled {
    /// The preset's color chain (imported cube, then operations) baked into one LUT.
    pub fn new(preset: &Preset, cube: Option<&Cube>) -> Self {
        let operations = |c: Rgb| preset.operations.iter().fold(c, apply_operation);
        let lut = match cube {
            Some(cube) => {
                Lut::compile(lut_size(cube.lut.size), |c| operations(sample_cube(cube, c)))
            }
            None => Lut::compile(DEFAULT_LUT_SIZE, operations),
        };
        Self { lut, vignette: preset.vignette.clone(), mark: preset.mark() }
    }

    /// LUT, vignette, clipping and truncation in one pass over packed 8-bit RGB, in place.
    pub fn apply(&self, pixels: &mut [u8], width: usize, height: usize) {
        assert_eq!(pixels.len(), width * height * 3, "pixel buffer does not match the size");
        // Per 8-bit level: the lower LUT node and the fractional offset.
        let n = (self.lut.size - 1) as f64;
        let levels: [(usize, f64); 256] = std::array::from_fn(|v| {
            let f = (v as f64 / 255.0) * n;
            let node = f.floor().min(n - 1.0);
            (node as usize, f - node)
        });
        let (w, h) = (width as f64, height as f64);
        for (y, row) in pixels.chunks_exact_mut((width * 3).max(1)).enumerate() {
            for (x, px) in row.as_chunks_mut::<3>().0.iter_mut().enumerate() {
                let at = px.map(|v| levels[usize::from(v)]);
                let color = self.lut.interpolate(at.map(|a| a.0), at.map(|a| a.1));
                let k = match &self.vignette {
                    Some(v) => vignette_factor(x as f64, y as f64, w, h, v),
                    None => 1.0,
                };
                *px = color.map(|v| to_byte(v * k));
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::cube::parse_cube;
    use crate::presets::built_in;
    use crate::presets::test_support::compat;

    fn close(got: Rgb, want: Rgb, by: f64) {
        assert!(got.iter().zip(want).all(|(g, w)| (g - w).abs() < by), "{got:?} != {want:?}");
    }

    #[test]
    fn gives_the_colors_of_the_electron_version() {
        let compat = compat();
        let cube = parse_cube(&compat.cube).unwrap();
        for case in &compat.presets {
            let preset = &case.preset;
            let compiled = Compiled::new(preset, preset.cube.as_ref().map(|_| &cube));
            assert_eq!(compiled.mark, case.mark);
            assert_eq!(compiled.lut.size, case.lut_size);
            let nodes: Vec<f32> = compiled.lut.data.iter().step_by(1009).copied().collect();
            assert_eq!(nodes, case.nodes, "{}", preset.id);
            let mut pixels = compat.input.clone();
            compiled.apply(&mut pixels, compat.width, compat.height);
            assert_eq!(pixels, case.pixels, "{}", preset.id);
        }
    }

    #[test]
    fn stores_nodes_with_red_varying_fastest() {
        let lut = Lut::compile(3, |c| c);
        assert_eq!(lut.data.len(), 81);
        assert_eq!(lut.data[3..6], [0.5, 0.0, 0.0]);
        assert_eq!(lut.data[9..12], [0.0, 0.5, 0.0]);
        assert_eq!(lut.data[27..30], [0.0, 0.0, 0.5]);
    }

    /// Tetrahedral interpolation is exact on linear transforms, in each of the 6 tetrahedra.
    #[test]
    fn reproduces_linear_transforms_exactly() {
        let linear = |c: Rgb| [0.2 + 0.5 * c[0] - 0.1 * c[2], 0.3 * c[1], 1.0 - c[0]];
        let lut = Lut::compile(5, linear);
        for i in 0..1000 {
            let c = [i * 37 % 101, i * 53 % 103, i * 71 % 107].map(|v| f64::from(v) / 107.0);
            close(lut.sample(c), linear(c), 1e-6);
        }
        close(Lut::compile(33, |c| c).sample([-0.5, 2.0, 0.5]), [0.0, 1.0, 0.5], 1e-6);
    }

    /// Far below the 1/255 the fidelity test allows.
    #[test]
    fn the_lut_stays_within_a_fraction_of_a_level_of_the_exact_formula() {
        for preset in built_in() {
            let exact = |c: Rgb| preset.operations.iter().fold(c, apply_operation);
            let lut = Compiled::new(preset, None).lut;
            let (mut sum, mut max, mut count) = (0.0, 0f64, 0.0);
            for i in 0..4000u32 {
                let c = [i % 256, i * 97 % 256, i * i * 31 % 256].map(|v| f64::from(v) / 255.0);
                for (got, want) in lut.sample(c).iter().zip(exact(c)) {
                    let error = (got - want).abs() * 255.0;
                    sum += error;
                    max = max.max(error);
                    count += 1.0;
                }
            }
            assert!(sum / count < 0.02 && max < 0.25, "{}: {} {max}", preset.id, sum / count);
        }
    }

    #[test]
    fn dark_aesthetic_follows_the_dark_py_formula_step_by_step() {
        let c = [0.8, 0.5, 0.2];
        let l0 = 0.299 * 0.8 + 0.587 * 0.5 + 0.114 * 0.2;
        let mut a = c.map(|v| f64::powf(l0 + (v - l0) * 0.55, 1.35) * 0.82);
        let l1 = 0.299 * a[0] + 0.587 * a[1] + 0.114 * a[2];
        for (v, tint) in a.iter_mut().zip([-0.02, 0.01, 0.025]) {
            *v = 0.07 + (*v + (1.0 - l1) * tint) * (0.86 - 0.07);
        }
        close(built_in()[0].operations.iter().fold(c, apply_operation), a, 1e-12);
    }

    #[test]
    fn the_vignette_leaves_the_center_and_follows_the_aspect_ratio() {
        let v = Vignette { amount: 0.35, start: 0.35, power: 1.6 };
        assert_eq!(vignette_factor(50.0, 40.0, 100.0, 80.0, &v), 1.0);
        // x = 67.5 of 100 is radius 0.35 from the center.
        assert_eq!(vignette_factor(67.5, 40.0, 100.0, 80.0, &v), 1.0);
        assert!(vignette_factor(70.0, 40.0, 100.0, 80.0, &v) < 1.0);
        let corner = 1.0 - 0.35 * (2f64.sqrt() - 0.35).powf(1.6);
        assert!((vignette_factor(0.0, 0.0, 100.0, 80.0, &v) - corner).abs() < 1e-10);
        let sides = [(0.0, 50.0), (200.0, 0.0)].map(|(x, y)| vignette_factor(x, y, 400., 100., &v));
        assert!((sides[0] - sides[1]).abs() < 1e-10);
    }

    #[test]
    fn clips_and_truncates_like_numpy() {
        let bytes = [-0.2, 0.5, 1.3, 0.999, 0.0039, 0.00393].map(to_byte);
        assert_eq!(bytes, [0, 127, 255, 254, 0, 1]);
    }

    #[test]
    #[should_panic(expected = "does not match")]
    fn rejects_a_buffer_of_the_wrong_size() {
        Compiled::new(&built_in()[0], None).apply(&mut [0; 4], 1, 1);
    }

    #[test]
    fn applies_the_operations_after_the_cube_and_keeps_a_larger_cube_resolution() {
        let bw = built_in().iter().find(|p| p.id == "bw-matte").unwrap();
        let cube = Cube { lut: Lut::compile(65, |c| c), ..parse_cube(&compat().cube).unwrap() };
        let lut = Compiled::new(bw, Some(&cube)).lut;
        assert_eq!(lut.size, 65);
        let [r, g, b] = lut.sample([0.8, 0.2, 0.4]);
        assert!((r - g).abs() < 1e-5 && (g - b).abs() < 1e-5);
    }

    /// The same case as in `src/shared/compile.test.ts`.
    #[test]
    fn keeps_every_node_of_a_cube_of_any_size() {
        let strong = |[r, g, b]: Rgb| [r.powf(0.3), g.powi(3), (b * 9.0).sin() / 2.0 + 0.5];
        let plain = Preset { operations: vec![], vignette: None, ..built_in()[0].clone() };
        for (size, expected) in [(2, 33), (17, 33), (25, 49), (32, 63), (33, 33), (64, 64)] {
            let cube = Cube {
                lut: Lut::compile(size, strong),
                title: None,
                domain_min: [0.0; 3],
                domain_max: [1.0; 3],
            };
            let lut = Compiled::new(&plain, Some(&cube)).lut;
            assert_eq!(lut.size, expected);
            assert_eq!(lut_size_changed(size), [25, 32].contains(&size));
            for i in 0..4000u32 {
                let c = [i % 256, i * 97 % 256, i * i * 31 % 256].map(|v| f64::from(v) / 255.0);
                close(lut.sample(c), sample_cube(&cube, c), 0.01 / 255.0);
            }
        }
    }
}
