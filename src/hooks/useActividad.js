import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { registrarActividad, salirDeLaApp, guardarNombreActividad } from '../services/actividadService';

const LATIDO_MS = 2 * 60 * 1000;     // "estoy acá" cada 2 min con la app al frente (cuida el límite gratis de Firebase)
const NUEVA_APERTURA_MS = 5 * 60 * 1000; // volver después de 5 min cuenta como otra apertura

// Registra la actividad del usuario en la app (ver actividadService).
// Solo cuenta cuando la app está de verdad en pantalla. El iPhone despierta la
// app en segundo plano cada tanto (para leer los pasos de Salud) y la vuelve a
// dormir: eso NO es "en vivo", ni "activo", ni una apertura. Antes, al volver a
// dormirse se guardaba la hora de "activo" (o al arrancar dormida se registraba
// como abierta) y aparecía gente activa con 0 aperturas.
export default function useActividad(uid, nombre, apellido) {
  const datosRef = useRef({ nombre, apellido });
  datosRef.current = { nombre: nombre ?? '', apellido: apellido ?? '' };

  useEffect(() => {
    if (!uid) return;
    let latido = null;
    let enPantalla = false;   // ¿la persona la tiene abierta ahora?
    let salioEn = 0;
    let yaAbrio = false;      // la primera vez en pantalla cuenta como apertura

    const arrancar = (abrio) => {
      enPantalla = true;
      registrarActividad(uid, { abrio, ...datosRef.current });
      clearInterval(latido);
      latido = setInterval(() => {
        if (AppState.currentState === 'active') registrarActividad(uid, datosRef.current);
      }, LATIDO_MS);
    };

    // Si arranca dormida (despertada por el sistema), espera a que la abran.
    if (AppState.currentState === 'active') {
      yaAbrio = true;
      arrancar(true);
    }
    const sub = AppState.addEventListener('change', (estado) => {
      if (estado === 'active') {
        if (enPantalla) return;
        const abrio = !yaAbrio || (salioEn > 0 && Date.now() - salioEn >= NUEVA_APERTURA_MS);
        yaAbrio = true;
        arrancar(abrio);
        salioEn = 0;
      } else if (estado === 'background') {
        clearInterval(latido);
        // Solo si de verdad estaba en pantalla: un despertar en segundo plano
        // que se vuelve a dormir no toca la actividad.
        if (!enPantalla) return;
        enPantalla = false;
        salioEn = Date.now();
        salirDeLaApp(uid);
      }
    });
    return () => { clearInterval(latido); sub.remove(); };
  }, [uid]);

  // Cuando termina de cargar el perfil, el nombre se guarda en el momento
  // (solo el nombre: no cuenta como actividad).
  useEffect(() => {
    if (uid && nombre) guardarNombreActividad(uid, nombre, apellido ?? '');
  }, [uid, nombre, apellido]);
}
