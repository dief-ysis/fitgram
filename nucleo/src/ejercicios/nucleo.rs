use super::*;

/* ------------------------------------------------------------------ núcleo común */

#[derive(Clone, Copy, PartialEq)]
pub(super) enum Fase {
    Waiting,
    Active,
    Ended,
}

pub(super) struct Nucleo {
    pub(super) prueba: Prueba,
    pub(super) rodillas: bool,
    pub(super) started: bool,
    pub(super) fase: Fase,
    pub(super) value: f64,
    pub(super) invalid: f64,
    pub(super) log: Vec<(f64, bool, Option<&'static str>)>,
    pub(super) eventos: Vec<(&'static str, f64, &'static str)>,
    pub(super) timed: Option<(&'static str, &'static str, f64)>,
    pub(super) sticky: Option<(&'static str, &'static str)>,
    pub(super) visible: bool,
    pub(super) end_reason: Value,
    pub(super) last_t: Option<f64>,
    pub(super) frozen: f64,
    pub(super) start_eff: f64,
    pub(super) eff: f64,
    pub(super) bad_start: Option<f64>,
    pub(super) lado: Option<usize>,
    pub(super) cur: Sig,
    pub(super) sm: Suavizador,
}

impl Nucleo {
    pub(super) fn nuevo(prueba: Prueba, rodillas: bool) -> Self {
        Nucleo { prueba, rodillas, started: false, fase: Fase::Waiting, value: 0.0, invalid: 0.0, log: vec![], eventos: vec![],
            timed: None, sticky: None, visible: true, end_reason: Value::Null, last_t: None, frozen: 0.0, start_eff: 0.0, eff: 0.0,
            bad_start: None, lado: None, cur: [f64::NAN; NSIG], sm: Suavizador::nuevo() }
    }
    pub(super) fn emit(&mut self, tipo: &'static str, t: f64, msg: &'static str) {
        self.eventos.push((tipo, t, msg));
    }
    pub(super) fn aviso(&mut self, nivel: &'static str, msg: &'static str, seg: f64) {
        self.timed = Some((nivel, msg, self.eff + seg));
    }
    pub(super) fn terminar(&mut self, razon: Value, t: f64) {
        if self.fase == Fase::Ended {
            return;
        }
        self.fase = Fase::Ended;
        let txt = razon.as_str().and_then(|r| FIN.iter().find(|(k, _)| *k == r)).map_or(FIN[0].1, |x| x.1);
        self.end_reason = razon;
        self.sticky = None;
        self.timed = None;
        self.emit("end", t, txt);
    }
    pub(super) fn fin_por(&mut self, razon: &str, t: f64) {
        self.terminar(json!(razon), t);
    }

    pub(super) fn estado(&mut self) -> Value {
        let vivo = self.fase != Fase::Ended;
        let timed = self.timed.filter(|x| x.2 > self.eff).map(|(n, m, _)| json!({ "level": n, "msg": m }));
        let cue = if !vivo {
            Value::Null
        } else if !self.visible {
            json!({ "level": "bad", "msg": texto("notVisible") })
        } else if let Some((n, m)) = self.sticky {
            json!({ "level": n, "msg": m })
        } else {
            timed.unwrap_or(Value::Null)
        };
        let eventos: Vec<Value> = self.eventos.drain(..).map(|(tipo, t, m)| json!({ "type": tipo, "t": num_o_nulo(t), "msg": m })).collect();
        let m = &self.cur;
        let hk = if fin(m[HIPKNEE]) { num_o_nulo(redondear(m[HIPKNEE] * 100.0) / 100.0) } else { Value::Null };
        json!({
            "test": self.prueba.nombre(),
            "phase": match self.fase { Fase::Waiting => "waiting", Fase::Active => "active", Fase::Ended => "ended" },
            "value": num_o_nulo(self.value), "invalid": num_o_nulo(self.invalid), "cue": cue, "events": eventos,
            "metrics": { "elbow": num_o_nulo(r1(m[ELBOW])), "knee": num_o_nulo(r1(m[KNEE])), "hip": num_o_nulo(r1(m[HIP])),
                "line": num_o_nulo(r1(m[LINE])), "torso": num_o_nulo(r1(m[TORSO])), "hipKnee": hk },
            "visible": self.visible,
            "log": self.log.iter().map(|(t, v, r)| json!({ "t": num_o_nulo(*t), "valid": v, "reason": r.map(texto) })).collect::<Vec<_>>(),
            "endReason": self.end_reason,
            // Segundos en que la app NO estuvo mirando: sin esto el resultado sale bajo sin decir por qué.
            "sinVer": num_o_nulo(r1(self.frozen)),
        })
    }
}
