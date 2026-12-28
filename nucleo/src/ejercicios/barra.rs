use super::*;

/* ------------------------------------------------------------------ pruebas con barra */

/// La línea de la barra es la altura de las manos en reposo: se fija al principio, se vuelve a fijar en cada
/// reposo hasta la primera repetición y después solo se desvía despacio. Manos fuera de la línea (o, en
/// dominadas, bajo los hombros) durante lostSec = soltó / se bajó -> 'position_lost'.
pub(super) struct Barra {
    pub(super) rep: Repeticiones,
    pub(super) off_since: Option<f64>,
    pub(super) last_eff: Option<f64>,
}

impl Barra {
    pub(super) fn reposo(&self, sm: &Sig) -> bool {
        let k = |x: &str| self.rep.k(x);
        fin(sm[ELBOW]) && sm[ELBOW] >= k("topElbow") && fin(sm[HANDSH]) && if self.rep.prueba == Prueba::Pullup {
            sm[HANDSH] >= k("hangMin")
        } else {
            sm[HANDSH] <= -k("supportMin") && fin(sm[TORSO]) && sm[TORSO] >= k("startTorsoMin")
        }
    }

    pub(super) fn paso(&mut self, s: &mut Nucleo, sm: &Sig, t: f64) {
        let dt = self.last_eff.map_or(0.0, |l| s.eff - l);
        let (hy, tl) = (sm[HANDY], sm[TL]);
        self.last_eff = Some(s.eff);
        let escala = fin(hy) && fin(tl) && tl > 1e-6;
        let off_bar = self.rep.k("offBar");
        if escala {
            if self.rep.bar.is_none() || (!self.rep.started && self.reposo(sm)) {
                self.rep.bar = Some(hy);
            } else if let Some(b) = self.rep.bar {
                if self.rep.st == Etapa::Top && self.reposo(sm) && (hy - b).abs() < off_bar * tl {
                    self.rep.bar = Some(b + (hy - b) * (dt / self.rep.k("barFollowSec")).min(1.0));
                }
            }
        }
        let b = self.rep.bar.unwrap_or(f64::NAN);
        let fuera = escala
            && ((self.rep.started && (hy - b).abs() > off_bar * tl)
                || (self.rep.prueba == Prueba::Pullup && fin(sm[HANDSH]) && sm[HANDSH] < -self.rep.k("handsLow")));
        if fuera {
            let desde = *self.off_since.get_or_insert(s.eff);
            if s.eff - desde >= self.rep.k("lostSec") {
                s.fin_por("position_lost", t);
                return;
            }
        } else {
            self.off_since = None;
            self.rep.ciclo(s, sm, t);
        }
        if s.fase != Fase::Ended {
            self.rep.relojes(s, t);
        }
    }
}
