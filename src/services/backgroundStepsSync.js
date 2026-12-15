// Tarea en segundo plano que hace, con la app cerrada, todo lo que antes solo
// pasaba con la app abierta: subir los pasos, acreditar sus puntos (que son los
// que cuentan para los torneos), cortar la racha si se rompió y, en Android,
// detectar la presencia en el gym (ver checkGymPresenceInBackground).
//
// Quién decide cuándo corre es el sistema operativo:
// - Android (WorkManager): cada 15 min como mínimo. En fabricantes agresivos
//   con la batería (Xiaomi/MIUI, por ejemplo) hay que dejar la app "sin
//   restricciones" para que corra con regularidad.
// - iOS (BGTaskScheduler): mucho menos seguido y sin horario garantizado,
//   típicamente de noche o mientras se carga el celular. Como el sensor del
//   iPhone guarda 7 días de pasos, cada vez que corre recupera todos los días
//   que falten, así que los puntos no se pierden aunque tarde.
//
// El nombre del archivo y el ID de la tarea quedaron del sync de pasos original;
// el ID ya está registrado en dispositivos existentes, así que no se renombra.
import * as TaskManager from 'expo-task-manager';
import * as BackgroundTask from 'expo-background-task';
import { Platform } from 'react-native';
import { onAuthStateChanged } from 'firebase/auth';
import { auth, db } from '../firebase';
import {
  getNativeSteps, nativeServiceAvailable, getNativeStepHistory,
  getPendingHistorySync, clearPendingHistorySync,
} from './nativeStepService';
import {
  todayDateString, localDateString, getStepsForDate, getStepsSinceMidnight, isPedometerAvailable,
} from './stepService';
import { acreditarDias } from './stepRewardsService';
import { cortarRachaSiSeRompio } from './gamificationService';
import { actualizarMisTorneos, CLAVE_PROXIMO_CIERRE } from './torneoService';
import { revisarAvisosDeTorneos } from './avisoTorneoService';
import { checkGymPresenceInBackground } from './backgroundGymSync';
import { programarAvisosDeCuota } from './avisoCuotaService';
import { leerPrivado } from './perfilPrivadoService';
import { doc, getDoc } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { acreditarVisitasGym } from './visitasGymService';
import { avisarSiEstaCerca } from './avisoMetaService';
import { recuperarSesionEnSegundoPlano } from './respaldoSesion';

export const BACKGROUND_STEPS_TASK = 'nlg-background-steps-sync';

// Días que se revisan hacia atrás: 30, para que nadie pierda pasos aunque no
// abra la app en semanas. En iPhone, Salud guarda todo el historial (el
// sensor solo 7 días: getStepsForDate toma el mayor de los dos). En Android
// el servicio nativo guarda los últimos 30 días.
const DIAS_ATRAS = 30;

// Pasos de hoy y de los días anteriores disponibles en este celular, como
// { 'YYYY-MM-DD': pasos }. Lo usan la tarea en segundo plano y StepContext al
// abrir la app, así las dos vías acreditan exactamente lo mismo.
export async function leerPasosDelCelular() {
  const hoy = todayDateString();
  const pasos = {};

  if (Platform.OS === 'android' && nativeServiceAvailable) {
    Object.assign(pasos, await getNativeStepHistory());
    const pendiente = await getPendingHistorySync();
    if (pendiente?.date && pendiente.steps > (pasos[pendiente.date] ?? 0)) {
      pasos[pendiente.date] = pendiente.steps;
    }
    pasos[hoy] = await getNativeSteps();
  } else if (Platform.OS === 'ios' && (await isPedometerAvailable())) {
    for (let i = DIAS_ATRAS; i >= 1; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const n = await getStepsForDate(d);
      if (n > 0) pasos[localDateString(d)] = n;
    }
    try { pasos[hoy] = await getStepsSinceMidnight(); } catch {}
  }

  for (const f of Object.keys(pasos)) if (!(pasos[f] > 0)) delete pasos[f];
  return pasos;
}

// Sube los pasos del celular y acredita sus puntos. Idempotente: se puede
// llamar las veces que sea (ver stepRewardsService).
//
// `enSegundoPlano`: con la app cerrada, las visitas al gym, los torneos y el
// aviso de cuota se revisan como mucho una vez por hora (ver tocaRevisarTodo).
// Antes corrían en cada pasada (en Android, hasta cada 5 min mientras la
// persona caminaba) y releían sus ingresos y torneos: era lo que más lecturas
// gastaba. Pasos, puntos por pasos y racha siguen en cada pasada. Con la app
// abierta (StepContext) se revisa todo, siempre.
export async function sincronizarPasosYPuntos(uid, { enSegundoPlano = false } = {}) {
  if (!uid) return;
  const pasos = await leerPasosDelCelular();
  await acreditarDias(uid, pasos);

  // El slot viejo de Android ya quedó dentro del historial acreditado.
  if (Platform.OS === 'android' && nativeServiceAvailable) {
    await clearPendingHistorySync();
  }
  await cortarRachaSiSeRompio(uid);
  let pub = null;
  try {
    pub = await getDoc(doc(db, 'users', uid));
    // Aviso "estás muy cerca de tu meta" (80%), una vez por día.
    const hoy = todayDateString();
    await avisarSiEstaCerca(uid, hoy, pasos[hoy] ?? 0, pub.data()?.dailyStepGoal ?? 10000, pub.data()?.rol).catch(() => {});
  } catch {}

  if (enSegundoPlano && !(await tocaRevisarTodo())) return;
  await AsyncStorage.setItem(CLAVE_REVISADO_EN, String(Date.now())).catch(() => {});

  // Visitas al gym de los últimos 30 días que no se hayan acreditado (aunque
  // la app haya estado cerrada mientras estaba en sala).
  let gymDni = null;
  let privadoLeido = false;
  try {
    if (!pub) pub = await getDoc(doc(db, 'users', uid));
    ({ gymDni } = await leerPrivado(uid, pub.exists() ? pub.data() : {}));
    privadoLeido = true;
    await acreditarVisitasGym(uid, gymDni);
  } catch {}
  // Foto de sus puntos en los torneos en curso (ver torneoService).
  await actualizarMisTorneos(uid).catch(() => {});
  // Avisos de torneos (te sumaron / terminó), también con la app cerrada.
  await revisarAvisosDeTorneos(uid).catch(() => {});
  // Aviso de cuota: si renovó sin abrir la app, se corre a la fecha nueva.
  // (Como antes: también sin DNI, que es lo que borra avisos viejos; no si
  // no se pudo leer el perfil.)
  if (enSegundoPlano && privadoLeido) await programarAvisosDeCuota(gymDni).catch(() => {});
}

const CLAVE_REVISADO_EN = 'nlg_fondo_revisado_en';
const REVISAR_CADA_MS = 60 * 60 * 1000;
const ANTES_DEL_CIERRE_MS = 3 * 60 * 60 * 1000;

// ¿Toca revisar visitas y torneos en esta pasada en segundo plano? Una vez por
// hora; y en las últimas 3 horas de un torneo en curso, en cada pasada, para
// que la tabla final quede con todo lo que hizo (al cerrar no se actualiza más).
async function tocaRevisarTodo() {
  try {
    const ahora = Date.now();
    const ultimo = Number(await AsyncStorage.getItem(CLAVE_REVISADO_EN)) || 0;
    if (ahora - ultimo >= REVISAR_CADA_MS) return true;
    const fin = Number(await AsyncStorage.getItem(CLAVE_PROXIMO_CIERRE)) || 0;
    return fin > ahora && fin - ahora <= ANTES_DEL_CIERRE_MS;
  } catch {
    return true;
  }
}

// La sesión de Firebase Auth se restaura de forma asíncrona desde AsyncStorage
// al arrancar — en una tarea headless puede no estar lista todavía apenas se
// importa el módulo, así que se espera a que resuelva (con límite de tiempo).
function waitForAuthUser(timeoutMs = 5000) {
  return new Promise((resolve) => {
    if (auth.currentUser) { resolve(auth.currentUser); return; }
    let done = false;
    let unsub = () => {};
    const finish = (user) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      unsub();
      resolve(user);
    };
    const timer = setTimeout(() => finish(auth.currentUser), timeoutMs);
    unsub = onAuthStateChanged(auth, finish);
  });
}

// Usuario para la tarea en segundo plano. Si Firebase borró la sesión al
// arrancar (pasa seguido en Android: ver respaldoSesion), se recupera con la
// copia. Antes acá se cortaba todo y los pasos se subían (los sube el servicio
// nativo) pero nunca se acreditaban: ni puntos ni racha.
async function usuarioParaSegundoPlano() {
  const user = await waitForAuthUser();
  if (user?.uid) return user;
  return recuperarSesionEnSegundoPlano(auth);
}

// defineTask debe correr en el scope global (no dentro de un componente) para
// que el sistema operativo pueda invocar la tarea aunque la app esté cerrada.
// Lo mismo que la tarea de segundo plano, para llamarlo desde otros lados
// (servicio de pasos de Android, aviso de Salud en iPhone).
let enCurso = null;
// Tope para una pasada: si algo queda colgado (una transacción sin red, por
// ejemplo), enCurso no se liberaba nunca y ese proceso no volvía a acreditar.
const TOPE_PASADA_MS = 3 * 60 * 1000;
export function sincronizarEnSegundoPlano() {
  // Si ya hay una corriendo (tarea + aviso juntos), no se larga otra.
  if (!enCurso) {
    let tope;
    enCurso = Promise.race([
      sincronizarAhora(),
      new Promise((resolve) => { tope = setTimeout(resolve, TOPE_PASADA_MS); }),
    ]).finally(() => { clearTimeout(tope); enCurso = null; });
  }
  return enCurso;
}

async function sincronizarAhora() {
  const user = await usuarioParaSegundoPlano();
  if (!user?.uid) return;
  await sincronizarPasosYPuntos(user.uid, { enSegundoPlano: true });
}

TaskManager.defineTask(BACKGROUND_STEPS_TASK, async () => {
  try {
    const user = await usuarioParaSegundoPlano();
    if (!user?.uid) return BackgroundTask.BackgroundTaskResult.Success;

    // Presencia en el gym (entrada/salida + XP + minutos): solo Android, que
    // es donde la tarea corre con la frecuencia suficiente para detectarla.
    if (Platform.OS === 'android') {
      await checkGymPresenceInBackground(user.uid);
    }

    // (El aviso de cuota ahora va adentro, con el resto de lo de cada hora.)
    await sincronizarPasosYPuntos(user.uid, { enSegundoPlano: true });
    return BackgroundTask.BackgroundTaskResult.Success;
  } catch {
    return BackgroundTask.BackgroundTaskResult.Failed;
  }
});

// Se llama una vez al iniciar la app (ver useSteps.js) — idempotente.
export async function registerBackgroundStepsSync() {
  try {
    const status = await BackgroundTask.getStatusAsync();
    if (status !== BackgroundTask.BackgroundTaskStatus.Available) return;
    const isRegistered = await TaskManager.isTaskRegisteredAsync(BACKGROUND_STEPS_TASK);
    if (!isRegistered) {
      await BackgroundTask.registerTaskAsync(BACKGROUND_STEPS_TASK, { minimumInterval: 15 });
    }
  } catch {}
}
