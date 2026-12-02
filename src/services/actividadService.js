// Actividad en la app (solo la ven los testers, pantalla Actividad):
//   - mientras la app está abierta y al frente, cada 2 minutos "estoy acá"
//     (ultima + enApp) → el círculo verde EN VIVO;
//   - cada vez que se abre (o vuelve después de 5 min en segundo plano),
//     +1 apertura, en total y por día;
//   - plataforma y versión, para saber quién no actualizó.
// En una colección aparte (actividad/{uid}) y no en el perfil: tocar el perfil
// cada minuto haría que se redibujen todas las pantallas que lo usan.
import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { collection, doc, increment, onSnapshot, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '../firebase';
import { todayDateString } from './stepService';
import { getRegistroPasos } from './nativeStepService';
import { tomarMotivoSesionPerdida } from './respaldoSesion';

function versionDeLaApp() {
  const v = Constants.expoConfig?.version ?? '';
  let update = null;
  try { update = require('expo-updates').updateId ?? null; } catch {}
  return update ? `${v} · update ${update.slice(0, 6)}` : v;
}

// Marca y modelo del celular ("Motorola moto g54 5G · Android 14"). Sirve
// para saber qué celulares cierran la app y le apagan el contador de pasos, y
// darle a cada uno los pasos exactos de su marca.
function celularDeLaApp() {
  try {
    const Device = require('expo-device');
    const marca = Device.manufacturer || Device.brand || '';
    const modelo = Device.modelName || '';
    const nombre = modelo.toLowerCase().startsWith(marca.toLowerCase()) ? modelo : `${marca} ${modelo}`.trim();
    const sistema = Platform.OS === 'ios' ? 'iOS' : 'Android';
    return nombre ? `${nombre} · ${sistema} ${Device.osVersion ?? ''}`.trim() : null;
  } catch {
    return null;
  }
}

export function registrarActividad(uid, { abrio = false, nombre = '', apellido = '' } = {}) {
  if (!uid) return Promise.resolve();
  const datos = {
    ultima: serverTimestamp(),
    enApp: true,
    plataforma: Platform.OS,
    version: versionDeLaApp(),
  };
  const celular = celularDeLaApp();
  if (celular) datos.celular = celular;
  // El nombre solo si ya se cargó el perfil (si no, quedaba "Sin nombre").
  if (nombre) datos.nombre = nombre;
  if (apellido) datos.apellido = apellido;
  if (abrio) {
    datos.aperturas = increment(1);
    datos.ultimaApertura = serverTimestamp();
    datos.dias = { [todayDateString()]: increment(1) };
  }
  // Si al arrancar Firebase le había borrado la sesión (ver respaldoSesion),
  // el motivo se sube una vez, para encontrar la causa.
  const guardar = async () => {
    const perdida = abrio ? await tomarMotivoSesionPerdida() : null;
    if (perdida) datos.sesionPerdida = { ...perdida, subidoEn: serverTimestamp() };
    return setDoc(doc(db, 'actividad', uid), datos, { merge: true }).catch(() => {});
  };
  // Android: al abrir, también el registro del contador de pasos (cuándo se
  // paró, quién lo revivió, si la batería tiene restricciones). Así se puede
  // ver por qué a alguien no le contó sin tener su celular.
  if (abrio && Platform.OS === 'android') {
    return getRegistroPasos().then((r) => {
      if (r) {
        datos.contador = {
          eventos: (r.eventos ?? []).slice(-40),
          bateriaSinRestricciones: !!r.bateriaSinRestricciones,
          vivo: !!r.vivo,
          leidoEn: serverTimestamp(),
        };
      }
      return guardar();
    }).catch(guardar);
  }
  return guardar();
}

// Solo el nombre (sin tocar "ultima" ni "enApp"): cargar el perfil no es estar
// usando la app (puede ser el iPhone despertándola en segundo plano).
export function guardarNombreActividad(uid, nombre, apellido = '') {
  if (!uid || !nombre) return Promise.resolve();
  return setDoc(doc(db, 'actividad', uid), { nombre, apellido }, { merge: true }).catch(() => {});
}

export function salirDeLaApp(uid) {
  if (!uid) return Promise.resolve();
  return setDoc(doc(db, 'actividad', uid), { enApp: false, ultima: serverTimestamp() }, { merge: true }).catch(() => {});
}

export function subscribeActividad(callback) {
  return onSnapshot(
    collection(db, 'actividad'),
    (snap) => callback(snap.docs.map((d) => ({ uid: d.id, ...d.data() }))),
    () => callback(null),
  );
}
