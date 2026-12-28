use super::*;

/* ------------------------------------------------------------------ medición */

// Puntos del búfer: 9 partes por lado (l_ y r_) y la cara.
pub(super) const SHOULDER: usize = 0;
pub(super) const ELBOWJ: usize = 1;
pub(super) const WRIST: usize = 2;
pub(super) const HIPJ: usize = 3;
pub(super) const KNEEJ: usize = 4;
pub(super) const ANKLE: usize = 5;
pub(super) const HEEL: usize = 6;
pub(super) const INDEX: usize = 7;
pub(super) const PINKY: usize = 8;
pub(super) const NOSE: usize = 18;
pub(super) const MOUTH_L: usize = 19;
pub(super) const MOUTH_R: usize = 20;
pub const NPUNTOS: usize = 21;
pub(super) const PARTES: [usize; 6] = [SHOULDER, ELBOWJ, WRIST, HIPJ, KNEEJ, ANKLE];

#[derive(Clone, Copy, PartialEq, Default)]
pub(super) enum Prueba {
    Pushup,
    Squat,
    #[default]
    Plank,
    Pullup,
    Dip,
    SidePlank,
    Bridge,
    Hang,
    WallPush,
    InclinePush,
    GluteBridge,
    BenchDip,
    Row,
}

impl Prueba {
    pub(super) fn nombre(self) -> &'static str {
        match self {
            Prueba::Pushup => "pushup",
            Prueba::Squat => "squat",
            Prueba::Plank => "plank",
            Prueba::Pullup => "pullup",
            Prueba::Dip => "dip",
            Prueba::SidePlank => "sideplank",
            Prueba::Bridge => "bridge",
            Prueba::Hang => "hang",
            Prueba::WallPush => "wallpush",
            Prueba::InclinePush => "inclinepush",
            Prueba::GluteBridge => "glutebridge",
            Prueba::BenchDip => "benchdip",
            Prueba::Row => "row",
        }
    }
    pub(super) fn barra(self) -> bool {
        matches!(self, Prueba::Pullup | Prueba::Dip | Prueba::Hang)
    }
    /// Flexiones de brazos y sus variantes más fáciles (mismas reglas, otro ángulo del cuerpo).
    pub(super) fn flexion(self) -> bool {
        matches!(self, Prueba::Pushup | Prueba::WallPush | Prueba::InclinePush | Prueba::Row)
    }
    /// Pruebas de tiempo sostenido (máquina Plancha).
    pub(super) fn sostenida(self) -> bool {
        matches!(self, Prueba::Plank | Prueba::SidePlank | Prueba::Bridge | Prueba::Hang | Prueba::GluteBridge)
    }
    /// Cuántas señales se suavizan.
    pub(super) fn nsig(self) -> usize {
        if self.barra() || matches!(self, Prueba::Bridge | Prueba::BenchDip | Prueba::Row) { NSIG } else { 10 }
    }
}

pub(super) struct Joints {
    pub(super) j2: [P; NPUNTOS],
    pub(super) j3: Option<[P; NPUNTOS]>,
}

pub(super) fn puntaje_lado(j2: &[P], lado: usize) -> f64 {
    let mut s = 0.0;
    for n in PARTES {
        let q = &j2[lado * 9 + n];
        s += if q.pres { q.v } else { 0.0 };
    }
    s / PARTES.len() as f64
}

/// Lado con mayor visibilidad media; cambia solo si el otro gana por más de sideMargin.
pub(super) fn elegir_lado(j2: &[P], prev: Option<usize>) -> usize {
    let (ml, mr) = (puntaje_lado(j2, 0), puntaje_lado(j2, 1));
    match prev {
        None => if ml >= mr { 0 } else { 1 },
        Some(p) => {
            let cand = if ml > mr { 0 } else { 1 };
            if cand != p && (ml - mr).abs() > cm("sideMargin") { cand } else { p }
        }
    }
}

pub(super) fn claves(prueba: Prueba, rodillas: bool) -> &'static [usize] {
    match prueba {
        Prueba::Pushup if rodillas => &[SHOULDER, ELBOWJ, WRIST, HIPJ, KNEEJ],
        Prueba::Pushup | Prueba::WallPush | Prueba::InclinePush | Prueba::Row => &[SHOULDER, ELBOWJ, WRIST, HIPJ, ANKLE],
        Prueba::Squat => &[SHOULDER, HIPJ, KNEEJ, ANKLE],
        Prueba::Plank => &[SHOULDER, ELBOWJ, HIPJ, KNEEJ, ANKLE],
        Prueba::Pullup => &[SHOULDER, ELBOWJ, WRIST, HIPJ, KNEEJ, NOSE],
        Prueba::Dip => &[SHOULDER, ELBOWJ, WRIST, HIPJ, KNEEJ],
        Prueba::SidePlank => &[SHOULDER, ELBOWJ, HIPJ, KNEEJ, ANKLE],
        Prueba::Bridge => &[SHOULDER, HIPJ, KNEEJ, ANKLE],
        Prueba::Hang => &[SHOULDER, ELBOWJ, WRIST, HIPJ],
        Prueba::GluteBridge => &[SHOULDER, HIPJ, KNEEJ, ANKLE],
        Prueba::BenchDip => &[SHOULDER, ELBOWJ, WRIST, HIPJ],
    }
}

/// Señales crudas del lado elegido (ver la explicación de cada una en ejercicios.mjs).
pub(super) fn medir(jn: &Joints, lado: usize, prueba: Prueba, rodillas: bool) -> (bool, Sig) {
    let j2 = &jn.j2;
    // Plancha lateral, vista de frente: se mide el lado de ABAJO (el brazo de apoyo), que es el hombro más bajo en la imagen.
    let lado = if prueba == Prueba::SidePlank && j2[SHOULDER].pres && j2[9 + SHOULDER].pres {
        if j2[SHOULDER].y >= j2[9 + SHOULDER].y { 0 } else { 1 }
    } else {
        lado
    };
    let idx = |n: usize| if n >= NOSE { n } else { lado * 9 + n };
    let g = |n: usize| -> Option<&P> { let q = &j2[idx(n)]; q.pres.then_some(q) };
    let vs: Vec<f64> = claves(prueba, rodillas).iter().map(|&n| g(n).map_or(0.0, |q| q.v)).collect();
    let media = vs.iter().sum::<f64>() / vs.len() as f64;
    let bueno = media >= cm("visMean") && vs.iter().all(|&v| v >= cm("visMinJoint"));
    let usa3 = |ns: [usize; 3]| -> Option<[&P; 3]> {
        let j3 = jn.j3.as_ref()?;
        let q = ns.map(|n| &j3[idx(n)]);
        q.iter().all(|p| p.pres && p.v >= cm("visMean")).then_some(q)
    };
    let ang = |a: usize, b: usize, cc: usize| -> f64 {
        if let Some([p, q, r]) = usa3([a, b, cc]) {
            return angulo(p, q, r);
        }
        match (g(a), g(b), g(cc)) {
            (Some(p), Some(q), Some(r)) => angulo(p, q, r),
            _ => f64::NAN,
        }
    };
    let pie = if rodillas { KNEEJ } else { ANKLE };
    let (s, h, k, e, l) = (g(SHOULDER), g(HIPJ), g(KNEEJ), g(ELBOWJ), g(pie));
    let mut sig: Sig = [f64::NAN; NSIG];
    sig[ELBOW] = ang(SHOULDER, ELBOWJ, WRIST);
    sig[KNEE] = ang(HIPJ, KNEEJ, ANKLE);
    sig[HIP] = ang(SHOULDER, HIPJ, KNEEJ);
    sig[LINE] = ang(SHOULDER, HIPJ, pie);
    if let (Some(s), Some(h)) = (s, h) {
        sig[TORSO] = (s.y - h.y).abs().atan2((s.x - h.x).abs()) * DEG;
    }
    if let (Some(s), Some(e)) = (s, e) {
        sig[TILT] = (e.x - s.x).abs().atan2((e.y - s.y).abs()) * DEG;
    }
    if let (Some(s), Some(h), Some(l)) = (s, h, l) {
        if (l.x - s.x).abs() > 1e-6 {
            let (dx, dy) = (l.x - s.x, l.y - s.y);
            let len = hypot(&[dx, dy]);
            let signo = if dx > 0.0 { 1.0 } else { -1.0 };
            sig[DEV] = (-((h.x - s.x) * dy - (h.y - s.y) * dx) / len * signo) / len;
        }
    }
    if let (Some(h), Some(k)) = (h, k) {
        let muslo = hypot(&[h.x - k.x, h.y - k.y]);
        if muslo > 1e-6 {
            sig[HIPKNEE] = (h.y - k.y) / muslo;
        }
        // lift: cuánto más arriba está un tobillo que el otro, en muslos (puente a una pierna).
        let (al, ar) = (&j2[ANKLE], &j2[9 + ANKLE]);
        if al.pres && ar.pres && al.v >= cm("visMinJoint") && ar.v >= cm("visMinJoint") && muslo > 1e-6 {
            sig[LIFT] = (al.y - ar.y).abs() / muslo;
        }
        // hipH: altura de la cadera sobre el suelo (tobillo/talón visible más bajo), en muslos.
        let mut suelo = f64::NEG_INFINITY;
        for n in [ANKLE, 9 + ANKLE, HEEL, 9 + HEEL] {
            let q = &j2[n];
            suelo = jmax(suelo, if q.pres && q.v >= cm("visMinJoint") { q.y } else { f64::NEG_INFINITY });
        }
        if fin(suelo) && muslo > 1e-6 {
            sig[HIPH] = (suelo - h.y) / muslo;
        }
    }
    let (ls, rs) = (&j2[SHOULDER], &j2[9 + SHOULDER]);
    if let (true, true, Some(s), Some(h)) = (ls.pres, rs.pres, s, h) {
        let tronco = hypot(&[s.x - h.x, s.y - h.y]);
        if tronco > 1e-6 {
            sig[SIDEVIEW] = hypot(&[ls.x - rs.x, ls.y - rs.y]) / tronco;
        }
    }
    if prueba.barra() || matches!(prueba, Prueba::BenchDip | Prueba::Row) {
        senales_barra(j2, s, h, e, prueba, &mut sig);
    }
    (bueno, sig)
}

/// Señales de las pruebas con barra (solo j2). La barra no se detecta: su línea es el apoyo de las manos
/// promediado entre ambas manos (ver ejercicios.mjs).
pub(super) fn senales_barra(j2: &[P], s: Option<&P>, h: Option<&P>, e: Option<&P>, prueba: Prueba, sig: &mut Sig) {
    let ok = |q: &P| q.pres && q.v >= cm("visMinJoint") && fin(q.x) && fin(q.y);
    let media = |qs: &[(f64, f64)]| -> Option<(f64, f64)> {
        if qs.is_empty() {
            return None;
        }
        let n = qs.len() as f64;
        Some((qs.iter().fold(0.0, |a, q| a + q.0) / n, qs.iter().fold(0.0, |a, q| a + q.1) / n))
    };
    let mano_de = |lado: usize| -> Option<(f64, f64)> {
        let dedos: Vec<(f64, f64)> = [INDEX, PINKY].iter().map(|&n| &j2[lado * 9 + n]).filter(|q| ok(q)).map(|q| (q.x, q.y)).collect();
        media(&dedos).or_else(|| {
            let w = &j2[lado * 9 + WRIST];
            ok(w).then_some((w.x, w.y))
        })
    };
    let manos: Vec<(f64, f64)> = [mano_de(0), mano_de(1)].into_iter().flatten().collect();
    let mano = media(&manos);
    let tl = match (s, h) {
        (Some(s), Some(h)) if hypot(&[s.x - h.x, s.y - h.y]) > 1e-6 => Some(hypot(&[s.x - h.x, s.y - h.y])),
        _ => None,
    };
    let nariz = ok(&j2[NOSE]).then_some(&j2[NOSE]);
    let bocas: Vec<(f64, f64)> = [MOUTH_L, MOUTH_R].iter().map(|&n| &j2[n]).filter(|q| ok(q)).map(|q| (q.x, q.y)).collect();
    let boca = media(&bocas);
    if prueba == Prueba::Pullup {
        if let (Some(n), Some(b)) = (nariz, boca) {
            sig[CHINY] = b.1 + c("pullup", "chinExtend") * (b.1 - n.y);
        } else if let (Some(n), Some(tl)) = (nariz, tl) {
            sig[CHINY] = n.y + c("pullup", "noseChin") * tl;
        }
    }
    sig[HANDY] = mano.map_or(f64::NAN, |m| m.1);
    sig[TL] = tl.unwrap_or(f64::NAN);
    if let (Some(m), Some(tl)) = (mano, tl) {
        if let Some(s) = s {
            sig[HANDSH] = (s.y - m.1) / tl;
        }
        if let Some(h) = h {
            sig[HIPBAR] = (h.x - m.0) / tl;
        }
    }
    if let (Some(s), Some(e), Some(tl)) = (s, e, tl) {
        sig[SHEL] = (s.y - e.y) / tl;
    }
}
