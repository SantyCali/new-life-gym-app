import {
  collection, onSnapshot, addDoc, deleteDoc, doc, getDoc, setDoc,
  serverTimestamp, query, orderBy, where, Timestamp, getDocs, updateDoc,
} from 'firebase/firestore';
import { db } from '../firebase';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { todayDateString } from './stepService';
import { duenoDelDni } from './perfilPrivadoService';

const COL = collection(db, 'ingresosActivos');
export const ACTIVE_MS = 90 * 60 * 1000; // 1 h 30 min
// Ninguna sesión de gym medida por la app pasa de 3 horas: si da más, es un
// error de medición (una salida detectada tarde o un ingreso viejo).
export const TOPE_MINUTOS_GYM = 180;
// Ingresos desde la medianoche (o desde hace 90 min, si es más temprano):
// alcanzan para los que están ahora y para el total del día.
export function subscribeToGymCheckins(onData) {
  const medianoche = new Date();
  medianoche.setHours(0, 0, 0, 0);
  const desde = Timestamp.fromMillis(Math.min(medianoche.getTime(), Date.now() - ACTIVE_MS));
  const q = query(COL, where('fechaHora', '>', desde), orderBy('fechaHora', 'desc'));
  return onSnapshot(q,
    snap => onData(snap.docs.map(d => ({ id: d.id, ...d.data() }))),
    err => console.error('[GymCheckins] Firestore error:', err.message, err.code)
  );
}

// Registro manual desde la app (entrenador) — compatible con los mismos campos
export async function addCheckin(nombre, dni = '') {
  await addDoc(COL, {
    nombre,
    dni,
    estado:    'manual',
    fechaHora: serverTimestamp(),
    activo:    true,
  });
}

// "Retirar": marca la salida con la hora (igual que el panel web), no borra el
// ingreso. Antes se borraba: se perdía la visita del historial y no se podía
// saber cuánto tiempo estuvo (minutos y calorías del gym).
export async function removeCheckin(id) {
  await updateDoc(doc(db, 'ingresosActivos', id), { activo: false, salidaEn: serverTimestamp() });
}

// URL del Web App de Apps Script para sincronizar ediciones al Excel.
// Dejá vacío para saltear la sincronización hasta tener la URL.
const SHEETS_SYNC_URL = 'https://script.google.com/macros/s/AKfycbwsM2B2MFSzH9QHGBQnaGaDJ29CpUlhJgTrKwjetjNejrxSYu_HM8NBpH-y3rRNbiO6/exec';

export async function deleteSocio(id) {
  await deleteDoc(doc(db, 'socios', id));

  if (SHEETS_SYNC_URL) {
    try {
      await fetch(SHEETS_SYNC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'delete', dni: id }),
      });
    } catch {
      // sync falla silenciosamente — Firestore ya está actualizado
    }
  }
}

export async function addSocio({ nombre, dni, fechaVencimiento }) {
  const id = dni.trim();
  const data = {
    nombre: nombre.trim(),
    dni: id,
    fechaVencimiento: fechaVencimiento ? Timestamp.fromDate(fechaVencimiento) : null,
  };
  await setDoc(doc(db, 'socios', id), data);

  if (SHEETS_SYNC_URL) {
    try {
      await fetch(SHEETS_SYNC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'add',
          nombre: data.nombre,
          dni: id,
          fechaVencimiento: fechaVencimiento ? fechaVencimiento.toISOString() : null,
        }),
      });
    } catch {
      // sync falla silenciosamente — Firestore ya está actualizado
    }
  }
}

export async function updateSocio(id, { nombre, dni, fechaVencimiento }) {
  const data = { nombre: nombre.trim(), dni: dni.trim() };
  data.fechaVencimiento = fechaVencimiento
    ? Timestamp.fromDate(fechaVencimiento)
    : null;
  await updateDoc(doc(db, 'socios', id), data);

  if (SHEETS_SYNC_URL) {
    try {
      await fetch(SHEETS_SYNC_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          originalDni: id,
          nombre: nombre.trim(),
          dni: dni.trim(),
          fechaVencimiento: fechaVencimiento ? fechaVencimiento.toISOString() : null,
        }),
      });
    } catch {
      // La sync al sheet falla silenciosamente — Firestore ya está actualizado
    }
  }
}

export async function getAllSocios() {
  const snap = await getDocs(collection(db, 'socios'));
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(s => s.nombre && s.dni)
    .sort((a, b) => (a.nombre ?? '').localeCompare(b.nombre ?? '', 'es'));
}

export async function getSociosQuotaStatus() {
  const snap = await getDocs(collection(db, 'socios'));
  const now        = Date.now();
  const twoDaysMs  = 1  * 24 * 60 * 60 * 1000; // gracia: solo el día del vencimiento
  const fourDaysMs = 4  * 24 * 60 * 60 * 1000; // "se acerca" = vence en ≤4 días
  const fifteenDaysMs = 15 * 24 * 60 * 60 * 1000; // ocultar si vencido hace >15 días

  const results = [];
  snap.docs.forEach(d => {
    const data  = d.data();
    const vencMs = data.fechaVencimiento?.toMillis?.() ?? null;
    let category;

    if (vencMs === null) {
      category = 'aldia';
    } else if (vencMs < now - fifteenDaysMs) {
      return; // vencido hace más de 15 días → no mostrar
    } else if (vencMs < now - twoDaysMs) {
      category = 'vencido'; // vencido hace más de 2 días → Tienen que pagar
    } else if (vencMs < now + fourDaysMs) {
      category = 'proximo'; // vence en ≤4 días (o venció hace ≤2 días) → Se acerca
    } else {
      category = 'aldia'; // vence en más de 4 días
    }

    results.push({ id: d.id, ...data, vencMs, category });
  });
  return results;
}

export async function getTodayHistory() {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const q = query(
    COL,
    where('fechaHora', '>', Timestamp.fromDate(midnight)),
    orderBy('fechaHora', 'desc'),
  );
  const snap = await getDocs(q);
  return snap.docs.map(d => ({ id: d.id, ...d.data() }));
}

export async function getSocioByDni(dni) {
  const snap = await getDoc(doc(db, 'socios', dni.trim()));
  if (!snap.exists()) return null;
  return { id: snap.id, ...snap.data() };
}

// ── Análisis (rápido) ─────────────────────────────────────────────────────────
// Antes cada vez que se abría (y al pasar de semana a mes) se bajaban de nuevo
// todos los ingresos del período. Ahora se baja UNA vez el mes (y la semana se
// cuenta de esos mismos datos), se guarda en el celular solo la hora de cada
// ingreso, y al abrir se muestra al instante lo guardado mientras se actualiza.
const CLAVE_ANALITICA = 'analiticaIngresos_v1';
const FRESCO_MS = 2 * 60 * 1000;   // menos de 2 min: ni se vuelve a pedir
let analitica = null;               // { en, horas: [ms, ...] } de los últimos 30 días

function contarIngresos(horas, days) {
  const desde = Date.now() - days * 24 * 60 * 60 * 1000;
  const byHour    = Array(24).fill(0);
  const byDay     = Array(7).fill(0);
  const byDayHour = Array(7).fill(null).map(() => Array(24).fill(0)); // [día][hora]
  for (const ms of horas) {
    if (ms <= desde) continue;
    const date = new Date(ms);
    const h = date.getHours();
    const day = date.getDay();
    byHour[h]++;
    byDay[day]++;
    byDayHour[day][h]++;
  }
  return { byHour, byDay, byDayHour };
}

// Lo último guardado (en memoria o en el celular), o null. Instantáneo.
export async function analiticaGuardada(days) {
  if (!analitica) {
    try { analitica = JSON.parse((await AsyncStorage.getItem(CLAVE_ANALITICA)) ?? 'null'); } catch {}
  }
  return analitica ? contarIngresos(analitica.horas, days) : null;
}

// Pide a Firebase los ingresos del mes (si lo guardado tiene más de 2 min).
export async function actualizarAnalitica(days) {
  if (!analitica || Date.now() - analitica.en > FRESCO_MS) {
    const cutoff = Timestamp.fromMillis(Date.now() - 30 * 24 * 60 * 60 * 1000);
    const snap = await getDocs(query(COL, where('fechaHora', '>', cutoff)));
    const horas = snap.docs.map((d) => d.data().fechaHora?.toMillis?.()).filter(Boolean);
    analitica = { en: Date.now(), horas };
    AsyncStorage.setItem(CLAVE_ANALITICA, JSON.stringify(analitica)).catch(() => {});
  }
  return contarIngresos(analitica.horas, days);
}

export async function getCheckinAnalytics(days = 30) {
  const cutoff = Timestamp.fromMillis(Date.now() - days * 24 * 60 * 60 * 1000);
  const snap = await getDocs(query(COL, where('fechaHora', '>', cutoff)));
  const byHour    = Array(24).fill(0);
  const byDay     = Array(7).fill(0);
  const byDayHour = Array(7).fill(null).map(() => Array(24).fill(0)); // [día][hora]
  snap.docs.forEach(d => {
    const date = d.data().fechaHora?.toDate?.();
    if (!date) return;
    const h   = date.getHours();
    const day = date.getDay();
    byHour[h]++;
    byDay[day]++;
    byDayHour[day][h]++;
  });
  return { byHour, byDay, byDayHour };
}

export async function findUserByDni(dni) {
  const buscado = dni.trim();
  let data = null;
  const uid = await duenoDelDni(buscado).catch(() => null);
  if (uid) {
    const snap = await getDoc(doc(db, 'users', uid));
    data = snap.exists() ? snap.data() : null;
  } else {
    // Cuentas que todavía no movieron sus datos personales.
    const snap = await getDocs(query(collection(db, 'users'), where('dni', '==', buscado)));
    data = snap.empty ? null : snap.docs[0].data();
  }
  if (!data) return null;
  return {
    nombre: [data.nombre, data.apellido].filter(Boolean).join(' '),
    dni: buscado,
  };
}

// Advance the user's routine day index on each new gym visit (once per day).
// Returns the index to use today.
export async function advanceRoutineDay(uid, diasCount) {
  if (!uid || !diasCount) return 0;
  const today = todayDateString();
  try {
    const ref  = doc(db, 'users', uid);
    const snap = await getDoc(ref);
    if (!snap.exists()) return 0;
    const { gymRoutineDayIndex, lastGymVisitDate } = snap.data();
    if (lastGymVisitDate === today) {
      return gymRoutineDayIndex ?? 0;
    }
    const nextIndex = gymRoutineDayIndex == null
      ? 0
      : (gymRoutineDayIndex + 1) % diasCount;
    await updateDoc(ref, { gymRoutineDayIndex: nextIndex, lastGymVisitDate: today });
    return nextIndex;
  } catch { return 0; }
}

// Misma regla de "presente" que usa el panel admin: algún check-in de ese DNI,
// no marcado inactivo, dentro de la ventana ACTIVE_MS y del día de hoy.
// Compartida por subscribeToUserPresence (listener en vivo) y
// getUserPresenceOnce (chequeo puntual, sin listener — ver más abajo).
function computePresence(docs) {
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const midnightMs = midnight.getTime();
  const cutoffMs   = Date.now() - ACTIVE_MS;

  let latestCheckinMs = 0;
  const present = docs.some(d => {
    const data = d.data();
    if (data.activo === false) return false;
    const ms = data.fechaHora?.toMillis?.() ?? 0;
    if (ms > latestCheckinMs) latestCheckinMs = ms;
    return ms > midnightMs && ms > cutoffMs;
  });

  return { present, latestCheckinMs };
}

// Subscribe to whether a specific DNI has an active check-in within the last ACTIVE_MS.
// Applies the same 90-min window as the admin panel.
// Also schedules a local timer to auto-clear presence when the window expires,
// so the banner disappears even if Firestore doesn't update.
// Ingresos de un DNI desde un momento (ms). Antes se pedían TODOS sus
// ingresos (90 y pico para alguien que va seguido: esas lecturas cada vez que
// se abría la app y, en Android, cada 15 min con la app cerrada), aunque la
// presencia solo mira los de hoy y de la última hora y media. Usa el índice
// dni + fechaHora; sin índice, la consulta de antes (mismo resultado).
function consultaIngresosDesde(gymDni, desdeMs, conIndice = true) {
  return conIndice
    ? query(COL, where('dni', '==', gymDni.trim()), where('fechaHora', '>', Timestamp.fromMillis(desdeMs)))
    : query(COL, where('dni', '==', gymDni.trim()));
}

export function subscribeToUserPresence(gymDni, onPresent) {
  let expiryTimer = null;

  // Desde la medianoche (o la última hora y media, si es más temprano): no se
  // necesita nada anterior. Los ingresos nuevos llegan igual al listener.
  const medianoche = new Date();
  medianoche.setHours(0, 0, 0, 0);
  const desdeMs = Math.min(medianoche.getTime(), Date.now() - ACTIVE_MS);
  let unsub = () => {};
  const escuchar = (conIndice) => { unsub = onSnapshot(consultaIngresosDesde(gymDni, desdeMs, conIndice), snap => {
    if (expiryTimer) { clearTimeout(expiryTimer); expiryTimer = null; }

    const { present, latestCheckinMs } = computePresence(snap.docs);
    onPresent(present, latestCheckinMs);

    if (present && latestCheckinMs > 0) {
      const remaining = ACTIVE_MS - (Date.now() - latestCheckinMs);
      if (remaining > 0) expiryTimer = setTimeout(() => onPresent(false, latestCheckinMs), remaining);
    }
  }, err => {
    // Sin el índice: se vuelve a escuchar con la consulta de antes.
    if (conIndice && err?.code === 'failed-precondition') { escuchar(false); return; }
    console.error('[GymPresence] Firestore error:', err.code, err.message);
    onPresent(false, 0);
  }); };
  escuchar(true);

  return () => { if (expiryTimer) clearTimeout(expiryTimer); unsub(); };
}

// Chequeo puntual (sin listener) de la misma presencia, para usar desde la
// tarea en background — ahí no hay un componente montado que pueda sostener
// un onSnapshot en vivo. Devuelve { present, latestCheckinMs }.
// Mira las últimas 6 horas: la tarea en segundo plano solo usa el último
// ingreso si es posterior a una entrada guardada de hace menos de 4 horas.
export async function getUserPresenceOnce(gymDni) {
  const desdeMs = Date.now() - 6 * 60 * 60 * 1000;
  let snap;
  try { snap = await getDocs(consultaIngresosDesde(gymDni, desdeMs)); }
  catch { snap = await getDocs(consultaIngresosDesde(gymDni, desdeMs, false)); }
  return computePresence(snap.docs);
}