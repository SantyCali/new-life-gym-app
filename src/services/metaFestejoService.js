// Festejo de la meta diaria de pasos (anillo de fuego de Inicio): una vez por
// día y por cuenta. Se marca cuando el festejo realmente se ve en pantalla, así
// que si llegó a la meta estando en otra pestaña, sale al volver a Inicio.
// Queda guardado en el celular: no gasta lecturas de Firestore.
import AsyncStorage from '@react-native-async-storage/async-storage';

const claveDelDia = (uid, fecha) => `metaFestejada_${uid}_${fecha}`;

export async function metaYaFestejada(uid, fecha) {
  if (!uid || !fecha) return true;
  return (await AsyncStorage.getItem(claveDelDia(uid, fecha)).catch(() => null)) === '1';
}

export async function marcarMetaFestejada(uid, fecha) {
  if (!uid || !fecha) return;
  await AsyncStorage.setItem(claveDelDia(uid, fecha), '1').catch(() => {});
}
