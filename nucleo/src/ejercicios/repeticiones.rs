use super::*;

/* ------------------------------------------------------------------ máquina de repeticiones */

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Etapa {
    Ready,
    Top,
    Down,
}

pub(super) struct Ciclo {
    pub(super) min: f64,
    pub(super) peak: f64,
    pub(super) depth_ok: bool,
    pub(super) line_since: Option<f64>,
    pub(super) line_bad: bool,
    pub(super) dev: f64,
    pub(super) start_eff: f64,
    pub(super) hip0: Option<f64>,
    pub(super) hip_min: Option<f64>,
    pub(super) rng: [Option<(f64, f64)>; NSIG],
}

pub(super) struct Repeticiones {
    pub(super) p: &'static str,
    pub(super) prueba: Prueba,
    pub(super) st: Etapa,
    pub(super) cyc: Option<Ciclo>,
    pub(super) last_eff: Option<f64>,
    pub(super) streak: f64,
    pub(super) drop_since: Option<f64>,
    pub(super) top_hip_h: Option<f64>,
    pub(super) started: bool,
    /// Línea de la barra (la mueve la máquina de barra; la usa la regla de profundidad de dominadas).
    pub(super) bar: Option<f64>,
}

impl Repeticiones {
    pub(super) fn nueva(prueba: Prueba) -> Self {
        Repeticiones { p: prueba.nombre(), prueba, st: Etapa::Ready, cyc: None, last_eff: None, streak: 0.0, drop_since: None,
            top_hip_h: None, started: false, bar: None }
    }
    pub(super) fn k(&self, clave: &str) -> f64 {
        c(self.p, clave)
    }
    pub(super) fn senal(&self) -> usize {
        if self.prueba == Prueba::Squat { KNEE } else { ELBOW }
    }
    pub(super) fn arriba(&self, sm: &Sig) -> bool {
        match self.prueba {
            Prueba::Squat => fin(sm[KNEE]) && sm[KNEE] >= self.k("standKnee") && (!fin(sm[TORSO]) || sm[TORSO] >= self.k("standTorso")),
            _ => fin(sm[ELBOW]) && sm[ELBOW] >= self.k("topElbow"),
        }
    }
    pub(super) fn hondo(&self, sm: &Sig) -> bool {
        match self.prueba {
            Prueba::Pushup | Prueba::WallPush | Prueba::InclinePush | Prueba::BenchDip | Prueba::Row => fin(sm[ELBOW]) && sm[ELBOW] <= self.k("bottomElbow"),
            Prueba::Squat => {
                if fin(sm[HIPKNEE]) { sm[HIPKNEE] >= -self.k("parallelTol") } else { fin(sm[KNEE]) && sm[KNEE] <= self.k("bottomKnee") }
            }
            Prueba::Pullup => match self.bar {
                Some(b) => fin(sm[CHINY]) && fin(sm[TL]) && fin(b) && (b - sm[CHINY]) / sm[TL] >= -self.k("chinTol"),
                None => false,
            },
            Prueba::Dip => (fin(sm[ELBOW]) && sm[ELBOW] <= self.k("bottomElbow")) || (fin(sm[SHEL]) && sm[SHEL] >= -self.k("shoulderElbowTol")),
            Prueba::Plank | Prueba::SidePlank | Prueba::Bridge | Prueba::Hang | Prueba::GluteBridge => false,
        }
    }
    pub(super) fn rangos(&self) -> &'static [usize] {
        match self.prueba {
            Prueba::Pullup => &[HIP, KNEE, HIPBAR],
            Prueba::Dip => &[KNEE],
            _ => &[],
        }
    }
    pub(super) fn clave_bajada(&self) -> &'static str {
        if self.prueba == Prueba::Squat { "descentKnee" } else { "descentElbow" }
    }
    pub(super) fn clave_intento(&self) -> &'static str {
        if self.prueba == Prueba::Squat { "attemptKnee" } else { "attemptElbow" }
    }
    pub(super) fn msg_hondo(&self) -> &'static str {
        match self.prueba {
            Prueba::Squat => "depth",
            Prueba::Pullup => "chinOver",
            Prueba::Dip => "dipDepth",
            Prueba::Row => "rowHigh",
            _ => "lower",
        }
    }
    pub(super) fn msg_parcial(&self) -> &'static str {
        match self.prueba {
            Prueba::Squat => "standUp",
            Prueba::Pullup => "extendDown",
            Prueba::Dip => "extendUp",
            _ => "extend",
        }
    }
    pub(super) fn calidad(&self, cyc: &Ciclo) -> Option<&'static str> {
        let span = |k: usize| cyc.rng[k].map_or(0.0, |r| r.1 - r.0);
        match self.prueba {
            Prueba::Pushup | Prueba::WallPush | Prueba::InclinePush | Prueba::Row => cyc.line_bad.then(|| if cyc.dev > 0.0 { "hipLow" } else { "hipHigh" }),
            Prueba::Pullup => (span(HIP) > self.k("kipHipRange") || span(KNEE) > self.k("kipKneeRange") || span(HIPBAR) > self.k("kipSwing"))
                .then_some("noSwing"),
            Prueba::Dip => (span(KNEE) > self.k("kickKneeRange")).then_some("noKick"),
            _ => None,
        }
    }

    pub(super) fn ciclo_nuevo(&self, s: &Nucleo, sm: &Sig) -> Ciclo {
        let v = sm[self.senal()];
        Ciclo { min: v, peak: v, depth_ok: false, line_since: None, line_bad: false, dev: 0.0, start_eff: s.eff, hip0: self.top_hip_h,
            hip_min: fin(sm[HIPH]).then_some(sm[HIPH]), rng: [None; NSIG] }
    }

    pub(super) fn seguir(&mut self, s: &Nucleo, sm: &Sig) {
        let v = sm[self.senal()];
        let hondo = self.hondo(sm);
        let rangos = self.rangos();
        let min_linea = if s.rodillas { self.k("minLineKnees") } else { self.k("minLine") };
        let espera = self.k("lineHoldSec");
        let linea = self.prueba.flexion();
        let Some(cyc) = self.cyc.as_mut() else { return };
        if fin(sm[HIPH]) {
            cyc.hip_min = Some(cyc.hip_min.map_or(sm[HIPH], |m| m.min(sm[HIPH])));
        }
        if v < cyc.min {
            cyc.min = v;
            cyc.peak = v;
        } else {
            cyc.peak = jmax(cyc.peak, v);
        }
        if hondo {
            cyc.depth_ok = true;
        }
        for &k in rangos {
            if !fin(sm[k]) {
                continue;
            }
            cyc.rng[k] = Some(match cyc.rng[k] {
                Some((lo, hi)) => (lo.min(sm[k]), hi.max(sm[k])),
                None => (sm[k], sm[k]),
            });
        }
        if linea && fin(sm[LINE]) {
            // sostenido, no una sola muestra ruidosa
            if sm[LINE] >= min_linea {
                cyc.line_since = None;
            } else {
                let desde = *cyc.line_since.get_or_insert(s.eff);
                if s.eff - desde >= espera {
                    cyc.line_bad = true;
                    cyc.dev = if fin(sm[DEV]) { sm[DEV] } else { cyc.dev };
                }
            }
        }
    }

    pub(super) fn cerrar(&mut self, s: &mut Nucleo, parcial: bool, t: f64) {
        let Some(cyc) = self.cyc.as_ref() else { return };
        if cyc.min > self.k(self.clave_intento()) {
            return; // titubeo: nunca dejó arriba de verdad
        }
        // Un paso o un cambio de peso dobla la rodilla sin bajar la cadera: no es intento de sentadilla.
        if self.prueba == Prueba::Squat {
            if let (Some(h0), Some(hm)) = (cyc.hip0, cyc.hip_min) {
                if fin(h0) && fin(hm) && h0 - hm < self.k("attemptHipDrop") {
                    return;
                }
            }
        }
        let razon = if !cyc.depth_ok { Some(self.msg_hondo()) } else if parcial { Some(self.msg_parcial()) } else { self.calidad(cyc) };
        let valida = razon.is_none();
        if valida { s.value += 1.0 } else { s.invalid += 1.0 }
        s.log.push((t, valida, razon));
        let m = texto(razon.unwrap_or("good"));
        s.emit(if valida { "rep" } else { "invalid" }, t, m);
        s.aviso(if valida { "good" } else { "bad" }, m, if valida { cm("goodCueSec") } else { cm("badCueSec") });
        self.last_eff = Some(s.eff);
        self.streak = if valida { 0.0 } else { self.streak + 1.0 };
        if self.streak >= self.k("maxInvalidInRow") {
            s.fin_por("technique", t);
        }
    }

    /// Hubo movimiento sin ver: espera el próximo arriba completo y reinicia la ventana de pausa.
    pub(super) fn anular(&mut self, s: &Nucleo) {
        if self.st != Etapa::Down {
            return;
        }
        self.st = Etapa::Ready;
        self.cyc = None;
        self.drop_since = None;
        if self.last_eff.is_some() {
            self.last_eff = Some(s.eff);
        }
    }

    pub(super) fn ciclo(&mut self, s: &mut Nucleo, sm: &Sig, t: f64) {
        let v = sm[self.senal()];
        if !fin(v) {
            return;
        }
        match self.st {
            Etapa::Ready => {
                if self.arriba(sm) {
                    self.st = Etapa::Top;
                    if fin(sm[HIPH]) { self.top_hip_h = Some(sm[HIPH]); }
                }
            }
            Etapa::Top => {
                if v < self.k(self.clave_bajada()) {
                    self.st = Etapa::Down;
                    self.started = true;
                    self.cyc = Some(self.ciclo_nuevo(s, sm));
                    self.seguir(s, sm);
                } else if fin(sm[HIPH]) && self.arriba(sm) {
                    self.top_hip_h = Some(sm[HIPH]);
                }
            }
            Etapa::Down => {
                self.seguir(s, sm);
                let (min, peak) = self.cyc.as_ref().map_or((f64::NAN, f64::NAN), |c| (c.min, c.peak));
                if self.arriba(sm) {
                    self.cerrar(s, false, t);
                    self.st = Etapa::Top;
                    self.drop_since = None;
                    if fin(sm[HIPH]) { self.top_hip_h = Some(sm[HIPH]); }
                } else if peak - min >= self.k("partialRise") && v <= peak - self.k("partialDrop") {
                    let desde = *self.drop_since.get_or_insert(s.eff);
                    if s.eff - desde >= self.k("partialHoldSec") {
                        self.cerrar(s, true, t);
                        self.cyc = Some(self.ciclo_nuevo(s, sm)); // la recaída es el inicio de la próxima bajada
                        self.seguir(s, sm);
                        self.drop_since = None;
                    }
                } else {
                    self.drop_since = None;
                }
            }
        }
    }

    pub(super) fn relojes(&mut self, s: &mut Nucleo, t: f64) {
        let desde = self.last_eff.unwrap_or(s.start_eff);
        let limite = if self.last_eff.is_none() { self.k("firstRepSec") } else { self.k("pauseSec") };
        // No se permite descansar, pero una repetición lenta que sigue moviéndose no es pausa (hasta maxRepSec).
        let a_medias = self.st == Etapa::Down && self.cyc.as_ref().is_some_and(|c| s.eff - c.start_eff <= self.k("maxRepSec"));
        if s.eff - desde > limite && !a_medias {
            s.fin_por("pause", t);
        }
    }

    pub(super) fn paso(&mut self, s: &mut Nucleo, sm: &Sig, t: f64) {
        self.ciclo(s, sm, t);
        if s.fase != Fase::Ended {
            self.relojes(s, t);
        }
    }
}
