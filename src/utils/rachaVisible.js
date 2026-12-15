// Racha que se muestra (Inicio, Perfil, Racha).
//
// La racha la guarda el servidor al acreditar los pasos (stepRewardsService),
// pero eso puede tardar o fallar: pasos del reloj que llegan de golpe, la app
// que se cierra enseguida, la sesión que se cae. Antes se veía el anillo dorado
// de la meta y "0 días" al lado. Ahora:
//  - Si hoy ya se llegó a la meta y el servidor todavía no lo contó, se muestra
//    como va a quedar (ayer contado → +1; si no, 1).
//  - Si el último día contado no es hoy ni ayer, la racha ya se cortó aunque el
//    servidor todavía no la haya puesto en 0 (eso lo hace al sincronizar).
import { localDateString } from '../services/stepService';

export function rachaVisible(profile, metaHoyCumplida) {
  const hoy = localDateString(new Date());
  const ayerFecha = new Date();
  ayerFecha.setDate(ayerFecha.getDate() - 1);
  const ayer = localDateString(ayerFecha);

  const ultimo = profile?.lastActiveDate ?? null;
  const guardada = profile?.racha ?? 0;
  let racha;
  if (metaHoyCumplida && ultimo !== hoy) racha = ultimo === ayer ? guardada + 1 : 1;
  else racha = (ultimo === hoy || ultimo === ayer) ? guardada : 0;

  return { racha, mejor: Math.max(profile?.mejorRacha ?? 0, racha) };
}
