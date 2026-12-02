// ¿Se está viendo la pantalla de carga (SplashLoader)? Los avisos de festejo y
// el anillo dorado de Inicio esperan a que termine, para no encimarse.
import { useSyncExternalStore } from 'react';

let visible = false;
const avisar = new Set();

export function setPantallaCargaVisible(v) {
  if (visible === v) return;
  visible = v;
  avisar.forEach((f) => f());
}

export function usePantallaCargaVisible() {
  return useSyncExternalStore(
    (cb) => { avisar.add(cb); return () => avisar.delete(cb); },
    () => visible,
  );
}
