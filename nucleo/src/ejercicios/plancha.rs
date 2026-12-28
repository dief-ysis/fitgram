use super::*;

/* ------------------------------------------------------------------ plancha */

#[derive(Default)]
pub(super) struct Plancha {
    pub(super) prueba: Prueba,
    /// Puente: la línea al partir (los cortes son relativos a ella).
    pub(super) ref_line: f64,
    pub(super) lift_lost: Option<f64>,
    pub(super) lift_lost_t: Option<f64>,
    pub(super) active: bool,
    pub(super) hold_start: Option<f64>,
    pub(super) hold_start_t: f64,
    pub(super) bad: bool,
    pub(super) bad_since: Option<f64>,
    pub(super) ok_since: Option<f64>,
    pub(super) pend: Option<(f64, f64, &'static str)>,
    pub(super) fails: f64,
    pub(super) lost_line: Option<f64>,
    pub(super) lost_torso: Option<f64>,
    pub(super) lost_line_t: Option<f64>,
    pub(super) lost_torso_t: Option<f64>,
    pub(super) lost_arm: Option<f64>,
    pub(super) lost_arm_t: Option<f64>,
}


/// Marca el momento en que una condición empezó a cumplirse (o lo borra si dejó de cumplirse).
pub(super) fn desde(cond: bool, previo: Option<f64>, ahora: f64) -> Option<f64> {
    if cond { Some(previo.unwrap_or(ahora)) } else { None }
}

impl Plancha {
    pub(super) fn nueva(prueba: Prueba) -> Self {
        Plancha { prueba, ref_line: f64::NAN, ..Default::default() }
    }
    pub(super) fn k(&self, n: &str) -> f64 {
        c(self.prueba.nombre(), n)
    }
    /// La señal de la línea del cuerpo: hombro-cadera-tobillo, o hombro-cadera-rodilla en el puente.
    pub(super) fn linea(&self, sm: &Sig) -> f64 {
        match self.prueba {
            Prueba::Bridge | Prueba::GluteBridge => sm[HIP],
            Prueba::Hang => sm[ELBOW],
            _ => sm[LINE],
        }
    }
    /// (corte del aviso, corte de pérdida).
    pub(super) fn cortes(&self) -> (f64, f64) {
        if matches!(self.prueba, Prueba::Bridge | Prueba::GluteBridge) {
            (self.ref_line - self.k("cueDrop"), self.ref_line - self.k("lostDrop"))
        } else {
            (self.k("lineOk"), self.k("lostLine"))
        }
    }
    pub(super) fn msg(&self, sm: &Sig) -> &'static str {
        match self.prueba {
            Prueba::Bridge | Prueba::GluteBridge => "raiseHip",
            Prueba::Hang => "hangStraight",
            _ => msg_cadera(sm),
        }
    }
    /// Resuelve el aviso de corrección pendiente.
    pub(super) fn resolver(&mut self, s: &mut Nucleo, ok: bool, t: f64) {
        let Some((_, pt, msg)) = self.pend.take() else { return };
        s.sticky = None;
        s.log.push((pt, ok, Some(msg)));
        if ok {
            self.fails = 0.0;
            s.aviso("good", texto("good"), cm("goodCueSec"));
        } else {
            s.invalid += 1.0;
            self.fails += 1.0;
            if self.fails >= self.k("maxFailedCues") {
                s.fin_por("technique", t);
            }
        }
    }

    /// El reloj de la plancha usa el tiempo real de los cuadros; los avisos usan el tiempo efectivo.
    pub(super) fn valor_al_parar(&mut self, s: &mut Nucleo, t_ms: f64) {
        if self.active {
            let v = r1((t_ms - self.hold_start_t) / 1000.0);
            s.value = jmax(s.value, if v.is_nan() { 0.0 } else { v });
        }
    }

    pub(super) fn paso(&mut self, s: &mut Nucleo, sm: &Sig, t: f64) {
        let eff = s.eff;
        if !self.active {
            match problema(self.prueba, sm, false, f64::NAN) {
                None => {
                    if self.hold_start.is_none() {
                        self.hold_start = Some(eff);
                        self.hold_start_t = t;
                    }
                    s.sticky = Some(("good", texto("hold")));
                    if eff - self.hold_start.unwrap_or(eff) >= self.k("holdSec") - 1e-6 {
                        // el reloj parte al inicio del segundo sostenido
                        self.active = true;
                        self.ref_line = self.linea(sm);
                        s.fase = Fase::Active;
                        s.sticky = None;
                        s.value = r1((t - self.hold_start_t) / 1000.0);
                        s.emit("start", self.hold_start_t, texto("hold"));
                    }
                }
                Some(p) => {
                    self.hold_start = None;
                    s.sticky = Some(("warn", texto(p)));
                }
            }
            if !self.active && eff - s.start_eff > self.k("startTimeoutSec") {
                s.fin_por("position_lost", t);
            }
            return;
        }
        s.value = r1((t - self.hold_start_t) / 1000.0);
        let (corte_ok, corte_lost) = self.cortes();
        let linea = self.linea(sm);
        self.lost_line = desde(fin(linea) && linea < corte_lost, self.lost_line, eff);
        self.lost_torso = desde(fin(sm[TORSO]) && sm[TORSO] > self.k("lostTorso"), self.lost_torso, eff);
        self.lost_line_t = desde(self.lost_line.is_some(), self.lost_line_t, t);
        self.lost_torso_t = desde(self.lost_torso.is_some(), self.lost_torso_t, t);
        self.lost_arm = desde(fin(sm[TILT]) && sm[TILT] > self.k("lostArmTilt"), self.lost_arm, eff);
        self.lost_arm_t = desde(self.lost_arm.is_some(), self.lost_arm_t, t);
        // Pérdida propia de cada prueba: en el puente baja el pie; colgado, suelta la barra.
        let (suelta, seg) = match self.prueba {
            Prueba::Bridge => (!fin(sm[LIFT]) || sm[LIFT] < self.k("liftLost"), self.k("liftLostSec")),
            Prueba::Hang => (!fin(sm[HANDSH]) || sm[HANDSH] < self.k("offHand"), self.k("offHandSec")),
            _ => (false, 1.0),
        };
        self.lift_lost = desde(suelta, self.lift_lost, eff);
        self.lift_lost_t = desde(self.lift_lost.is_some(), self.lift_lost_t, t);
        let paso = |m: Option<f64>, seg: f64| m.is_some_and(|m| eff - m >= seg);
        if paso(self.lost_line, self.k("lostLineSec")) || paso(self.lost_torso, self.k("lostTorsoSec")) || paso(self.lost_arm, self.k("lostArmSec"))
            || paso(self.lift_lost, seg) {
            // La plancha terminó cuando la posición empezó a perderse, no cuando se confirmó.
            let perdida = [self.lost_line_t, self.lost_torso_t, self.lost_arm_t, self.lift_lost_t].into_iter().flatten().fold(f64::INFINITY, jmin);
            s.value = r1(jmax(0.0, (perdida - self.hold_start_t) / 1000.0));
            s.fin_por("position_lost", t);
            return;
        }
        if fin(linea) {
            if linea < corte_ok {
                self.bad = true;
            } else if linea >= corte_ok + self.k("lineHys") {
                self.bad = false;
            }
        }
        if self.bad {
            self.bad_since.get_or_insert(eff);
            self.ok_since = None;
        } else {
            self.bad_since = None;
            self.ok_since.get_or_insert(eff);
        }
        if let Some((pe, _, _)) = self.pend {
            if self.ok_since.is_some_and(|o| eff - o >= self.k("restoreSec")) {
                self.resolver(s, true, t);
            } else if eff - pe >= self.k("cueWindowSec") {
                self.resolver(s, false, t);
            }
        }
        if s.fase != Fase::Ended && self.pend.is_none() && self.bad_since.is_some_and(|b| eff - b >= self.k("cueAfterSec")) {
            // sale de nuevo al tiro si el primer aviso falló y la cadera sigue fuera de la línea
            let clave = self.msg(sm);
            self.pend = Some((eff, t, clave));
            s.sticky = Some(("warn", texto(clave)));
            s.emit("cue", t, texto(clave));
        }
    }
}
