//! Exact Rust port of src/route.js road-spline tables and queries.
//! The coordinate system matches the JS game: d = distance along the road
//! from Lago di Sera, l = lateral offset (+ is the uphill right shoulder),
//! heading theta = 0 points toward -Z, positive theta turns toward +X.

pub const LENGTH: f64 = 24000.0;
pub const STAGE: f64 = 4000.0;
pub const PAD: i32 = 1600;
pub const SIZE: usize = 27210; // LENGTH + PAD * 2 + 10
#[allow(dead_code)]
pub const PAVE: f64 = 4.25;
#[allow(dead_code)]
pub const RAIL: f64 = 4.68;

const TUNNELS: [[f64; 2]; 10] = [
    [1472.0, 1648.0], [5352.0, 5512.0], [7112.0, 7352.0], [10400.0, 10560.0],
    [12912.0, 13128.0], [14800.0, 14944.0], [16312.0, 16720.0], [19040.0, 19144.0],
    [21136.0, 21336.0], [22960.0, 23152.0],
];

const INIT_HEADING: [[f64; 2]; 18] = [
    [-1700.0, 0.0], [-440.0, -0.16], [-189.0, 0.31], [-76.0, -0.028], [-12.0, -0.009],
    [5.0, 0.007], [73.0, 0.395], [105.0, 0.48], [190.0, -0.281], [235.0, -0.336],
    [317.0, 0.385], [376.0, 0.416], [468.0, -0.174], [552.0, -0.465], [661.0, 0.199],
    [721.0, 0.192], [851.0, -0.354], [999.0, -0.196],
];

const ELEVATION: [[f64; 2]; 55] = [
    [-1700.0, 48.0], [-200.0, 68.0], [0.0, 62.0], [181.0, 55.0], [530.0, 61.0], [1130.0, 85.0],
    [1600.0, 67.0], [2270.0, 34.0], [2690.0, 25.0], [2970.0, 39.0], [3500.0, 20.0], [4040.0, 38.0],
    [4700.0, 71.0], [4960.0, 68.0], [5540.0, 95.0], [5910.0, 121.0], [6400.0, 99.0], [6760.0, 103.0],
    [7350.0, 57.0], [7800.0, 26.0], [8400.0, 11.0], [8750.0, 24.0], [9170.0, 29.0], [9610.0, 18.0],
    [10106.0, 36.0], [10740.0, 62.0], [11060.0, 65.0], [11450.0, 88.0], [11720.0, 79.0], [12410.0, 117.0],
    [13190.0, 174.0], [13600.0, 185.0], [14180.0, 217.0], [14600.0, 198.0], [15500.0, 267.0], [15940.0, 289.0],
    [16380.0, 322.0], [16700.0, 338.0], [17440.0, 354.0], [18000.0, 326.0], [18300.0, 301.0], [18880.0, 278.0],
    [19400.0, 242.0], [19770.0, 214.0], [20100.0, 222.0], [20600.0, 184.0], [21030.0, 163.0], [21440.0, 135.0],
    [22040.0, 119.0], [22540.0, 83.0], [23010.0, 75.0], [23400.0, 47.0], [23870.0, 58.0], [24180.0, 65.0], [25700.0, 72.0],
];

static mut X: [f64; SIZE] = [0.0; SIZE];
static mut Z: [f64; SIZE] = [0.0; SIZE];
static mut Y: [f64; SIZE] = [0.0; SIZE];
static mut A: [f64; SIZE] = [0.0; SIZE];
static mut K: [f64; SIZE] = [0.0; SIZE];
static mut S: [f64; SIZE] = [0.0; SIZE];
static mut B: [f64; SIZE] = [0.0; SIZE];
static mut READY: bool = false;

#[inline]
pub fn clamp(x: f64, lo: f64, hi: f64) -> f64 {
    if x < lo { lo } else if x > hi { hi } else { x }
}

#[inline]
pub fn mix(a: f64, b: f64, t: f64) -> f64 {
    a + (b - a) * t
}

#[inline]
pub fn smooth(a: f64, b: f64, x: f64) -> f64 {
    let f = clamp((x - a) / (b - a), 0.0, 1.0);
    f * f * (3.0 - 2.0 * f)
}

#[inline]
fn js_sign(x: f64) -> f64 {
    if x > 0.0 { 1.0 } else if x < 0.0 { -1.0 } else { 0.0 }
}

pub fn stage_at(d: f64) -> usize {
    clamp((d / STAGE).floor(), 0.0, 5.0) as usize
}

struct Rng {
    x: i32,
}

impl Rng {
    fn new(seed: i32) -> Self {
        Self { x: seed }
    }
    #[inline]
    fn next(&mut self) -> f64 {
        // Exact port of src/route.js random():
        //   x = x + 0x6d2b79f5 | 0
        //   t = Math.imul(x ^ x >>> 15, 1 | x)
        //   t = (t + Math.imul(t ^ t >>> 7, 61 | t)) ^ t
        //   return ((t ^ t >>> 14) >>> 0) / 4294967296
        self.x = self.x.wrapping_add(0x6d2b79f5);
        let x = self.x as u32;
        let t = (x ^ (x >> 15)).wrapping_mul(1 | x);
        let mixed = (t ^ (t >> 7)).wrapping_mul(61 | t);
        let t = t.wrapping_add(mixed) ^ t;
        ((t ^ (t >> 14)) as f64) / 4294967296.0
    }
}

fn sample_spline(points: &[[f64; 2]], d: f64, i: usize) -> f64 {
    let a = points[i][0];
    let y = points[i][1];
    let b = points[i + 1][0];
    let t = points[i + 1][1];
    let c = points[i.saturating_sub(1)];
    let r = c[1];
    let c0 = c[0];
    let eidx = (i + 2).min(points.len() - 1);
    let e = points[eidx];
    let q = e[1];
    let e0 = e[0];
    let f = (d - a) / (b - a);
    let m0 = (t - r) * (b - a) / (b - c0);
    let m1 = (q - y) * (b - a) / (e0 - a);
    mix(y, t, f * f * (3.0 - 2.0 * f)) + f * (1.0 - f) * ((1.0 - f) * m0 - f * m1)
}

fn build_path() {
    let mut nodes: Vec<[f64; 2]> = Vec::with_capacity(160);
    nodes.extend_from_slice(&INIT_HEADING);
    let mut rng = Rng::new(0xd66e21);
    let mut d = 999.0_f64;
    let mut a = -0.196_f64;
    let twist_tab = [0.9, 0.93, 0.84, 1.04, 1.16, 0.90];
    let span_tab = [118.0, 107.0, 132.0, 100.0, 86.0, 111.0];
    while d < LENGTH + PAD as f64 + 20.0 {
        let sec = stage_at(d);
        let twist = twist_tab[sec];
        let r = rng.next();
        let b = if r > 0.73 {
            let r2 = rng.next();
            a * 0.48 + (r2 - 0.5) * 0.51
        } else {
            let r3 = rng.next();
            let aa = if a == 0.0 { 1.0 } else { js_sign(a) };
            -aa * (0.15 + r3 * 0.57) * twist
        };
        let r4 = rng.next();
        let s1 = (a - b).abs() * span_tab[sec];
        let s2 = (74.0 + r4 * r4 * 125.0) / twist;
        let span = s1.max(s2);
        d += span;
        nodes.push([d, b]);
        a = b;
        if rng.next() < 0.21 {
            d += 28.0 + 26.0 * rng.next();
            a *= 0.945;
            nodes.push([d, a]);
        }
    }
    let mut gi = 0usize;
    let mut hi = 0usize;
    unsafe {
        let x = &mut *std::ptr::addr_of_mut!(X);
        let z = &mut *std::ptr::addr_of_mut!(Z);
        let yarr = &mut *std::ptr::addr_of_mut!(Y);
        let aa = &mut *std::ptr::addr_of_mut!(A);
        let kk = &mut *std::ptr::addr_of_mut!(K);
        let ss = &mut *std::ptr::addr_of_mut!(S);
        let bb = &mut *std::ptr::addr_of_mut!(B);
        for i in 0..SIZE {
            let dd = i as f64 - PAD as f64;
            while dd > nodes[gi + 1][0] {
                gi += 1;
            }
            while dd > ELEVATION[hi + 1][0] {
                hi += 1;
            }
            aa[i] = sample_spline(&nodes, dd, gi);
            yarr[i] = sample_spline(&ELEVATION, dd, hi)
                + 1.55 * (0.019 * dd + 0.16).sin()
                + 0.8 * (0.0083 * dd + 0.51).sin()
                + 0.117 * (dd * 0.047).sin();
            if i > 0 {
                let theta = (aa[i - 1] + aa[i]) * 0.5;
                let dy = yarr[i] - yarr[i - 1];
                let len = (1.0 - dy * dy).sqrt();
                x[i] = x[i - 1] + theta.sin() * len;
                z[i] = z[i - 1] - theta.cos() * len;
            }
        }
        for i in 1..SIZE - 1 {
            ss[i] = (yarr[i + 1] - yarr[i - 1]) * 0.5;
            kk[i] = (aa[i + 1] - aa[i - 1]) * 0.5;
            let hi_i = (i + 15).min(SIZE - 1);
            let lo_i = i.saturating_sub(15);
            bb[i] = clamp((aa[hi_i] - aa[lo_i]) * -0.114, -0.065, 0.065);
        }
        let ox = x[PAD as usize];
        let oz = z[PAD as usize];
        for i in 0..SIZE {
            x[i] -= ox;
            z[i] -= oz;
        }
    }
}

pub fn ensure_init() {
    unsafe {
        let ready = *std::ptr::addr_of!(READY);
        if ready {
            return;
        }
        build_path();
        *std::ptr::addr_of_mut!(READY) = true;
    }
}

#[inline]
fn get(data: *const f64, d: f64) -> f64 {
    let a = clamp(d + PAD as f64, 1.0, SIZE as f64 - 3.0);
    let i = a.floor() as usize;
    unsafe {
        let v0 = *data.add(i);
        let v1 = *data.add(i + 1);
        mix(v0, v1, a - i as f64)
    }
}

pub fn heading(d: f64) -> f64 {
    ensure_init();
    get(std::ptr::addr_of!(A) as *const f64, d)
}
pub fn grade(d: f64) -> f64 {
    ensure_init();
    get(std::ptr::addr_of!(S) as *const f64, d)
}
pub fn altitude(d: f64) -> f64 {
    ensure_init();
    get(std::ptr::addr_of!(Y) as *const f64, d)
}
pub fn curve(d: f64) -> f64 {
    ensure_init();
    get(std::ptr::addr_of!(K) as *const f64, d)
}
pub fn bank(d: f64) -> f64 {
    ensure_init();
    get(std::ptr::addr_of!(B) as *const f64, d)
}
fn center_x(d: f64) -> f64 {
    ensure_init();
    get(std::ptr::addr_of!(X) as *const f64, d)
}
fn center_z(d: f64) -> f64 {
    ensure_init();
    get(std::ptr::addr_of!(Z) as *const f64, d)
}

/// Road surface point in world coordinates for distance d and lateral offset l.
pub fn road_point(d: f64, l: f64, h: f64) -> [f64; 3] {
    ensure_init();
    let a = heading(d);
    [
        center_x(d) + l * a.cos(),
        altitude(d) + h + l * bank(d),
        center_z(d) + l * a.sin(),
    ]
}

fn in_ranges(d: f64, arr: &[[f64; 2]], pad: f64) -> Option<[f64; 2]> {
    for a in arr {
        if d < a[0] - pad {
            return None;
        }
        if d <= a[1] + pad {
            return Some(*a);
        }
    }
    None
}

pub fn tunnel_shade(d: f64) -> f64 {
    match in_ranges(d, &TUNNELS, 9.0) {
        Some(m) => smooth(-7.0, 9.0, (d - m[0]).min(m[1] - d)),
        None => 0.0,
    }
}

/// Evaluate all road spline channels for (d, l).
/// Returns [x, y, z, heading, grade, curve, bank, altitude].
pub fn eval_road(d: f64, l: f64) -> [f64; 8] {
    ensure_init();
    let hd = heading(d);
    let p = road_point(d, l, 0.0);
    [
        p[0], p[1], p[2], hd, grade(d), curve(d), bank(d), altitude(d),
    ]
}

/// Project a world (x, z) point onto the road spline. Coarse scan followed
/// by a bounded golden-section refinement around the best station.
/// Returns (d, l, heading, distance_sq).
pub fn project_road(x: f64, z: f64) -> (f64, f64, f64, f64) {
    ensure_init();
    let dist_sq = |d: f64| -> f64 {
        let dx = center_x(d) - x;
        let dz = center_z(d) - z;
        dx * dx + dz * dz
    };
    let mut best_d = 0.0_f64;
    let mut best = f64::INFINITY;
    let mut d = 0.0_f64;
    while d <= LENGTH {
        let ds = dist_sq(d);
        if ds < best {
            best = ds;
            best_d = d;
        }
        d += 16.0;
    }
    let mut lo = (best_d - 24.0).max(0.0);
    let mut hi = (best_d + 24.0).min(LENGTH);
    // Golden-section search for the closest centerline station.
    let phi = 0.6180339887498949_f64;
    let mut c = hi - phi * (hi - lo);
    let mut e = lo + phi * (hi - lo);
    let mut fc = dist_sq(c);
    let mut fe = dist_sq(e);
    for _ in 0..28 {
        if fc < fe {
            hi = e;
            e = c;
            fe = fc;
            c = hi - phi * (hi - lo);
            fc = dist_sq(c);
        } else {
            lo = c;
            c = e;
            fc = fe;
            e = lo + phi * (hi - lo);
            fe = dist_sq(e);
        }
    }
    let d_best = 0.5 * (lo + hi);
    let a = heading(d_best);
    let px = center_x(d_best);
    let pz = center_z(d_best);
    let l_best = (x - px) * a.cos() + (z - pz) * a.sin();
    let ds = dist_sq(d_best);
    (d_best, l_best, a, ds)
}

/// Bounds of the road spline tables over the full route [0, LENGTH].
/// Returns [min_x, max_x, min_y, max_y, min_z, max_z, length, stage].
pub fn spline_bounds() -> [f64; 8] {
    ensure_init();
    let mut min_x = f64::INFINITY;
    let mut max_x = f64::NEG_INFINITY;
    let mut min_y = f64::INFINITY;
    let mut max_y = f64::NEG_INFINITY;
    let mut min_z = f64::INFINITY;
    let mut max_z = f64::NEG_INFINITY;
    let mut d = 0.0_f64;
    while d <= LENGTH {
        let p = road_point(d, 0.0, 0.0);
        if p[0] < min_x { min_x = p[0]; }
        if p[0] > max_x { max_x = p[0]; }
        if p[1] < min_y { min_y = p[1]; }
        if p[1] > max_y { max_y = p[1]; }
        if p[2] < min_z { min_z = p[2]; }
        if p[2] > max_z { max_z = p[2]; }
        d += 10.0;
    }
    [min_x, max_x, min_y, max_y, min_z, max_z, LENGTH, STAGE]
}
