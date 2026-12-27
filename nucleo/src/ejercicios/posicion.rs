use super::*;

/* ------------------------------------------------------------------ posición inicial */

pub(super) fn msg_cadera(sm: &Sig) -> &'static str {
    if fin(sm[DEV]) && sm[DEV] > 0.0 { "raiseHip" } else { "lowerHip" }
}
pub(super) fn necesita(sm: &Sig, ks: &[usize]) -> bool {
    ks.iter().all(|&k| fin(sm[k]))
}
pub(super) fn de_frente(sm: &Sig) -> bool {
    fin(sm[SIDEVIEW]) && sm[SIDEVIEW] > cm("sideViewMax")
}

/// Primer problema de la posición inicial (clave de MENSAJES), o None.
pub(super) fn problema(prueba: Prueba, sm: &Sig, rodillas: bool, vaiven: f64) -> Option<&'static str> {
    match prueba {
        Prueba::Pushup => {
            if !necesita(sm, &[TORSO, ELBOW, LINE]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] > c("pushup", "startTorsoMax") { return Some("pushupPos"); }
            if sm[ELBOW] < c("pushup", "startElbowMin") { return Some("extend"); }
            let min = if rodillas { c("pushup", "minLineKnees") } else { c("pushup", "minLine") };
            (sm[LINE] < min).then(|| msg_cadera(sm))
        }
        Prueba::WallPush | Prueba::InclinePush => {
            let n = prueba.nombre();
            if !necesita(sm, &[TORSO, ELBOW, LINE]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] < c(n, "startTorsoMin") || sm[TORSO] > c(n, "startTorsoMax") {
                return Some(if prueba == Prueba::WallPush { "wallPos" } else { "inclinePos" });
            }
            if sm[ELBOW] < c(n, "startElbowMin") { return Some("extend"); }
            (sm[LINE] < c(n, "minLine")).then(|| msg_cadera(sm))
        }
        Prueba::Row => {
            let k = |n: &str| c("row", n);
            if !necesita(sm, &[TORSO, ELBOW, LINE, HANDSH]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] < k("startTorsoMin") || sm[TORSO] > k("startTorsoMax") || sm[HANDSH] < k("handAboveMin") { return Some("rowPos"); }
            if sm[ELBOW] < k("startElbowMin") { return Some("extend"); }
            (sm[LINE] < k("minLine")).then(|| msg_cadera(sm))
        }
        Prueba::Squat => {
            if !necesita(sm, &[TORSO, KNEE]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] < c("squat", "standTorso") { return Some("standTall"); }
            (sm[KNEE] < c("squat", "standKnee")).then_some("kneesStraight")
        }
        Prueba::Plank => {
            if !necesita(sm, &[TORSO, ELBOW, TILT, KNEE, LINE]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] > c("plank", "startTorsoMax") { return Some("plankPos"); }
            if sm[TILT] > c("plank", "armTiltMax") || sm[ELBOW] < c("plank", "elbowMin") || sm[ELBOW] > c("plank", "elbowMax") {
                return Some("plankArms");
            }
            if sm[KNEE] < c("plank", "kneeMin") { return Some("kneesStraight"); }
            (sm[LINE] < c("plank", "lineOk")).then(|| msg_cadera(sm))
        }
        Prueba::SidePlank => {
            let k = |n: &str| c("sideplank", n);
            if !necesita(sm, &[TORSO, ELBOW, TILT, KNEE, LINE, SIDEVIEW]) { return Some("notVisible"); }
            if !de_frente(sm) { return Some("faceCamera"); }
            if sm[TORSO] > k("startTorsoMax") { return Some("sidePlankPos"); }
            if sm[TILT] > k("armTiltMax") || sm[ELBOW] < k("elbowMin") || sm[ELBOW] > k("elbowMax") {
                return Some("plankArms");
            }
            if sm[KNEE] < k("kneeMin") { return Some("kneesStraight"); }
            (sm[LINE] < k("lineOk")).then(|| msg_cadera(sm))
        }
        Prueba::Bridge => {
            let k = |n: &str| c("bridge", n);
            if !necesita(sm, &[HIP, TORSO]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] > k("startTorsoMax") { return Some("bridgePos"); }
            if !fin(sm[LIFT]) || sm[LIFT] < k("liftMin") { return Some("liftLeg"); }
            (sm[HIP] < k("startHip")).then_some("raiseHip")
        }
        Prueba::GluteBridge => {
            let k = |n: &str| c("glutebridge", n);
            if !necesita(sm, &[HIP, TORSO]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] > k("startTorsoMax") { return Some("bridgePos"); }
            (sm[HIP] < k("startHip")).then_some("raiseHip")
        }
        Prueba::BenchDip => {
            let k = |n: &str| c("benchdip", n);
            if !necesita(sm, &[ELBOW, TORSO, HANDSH]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[TORSO] < k("startTorsoMin") || sm[HANDSH] > -k("supportMin") { return Some("benchDipPos"); }
            (sm[ELBOW] < k("startElbowMin")).then_some("extend")
        }
        Prueba::Hang => {
            if !necesita(sm, &[ELBOW, HANDSH]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[HANDSH] < c("hang", "hangMin") { return Some("hangPos"); }
            if sm[ELBOW] < c("hang", "startElbow") { return Some("hangStraight"); }
            (fin(vaiven) && vaiven > c("pullup", "stillSwing")).then_some("noSwing")
        }
        Prueba::Pullup => {
            if !necesita(sm, &[ELBOW, HANDSH]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            if sm[HANDSH] < c("pullup", "hangMin") { return Some("pullupPos"); }
            if sm[ELBOW] < c("pullup", "topElbow") { return Some("extend"); }
            (fin(vaiven) && vaiven > c("pullup", "stillSwing")).then_some("noSwing")
        }
        Prueba::Dip => {
            if !necesita(sm, &[ELBOW, HANDSH, TORSO]) { return Some("notVisible"); }
            if de_frente(sm) { return Some("sideOn"); }
            let apoyo = c("dip", "supportMin");
            if sm[TORSO] < c("dip", "startTorsoMin") || sm[HANDSH] > -apoyo * 0.5 { return Some("dipPos"); }
            if sm[ELBOW] < c("dip", "topElbow") || sm[HANDSH] > -apoyo { return Some("extend"); }
            None
        }
    }
}
