import { createContext, useContext, useState, useEffect, useRef, useCallback } from 'react';
import { Platform, AppState } from 'react-native';
import Constants from 'expo-constants';
import AsyncStorage from '@react-native-async-storage/async-storage';
import useAuth from '../hooks/useAuth';
import useUserProfile from '../hooks/useUserProfile';
import useActividad from '../hooks/useActividad';
import { subscribeToUserPresence, advanceRoutineDay, ACTIVE_MS, TOPE_MINUTOS_GYM } from '../services/gymService';
import { checkGymPresenceInBackground } from '../services/backgroundGymSync';
import { subscribeToClientRoutine } from '../services/routineService';
import {
  checkAndAwardGymReward, XP_GYM_VISIT,
  markGymRewardPending, clearGymRewardPending, flushPendingGymReward,
} from '../services/gamificationService';
import { subscribeToAnnouncement } from '../services/announcementService';
import { doc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../firebase';
import GymCelebrationModal from '../components/ui/GymCelebrationModal';
import LevelUpModal from '../components/ui/LevelUpModal';
import LogroCompletadoModal from '../components/ui/LogroCompletadoModal';
import CumpleModal from '../components/ui/CumpleModal';
import { useStepContext } from './StepContext';
import { metaYaFestejada, marcarMetaFestejada } from '../services/metaFestejoService';
import { todayDateString } from '../services/stepService';
import { usePantallaCargaVisible } from '../utils/pantallaCarga';
import { precargarSonidoGym } from '../utils/playSound';
import { programarSaludoDeCumple, tocaFestejo, marcarFestejoVisto } from '../services/cumpleService';
import { LOGROS_DEF } from '../constants/logros';
import { migrarYRepararLogros, revisarLogros } from '../services/logrosService';
import { moverDatosPrivados } from '../services/perfilPrivadoService';
import { actualizarMisTorneos } from '../services/torneoService';
import { suscribirAvisosDeCuota } from '../services/avisoCuotaService';
import { suscribirAvisosDeTorneos } from '../services/avisoTorneoService';

// Dynamic import — evita que expo-notifications se inicialice en Expo Go (SDK 53+)
// y dispare el warning de push. Las notificaciones locales siguen funcionando.
const IS_EXPO_GO = Constants.executionEnvironment === 'storeClient' || Constants.appOwnership === 'expo';
const Notifications = IS_EXPO_GO ? null : require('expo-notifications');

if (Notifications) {
  Notifications.setNotificationHandler({
    handleNotification: async () => ({
      shouldShowAlert: true,
      shouldPlaySound: true,
      shouldSetBadge: false,
    }),
  });
}

// ── Fila de festejos ──────────────────────────────────────────────────────────
// "Estás en el gym", subir de nivel, logros y cumple salen de a uno. Antes cada
// uno era un Modal suelto y podían abrirse dos o tres juntos (al entrar al gym
// se suman XP, nivel y logros casi al mismo tiempo): uno quedaba invisible
// arriba y la app no respondía a los toques hasta cerrarla.
// Orden: primero el del gym, después nivel, después logros y al final el cumple.
// (El festejo de la meta de pasos no es un Modal: es el anillo de fuego en
// Inicio, y espera a que no haya ningún aviso a la vista.)
const PRIORIDAD_AVISO = { gym: 0, nivel: 1, logro: 2, cumple: 3 };
// Espera antes de mostrar el próximo: deja terminar la animación del anterior
// y junta los avisos que llegan casi juntos para ordenarlos.
const ESPERA_ENTRE_AVISOS = 600;

const GymEventsCtx = createContext({
  isAtGym: false,
  gymDayIndex: 0,
  metaPorFestejar: false,
  festejoMetaHecho: () => {},
  metaYaFestejada: false,
  pruebaMetaActiva: false,
  probarMeta: () => {},
  showGymCelebration: () => {},
  showLogroModal: () => {},
  showCumple: () => {},
});

export function GymEventsProvider({ children }) {
  const { user } = useAuth();
  const { profile } = useUserProfile();
  const { steps, stepsDate, goal, available: hayPasos, loading: cargandoPasos } = useStepContext();

  const [isAtGym, setIsAtGym]           = useState(false);
  const [gymDayIndex, setGymDayIndex]   = useState(0);
  // Fila de festejos (ver arriba): `aviso` es el que se ve, `cola` los que esperan.
  const [aviso, setAviso]               = useState(null);
  const [cola, setCola]                 = useState([]);
  const avisoRef                        = useRef(null);
  avisoRef.current = aviso;

  // Suma un festejo a la fila. `clave` evita repetidos (el mismo logro dos
  // veces, o el cumple que se revisa cada vez que se vuelve a la app).
  const encolarAviso = useCallback((nuevo) => {
    setCola((c) => {
      if (nuevo.clave && (avisoRef.current?.clave === nuevo.clave || c.some((a) => a.clave === nuevo.clave))) return c;
      // Dos subidas de nivel seguidas se muestran como una sola (de 3 a 5).
      if (nuevo.tipo === 'nivel') {
        const i = c.findIndex((a) => a.tipo === 'nivel');
        if (i >= 0) {
          const unida = { ...c[i], from: Math.min(c[i].from, nuevo.from), to: Math.max(c[i].to, nuevo.to), clave: nuevo.clave };
          return c.map((a, j) => (j === i ? unida : a));
        }
      }
      return [...c, nuevo].sort((a, b) => PRIORIDAD_AVISO[a.tipo] - PRIORIDAD_AVISO[b.tipo]);
    });
  }, []);

  // Si no hay ninguno a la vista y hay en espera, muestra el primero. Mientras
  // está la pantalla de carga, esperan.
  const cargaVisible = usePantallaCargaVisible();
  useEffect(() => {
    if (aviso || cola.length === 0 || cargaVisible) return;
    // Los que pidió la persona tocando (p. ej. la barra "En el gym") salen al
    // toque: con la espera, sumada a armar el cartel y el sonido, tardaba
    // varios segundos en el celular.
    const t = setTimeout(() => {
      setAviso(cola[0]);
      setCola(cola.slice(1));
    }, cola[0].alToque ? 0 : ESPERA_ENTRE_AVISOS);
    return () => clearTimeout(t);
  }, [aviso, cola, cargaVisible]);

  // Cierra solo ese aviso: si un modal avisa dos veces que se cerró (por
  // ejemplo, dos toques seguidos), el segundo no se lleva puesto al siguiente.
  const cerrarAviso = useCallback((clave) => setAviso((a) => (a?.clave === clave ? null : a)), []);  const [routine, setRoutine]           = useState(null);

  const prevIsAtGymRef       = useRef(false);
  const prevLevelRef         = useRef(null);
  const pendingAdvanceRef    = useRef(false);
  const logrosInitRef        = useRef(false);
  const prevLogrosRef        = useRef({});
  const gymEntryTimeRef      = useRef(null);
  const latestGymCheckinMsRef = useRef(0);
  const isAtGymRef           = useRef(false);

  // Announcement → local notification (solo en builds, no en Expo Go SDK 53+)
  useEffect(() => {
    if (!Notifications) return;

    Notifications.requestPermissionsAsync().catch(() => {});
    if (Platform.OS === 'android') {
      Notifications.setNotificationChannelAsync('default', {
        name: 'The House of Fitness',
        importance: Notifications.AndroidImportance.MAX,
      }).catch(() => {});
    }

    let unsub;
    const state = { lastTime: 0 };

    AsyncStorage.getItem('lastAnnNotifAt').then(v => {
      state.lastTime = v ? parseInt(v) : Date.now();

      unsub = subscribeToAnnouncement(async (ann) => {
        if (!ann) return;
        const annTime = ann.createdAt?.toMillis?.() ?? 0;
        if (!annTime) return;

        if (annTime > state.lastTime) {
          state.lastTime = annTime;
          AsyncStorage.setItem('lastAnnNotifAt', String(annTime));
          try {
            await Notifications.scheduleNotificationAsync({
              content: {
                title: `📢 ${ann.title}`,
                body: ann.message,
                sound: 'default',
              },
              trigger: null,
            });
          } catch (e) {
            if (__DEV__) console.warn('[AnnNotif]', e.message);
          }
        }
      });
    });

    return () => { if (unsub) unsub(); };
  }, []);

  // Routine subscription (needed to advance day)
  useEffect(() => {
    if (!user?.uid) return;
    return subscribeToClientRoutine(user.uid, setRoutine);
  }, [user?.uid]);

  // ── Catch-up de presencia en el gym al abrir la app ───────────────────────────
  // El listener de subscribeToUserPresence de acá abajo solo detecta entrada/
  // salida mientras la app está montada. Si el usuario entró y salió del gym
  // con la app cerrada, la única vía era la tarea en background (WorkManager),
  // que en fabricantes agresivos con batería (MIUI) puede tardar horas en
  // correr o no correr nunca. Reutiliza exactamente la misma lógica (ver
  // backgroundGymSync.js) para no depender solo de esa tarea: la más probable
  // oportunidad real de detectarlo es que el usuario abra la app.
  const hasCheckedGymBgRef = useRef(false);
  useEffect(() => {
    if (!user?.uid || hasCheckedGymBgRef.current) return;
    hasCheckedGymBgRef.current = true;
    checkGymPresenceInBackground(user.uid).catch(() => {});
  }, [user?.uid]);

  // Initialize day index from stored profile
  useEffect(() => {
    if (profile?.gymRoutineDayIndex != null) {
      setGymDayIndex(profile.gymRoutineDayIndex);
    }
  }, [profile?.gymRoutineDayIndex]);

  // ── Backfill: recupera la última sesión de gym que ya vivía en el perfil
  // (gymTodayDate/gymTodayMinutes) antes de que existiera gymHistory, igual que
  // el backfill análogo de pasos en StepContext.js. Solo aplica si esa fecha
  // entra dentro de la ventana de 7 días que se puede navegar.
  useEffect(() => {
    if (!user?.uid || !profile?.gymTodayDate || !(profile?.gymTodayMinutes > 0)) return;
    const sevenDaysAgo = new Date();
    sevenDaysAgo.setDate(sevenDaysAgo.getDate() - 7);
    const y = sevenDaysAgo.getFullYear();
    const mo = String(sevenDaysAgo.getMonth() + 1).padStart(2, '0');
    const dy = String(sevenDaysAgo.getDate()).padStart(2, '0');
    const fromDate = `${y}-${mo}-${dy}`;
    if (profile.gymTodayDate < fromDate) return;
    setDoc(doc(db, 'users', user.uid, 'gymHistory', profile.gymTodayDate), {
      date:    profile.gymTodayDate,
      minutes: profile.gymTodayMinutes,
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, profile?.gymTodayDate]);

  // Mantener ref sincronizada para el AppState listener (evita stale closure)
  isAtGymRef.current = isAtGym;

  // Gym presence subscription
  useEffect(() => {
    const dni = profile?.gymDni;
    if (!dni) return;
    return subscribeToUserPresence(dni, (present, checkinMs) => {
      setIsAtGym(present);
      if (checkinMs) latestGymCheckinMsRef.current = checkinMs;
    });
  }, [profile?.gymDni]);

  // Cuando la app vuelve al frente, re-verificar si la sesión de gym ya expiró.
  // El setTimeout interno no dispara cuando la app está en background en Android.
  // Reutilizamos este mismo listener (no se agrega uno nuevo) para además
  // reintentar cualquier recompensa de gym que haya quedado pendiente por
  // falta de conexión — "volver al frente" es un buen proxy de "puede que ya
  // haya internet de nuevo" sin necesitar una librería de conectividad.
  useEffect(() => {
    const sub = AppState.addEventListener('change', state => {
      if (state !== 'active') return;
      if (user?.uid) flushPendingGymReward(user.uid);
      if (!isAtGymRef.current) return;
      const checkinMs = latestGymCheckinMsRef.current;
      if (checkinMs && Date.now() - checkinMs > ACTIVE_MS) {
        setIsAtGym(false);
      }
    });
    return () => sub.remove();
  }, [user?.uid]);

  // Reintento al abrir la app / iniciar sesión — cubre el caso de haber
  // quedado offline con una recompensa pendiente y cerrado la app del todo
  // (AsyncStorage persiste esa marca; acá se reintenta apenas hay uid).
  useEffect(() => {
    if (user?.uid) flushPendingGymReward(user.uid);
  }, [user?.uid]);

  // Sonido del gym listo de antemano, para que suene sin demora.
  useEffect(() => { if (isAtGym) precargarSonidoGym(); }, [isAtGym]);

  // Gym check-in / check-out
  useEffect(() => {
    const was = prevIsAtGymRef.current;
    prevIsAtGymRef.current = isAtGym;

    if (isAtGym && !was) {
      // ── ENTRADA ──
      // Si checkAndAwardGymReward no puede confirmarse contra Firestore (sin
      // conexión), se guarda localmente como pendiente para reintentar más
      // tarde (ver AppState/mount arriba) — nunca se "inventa" el XP acá.
      if (user?.uid) {
        checkAndAwardGymReward(user.uid)
          .then(() => clearGymRewardPending(user.uid))
          .catch(() => markGymRewardPending(user.uid));
      }
      encolarAviso({ tipo: 'gym', clave: `gym-${Date.now()}` });

      const count = routine?.dias?.length ?? 0;
      if (user?.uid && count > 0) {
        advanceRoutineDay(user.uid, count).then(idx => setGymDayIndex(idx));
      } else if (user?.uid) {
        pendingAdvanceRef.current = true;
      }

      // Registrar hora de entrada para calorías
      gymEntryTimeRef.current = Date.now();
      if (user?.uid) {
        const d = new Date();
        const today = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        updateDoc(doc(db, 'users', user.uid), { gymTodayDate: today }).catch(() => {});
      }

    } else if (!isAtGym && was) {
      // ── SALIDA: calcular minutos reales ──
      // No usar Date.now() directo como fin de sesión: si la app quedó en
      // segundo plano (bloqueada) mucho tiempo después de la última entrada
      // real, "ahora" puede ser horas después de que la persona ya se fue,
      // inflando los minutos (y por lo tanto las calorías) de forma irreal.
      // La presencia real nunca dura más que el último check-in + ACTIVE_MS
      // (ventana de 90 min que ya usa subscribeToUserPresence), así que el
      // fin de sesión se acota a eso como máximo.
      if (user?.uid && gymEntryTimeRef.current) {
        const presenceEnd = latestGymCheckinMsRef.current
          ? Math.min(Date.now(), latestGymCheckinMsRef.current + ACTIVE_MS)
          : Date.now();
        // La entrada es la hora REAL del ingreso (cuando pasó el DNI), no
        // cuándo la app se enteró: si la app se abría tarde, la sesión daba
        // 1 o 2 minutos aunque hubiera entrenado una hora.
        const entrada = latestGymCheckinMsRef.current
          ? Math.min(latestGymCheckinMsRef.current, gymEntryTimeRef.current)
          : gymEntryTimeRef.current;
        // Nunca más de 3 horas (ver TOPE_MINUTOS_GYM).
        const minutes = Math.max(1, Math.min(Math.round((presenceEnd - entrada) / 60000), TOPE_MINUTOS_GYM));
        updateDoc(doc(db, 'users', user.uid), { gymTodayMinutes: minutes }).catch(() => {});
        // Historial diario de gym (mismo patrón que stepsHistory): si el usuario
        // entra y sale varias veces el mismo día, esto refleja la última sesión,
        // igual que gymTodayMinutes — no se acumulan minutos entre sesiones.
        // El día es el de la entrada: si la app se entera de la salida recién
        // al día siguiente, los minutos no van a ese otro día.
        const d = new Date(entrada);
        const today = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
        setDoc(doc(db, 'users', user.uid, 'gymHistory', today), { date: today, minutes }).catch(() => {});
        gymEntryTimeRef.current = null;
      }
    }
  }, [isAtGym]);

  // Retry advance if routine loaded after check-in
  useEffect(() => {
    const count = routine?.dias?.length ?? 0;
    if (!pendingAdvanceRef.current || !user?.uid || count === 0) return;
    pendingAdvanceRef.current = false;
    advanceRoutineDay(user.uid, count).then(idx => setGymDayIndex(idx));
  }, [routine, user?.uid]);

  // Level-up detection
  useEffect(() => {
    const level = profile?.nivelJuego;
    if (level == null) return;
    if (prevLevelRef.current !== null && level > prevLevelRef.current) {
      encolarAviso({ tipo: 'nivel', from: prevLevelRef.current, to: level, clave: `nivel-${level}` });
    }
    prevLevelRef.current = level;
  }, [profile?.nivelJuego]);

  // ── Logros ──────────────────────────────────────────────────────────────────
  // Acá (y no en la pantalla de Retos) porque este contexto está siempre
  // montado: el logro se cobra apenas se cumple, en cualquier pantalla.
  // La primera vez migra el sistema viejo y repara lo que borraba (ver
  // logrosService).
  const migracionLogrosRef = useRef(false);
  useEffect(() => {
    if (!user?.uid || !profile || migracionLogrosRef.current) return;
    migracionLogrosRef.current = true;
    migrarYRepararLogros(user.uid).catch(() => { migracionLogrosRef.current = false; });
    // Cuentas de la versión anterior: los datos personales pasan al documento
    // privado (ver perfilPrivadoService).
    moverDatosPrivados(user.uid).catch(() => {});
  }, [user?.uid, profile]);

  useEffect(() => {
    if (!user?.uid || !profile?.logrosMigradoV2) return;
    revisarLogros(user.uid, profile);
  }, [user?.uid, profile]);

  // Aviso de cuota por vencer: escucha su cuota en vivo; si el entrenador
  // cambia la fecha, se reprograma y avisa en el momento si ya está cerca.
  const hayPerfil = !!profile;
  useEffect(() => {
    if (!user?.uid || !hayPerfil) return;
    return suscribirAvisosDeCuota(profile?.gymDni);
  }, [user?.uid, hayPerfil, profile?.gymDni]);

  // Cumpleaños: el saludo queda programado en el celular para todos los años
  // y, si es hoy, el festejo salta al abrir la app (una vez por año). También
  // al volver a la app, por si quedó abierta desde el día anterior.
  useEffect(() => {
    if (!user?.uid || !hayPerfil) return;
    programarSaludoDeCumple(profile?.fechaNacimiento, profile?.nombre).catch(() => {});
    const revisar = () => {
      tocaFestejo(user.uid, profile?.fechaNacimiento)
        .then((toca) => toca && encolarAviso({ tipo: 'cumple', clave: 'cumple' }))
        .catch(() => {});
    };
    // Un ratito después de abrir, para no taparse con la pantalla de carga.
    const t = setTimeout(revisar, 1500);
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') revisar(); });
    return () => { clearTimeout(t); sub.remove(); };
  }, [user?.uid, hayPerfil, profile?.fechaNacimiento, profile?.nombre]);

  // Meta diaria de pasos: el anillo de fuego de Inicio (ver HomeScreen) sale
  // una vez por día, apenas los pasos de hoy llegan a la meta. Con la app
  // abierta, al llegar; si llegó con la app cerrada, al abrirla, cuando
  // terminan de cargar los pasos. Espera a que no haya avisos a la vista.
  const hoyPasos = stepsDate === todayDateString() ? stepsDate : null;
  const metaHoyCumplida = !!user?.uid && hayPasos && !cargandoPasos && !!hoyPasos && steps >= goal;
  const [metaFestejadaHoy, setMetaFestejadaHoy] = useState(null); // null = todavía no se sabe
  useEffect(() => {
    if (!user?.uid || !hoyPasos) return;
    let vigente = true;
    setMetaFestejadaHoy(null);
    metaYaFestejada(user.uid, hoyPasos).then((ya) => { if (vigente) setMetaFestejadaHoy(ya); });
    return () => { vigente = false; };
  }, [user?.uid, hoyPasos]);
  // Botón de tester (Perfil): el festejo de la meta sin tener que cumplirla.
  // El anillo se muestra lleno, festeja, queda dorado 30 s y vuelve a la
  // normalidad. No marca nada: el festejo real del día sigue igual.
  // null | 'pendiente' (espera a que no haya avisos) | 'hecha' (dorado 30 s)
  const [pruebaMeta, setPruebaMeta] = useState(null);
  const pruebaMetaRef = useRef(null);
  pruebaMetaRef.current = pruebaMeta;
  const tPruebaMetaRef = useRef(null);
  useEffect(() => () => clearTimeout(tPruebaMetaRef.current), []);
  const probarMeta = useCallback(() => {
    clearTimeout(tPruebaMetaRef.current);
    setPruebaMeta('pendiente');
  }, []);

  const metaPorFestejar = ((metaHoyCumplida && metaFestejadaHoy === false) || pruebaMeta === 'pendiente')
    && !aviso && cola.length === 0 && !cargaVisible;
  const festejoMetaHecho = useCallback(() => {
    if (pruebaMetaRef.current === 'pendiente') {
      setPruebaMeta('hecha');
      clearTimeout(tPruebaMetaRef.current);
      tPruebaMetaRef.current = setTimeout(() => setPruebaMeta(null), 32000); // ~2 s de festejo + 30 s dorado
      return;
    }
    setMetaFestejadaHoy(true);
    if (user?.uid && hoyPasos) marcarMetaFestejada(user.uid, hoyPasos);
  }, [user?.uid, hoyPasos]);

  // Actividad en la app (pantalla Actividad de los testers): en vivo y aperturas.
  useActividad(user?.uid, profile?.nombre, profile?.apellido);

  // Avisos de torneos: "te sumaron a un torneo" y "terminó el torneo".
  useEffect(() => {
    if (!user?.uid) return;
    return suscribirAvisosDeTorneos(user.uid);
  }, [user?.uid]);

  // Foto de los puntos en los torneos en curso, para que la tabla quede
  // congelada al terminar (ver torneoService). Con la app abierta, cuando
  // cambian los puntos o las visitas; como mucho una vez por minuto (el
  // último cambio se manda igual al cumplirse el minuto).
  const ultimaFotoRef = useRef(0);
  useEffect(() => {
    if (!user?.uid || profile?.xpTotal == null) return;
    const espera = Math.max(0, 60 * 1000 - (Date.now() - ultimaFotoRef.current));
    const t = setTimeout(() => {
      ultimaFotoRef.current = Date.now();
      actualizarMisTorneos(user.uid).catch(() => {});
    }, espera);
    return () => clearTimeout(t);
  }, [user?.uid, profile?.xpTotal, profile?.xpExtra, profile?.gymVisitCount]);

  // Modal de logro completado, en todos los celulares del usuario: salta
  // cuando aparece un completadoEn nuevo en el perfil. El primer perfil que
  // llega se toma como punto de partida, para no mostrar logros viejos al abrir.
  useEffect(() => {
    if (!profile) return;
    const actuales = {};
    LOGROS_DEF.forEach((d) => { actuales[d.id] = profile.logros?.[d.id]?.completadoEn ?? null; });
    if (!logrosInitRef.current) {
      logrosInitRef.current = true;
      prevLogrosRef.current = actuales;
      return;
    }
    const prev = prevLogrosRef.current;
    prevLogrosRef.current = actuales;
    LOGROS_DEF.forEach((def) => {
      const t = actuales[def.id];
      if (t && t !== prev[def.id]) {
        encolarAviso({
          tipo: 'logro',
          clave: `logro-${def.id}-${t?.toMillis?.() ?? t}`,
          logro: { title: def.title, description: def.description, icon: def.icon, xp: def.xp },
        });
      }
    });
  }, [profile]);

  return (
    <GymEventsCtx.Provider value={{
      isAtGym,
      gymDayIndex,
      // Anillo de fuego de Inicio: si toca festejar la meta ahora, y cómo avisar
      // que ya se festejó (una vez por día).
      metaPorFestejar,
      festejoMetaHecho,
      // Durante la prueba manda la prueba (aunque la meta real ya se haya festejado hoy).
      metaYaFestejada: pruebaMeta != null ? pruebaMeta === 'hecha' : metaFestejadaHoy === true,
      pruebaMetaActiva: pruebaMeta != null,
      probarMeta,
      showGymCelebration: () => encolarAviso({ tipo: 'gym', clave: `gym-${Date.now()}`, alToque: true }),
      showLogroModal: (logro) => encolarAviso({ tipo: 'logro', clave: `logro-prueba-${Date.now()}`, logro }),
      // Botón de tester del Perfil: el festejo de cumpleaños sin esperar al día.
      showCumple: () => encolarAviso({ tipo: 'cumple', clave: 'cumple' }),
    }}>
      {children}
      {/* De a uno por vez (ver "Fila de festejos"). La key hace que cada aviso
          arranque de cero aunque sean dos del mismo tipo seguidos. */}
      {aviso?.tipo === 'gym' && (
        <GymCelebrationModal key={aviso.clave} xp={XP_GYM_VISIT} onClose={() => cerrarAviso(aviso.clave)} />
      )}
      {aviso?.tipo === 'nivel' && (
        <LevelUpModal key={aviso.clave} fromLevel={aviso.from} toLevel={aviso.to} onClose={() => cerrarAviso(aviso.clave)} />
      )}
      {aviso?.tipo === 'logro' && (
        <LogroCompletadoModal key={aviso.clave} logro={aviso.logro} onClose={() => cerrarAviso(aviso.clave)} />
      )}
      {aviso?.tipo === 'cumple' && (
        <CumpleModal
          key={aviso.clave}
          nombre={profile?.nombre}
          onClose={() => { cerrarAviso(aviso.clave); marcarFestejoVisto(user?.uid); }}
        />
      )}
    </GymEventsCtx.Provider>
  );
}

export function useGymEvents() { return useContext(GymEventsCtx); }
