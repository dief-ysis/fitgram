/* ====================================================================
   FitGram — raíz de composición compartida por las pantallas.

   Arma los casos de uso (aplicacion/) con los adaptadores reales (infra/)
   una sola vez; cada pantalla importa de aquí el estado y la cuenta.
   ==================================================================== */

import { crearCuenta } from '../aplicacion/cuenta.mjs';
import { crearEstado } from '../aplicacion/estado.mjs';
import { clasificar } from '../dominio/clasificacion.mjs';
import { crearAlmacen } from '../infra/almacen.mjs';
import { crearCliente } from '../infra/servidor.mjs';
import { TODAS } from '../dominio/pruebas.mjs';

// El estado y su guardado viven en aplicacion/estado.mjs; la cuenta, en aplicacion/cuenta.mjs. Aquí solo se arman
// con los adaptadores reales (localStorage, fetch).
const almacen = crearAlmacen();

const Est = crearEstado(almacen, TODAS);

const S = Est.S;

const Cuenta = crearCuenta(almacen, crearCliente);

/** Clasifica con el perfil de la persona (o con otro, para el modo stand o las pruebas). */
const classify = (test, value, profile = S.profile) => clasificar(test, value, profile);

export { almacen, Est, S, Cuenta, classify };
