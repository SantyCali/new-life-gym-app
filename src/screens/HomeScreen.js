import { useCallback, useState, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ImageBackground,
  Image,
} from 'react-native';
import { useEspacioBarra } from '../navigation/PremiumTabBar';
import Animated, {
  useSharedValue, useAnimatedStyle, withTiming, withSpring, withSequence, withDelay, Easing,
  interpolate, runOnJS, Extrapolation,
} from 'react-native-reanimated';
import useEntradaPantalla from '../hooks/useEntradaPantalla';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import PantallaSegura from '../components/ui/PantallaSegura';
import { useFocusEffect, useIsFocused, useScrollToTop } from '@react-navigation/native';
import * as Haptics from 'expo-haptics';
import BrilloMeta, { OroVivo, ORO, DEGRADE_ORO, VUELTA } from '../components/ui/BrilloMeta';
import { playMetaSound } from '../utils/playSound';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import Svg, { Defs, RadialGradient, Stop, Ellipse, Path, Circle } from 'react-native-svg';
import { typography, spacing, radius } from '../theme';
import { useTheme } from '../context/ThemeContext';
import ProgressRing from '../components/ui/ProgressRing';
import { todayWorkout } from '../constants/mockData';
import useAuth from '../hooks/useAuth';
import useUserProfile from '../hooks/useUserProfile';
import GoalModal from '../components/ui/GoalModal';
import AnnouncementCard from '../components/ui/AnnouncementCard';
import AnnouncementEditSheet from '../components/ui/AnnouncementEditSheet';
import { subscribeToClientRoutine } from '../services/routineService';
import { subscribeToAnnouncement } from '../services/announcementService';
import { MUSCLE_GROUPS } from '../constants/exercises';
import { useStepContext } from '../context/StepContext';
import { calcCalories, calcGymCalories, computeAge, localDateString } from '../services/stepService';
import { fetchWeeklyStepDays } from '../services/userService';
import useGymCheckins from '../hooks/useGymCheckins';
import useAccesoGym, { esSoloPodometro } from '../hooks/useAccesoGym';
import { XP_GYM_VISIT } from '../services/gamificationService';
import { rachaVisible } from '../utils/rachaVisible';
import EnSalaCard from '../components/ui/EnSalaCard';
import Zapatilla from '../components/ui/Zapatilla';
import AvisoPermisoPasos from '../components/ui/AvisoPermisoPasos';
import AvisoBateria from '../components/ui/AvisoBateria';
import PuntoReloj from '../components/ui/PuntoReloj';
import useRelojConectado from '../hooks/useRelojConectado';
import { useGymEvents } from '../context/GymEventsContext';

const DAY_ABBR = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];

const RING_RADIUS = 108;
const RING_STROKE = 16;
const LLENADO_ANILLO = 1500; // lo que tarda ProgressRing en llenarse

export default function HomeScreen({ navigation }) {
  // Espacio al final para que la barra flotante no tape lo último.
  const espacioBarra = useEspacioBarra();
  const { theme: { colors, isDark } } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const { user, isTrainer } = useAuth();
  // (Antes "Mis clientes" se precargaba acá, en cada apertura de la app de un
  // entrenador: ~130 lecturas cada vez, aunque no entrara. Ahora se lee al
  // entrar a Mis clientes, mostrando mientras tanto lo guardado.)
  const { profile } = useUserProfile();
  const { steps: realSteps, totalCalories: realCalories, hcStatus, installHealthConnect, connectHealthConnect, loading: stepsLoading, goal, setGoal: guardarMeta } = useStepContext();
  const { activeCount: gymCount, ingresosHoy: gymIngresosHoy } = useGymCheckins();
  const acceso = useAccesoGym();
  const soloPodometro = esSoloPodometro(acceso.estado);

  const weightKgHome = profile?.peso   ? Number(profile.peso)   : 70;
  const heightCmHome  = profile?.altura ? Number(profile.altura) : 170;
  const ageYearsHome  = computeAge(profile?.fechaNacimiento);

  // ── Animación del contador de pasos ──────────────────────────────────────────
  const [animSteps, setAnimSteps]   = useState(0);
  const animRef                     = useRef({ value: 0, target: -1 });
  const animTimerRef                = useRef(null);
  const stepsLoadedRef              = useRef(false);

  useEffect(() => {
    if (dayOffset !== 0) {
      clearTimeout(animTimerRef.current);
      return; // modo historia: animSteps no se usa
    }
    if (stepsLoading || !stepsLoadedRef.current) {
      if (!stepsLoading) stepsLoadedRef.current = true;
      clearTimeout(animTimerRef.current);
      setAnimSteps(realSteps);
      animRef.current.value  = realSteps;
      animRef.current.target = realSteps;
      return;
    }
    if (realSteps === animRef.current.target) return;
    const from = animRef.current.value;
    const to   = realSteps;
    clearTimeout(animTimerRef.current);
    animRef.current.target = to;
    if (to <= from) {
      animRef.current.value = to;
      setAnimSteps(to);
      return;
    }
    const diff = to - from;
    // Pasos normales (caminando): duración igual al intervalo de polling → movimiento
    // continuo y sin "saltos". Para carga inicial de muchos pasos: más rápido.
    const duration = diff <= 8
      ? 950   // justo debajo del intervalo de 1s → se siente como tiempo real
      : Math.min(1400, Math.max(500, diff * 6));
    // Easing: lineal para incrementos pequeños (fluido continuo),
    // ease-out cuadrática para saltos grandes (se frena al final).
    const useLinear = diff <= 8;
    const startTime = Date.now();
    const tick = () => {
      const elapsed  = Date.now() - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased    = useLinear ? progress : 1 - (1 - progress) ** 2;
      const val      = Math.round(from + diff * eased);
      animRef.current.value = val;
      setAnimSteps(val);
      if (progress < 1) animTimerRef.current = setTimeout(tick, 16);
    };
    tick();
    return () => clearTimeout(animTimerRef.current);
  }, [realSteps, dayOffset, stepsLoading]);

  // La meta es la del perfil (StepContext): es la misma que usan la racha y
  // los puntos. Antes esta pantalla la guardaba solo en el celular.
  const [goalInput, setGoalInput]           = useState('');
  const [goalModalVisible, setGoalModal]    = useState(false);

  const saveGoal = useCallback((n) => {
    guardarMeta(n);
    setGoalModal(false);
  }, [guardarMeta]);

  const firstName    = profile?.nombre    ?? 'Atleta';
  // Con el día de hoy contado apenas se llega a la meta (ver rachaVisible).
  const { racha: streakDays, mejor: mejorRacha } = rachaVisible(profile, !stepsLoading && realSteps >= goal);
  const nivelJuego   = profile?.nivelJuego ?? 1;
  const nextMilestone = streakDays < 7 ? 7 : streakDays < 14 ? 14 : 30;
  const streakBadge   =
    mejorRacha >= 30 ? 'Leyenda' :
    mejorRacha >= 14 ? 'Campeón' :
    mejorRacha >= 7  ? 'Guerrero' : null;
  const photoUrl    = profile?.photoBase64
    ? `data:image/jpeg;base64,${profile.photoBase64}`
    : (user?.photoURL ?? null);

  // ── Day navigation ───────────────────────────────────────────────────────
  const [dayOffset, setDayOffset]   = useState(0); // 0=hoy, -1=ayer, …, -6
  const [historyMap, setHistoryMap] = useState({});
  const [metasMap, setMetasMap]     = useState({}); // días anteriores con la meta cumplida

  useFocusEffect(useCallback(() => {
    if (!user?.uid) return;
    fetchWeeklyStepDays(user.uid)
      .then(({ pasos, metas }) => { setHistoryMap(pasos); setMetasMap(metas); })
      .catch(() => {});
  }, [user?.uid]));

  const getOffsetDate = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d;
  };

  const displaySteps = dayOffset === 0
    ? animSteps
    : (historyMap[localDateString(getOffsetDate(dayOffset))] ?? 0);

  const displayPercent = Math.min(100, Math.round((displaySteps / goal) * 100));

  const dayLabel = dayOffset === 0 ? 'PASOS HOY'
    : dayOffset === -1 ? 'AYER'
    : DAY_ABBR[getOffsetDate(dayOffset).getDay()];

  const dateLabel = dayOffset < 0
    ? getOffsetDate(dayOffset).toLocaleDateString('es-AR', { day: 'numeric', month: 'short' })
    : null;

  const isHistoryMode = dayOffset < 0;

  const safeSteps      = Number.isFinite(displaySteps) ? displaySteps : 0;
  const displayWalkMin = Math.round(safeSteps / 100);
  const displayWalkH   = Math.floor(displayWalkMin / 60);
  const displayWalkM   = displayWalkMin % 60;
  const walkLabel      = displayWalkH > 0 ? `${displayWalkH}h ${displayWalkM}m` : `${displayWalkM}m`;
  const baseCalories = isHistoryMode
    ? calcCalories(safeSteps, weightKgHome, heightCmHome, ageYearsHome, profile?.sexo).total
    : (Number.isFinite(realCalories) ? realCalories : 0);

  // Botón de tester "Meta" (Perfil): el anillo se muestra lleno durante la prueba.
  const { pruebaMetaActiva } = useGymEvents();
  const stepPercent = pruebaMetaActiva && dayOffset === 0 ? 100 : displayPercent;
  const [replayKey, setReplayKey] = useState(0);

  // ── Swipe animation (RNGH — runs on UI thread, no ScrollView conflict) ──
  const translateX      = useSharedValue(0);
  const dayOffsetShared = useSharedValue(0);

  // Cambio de día con las flechas (o deslizando): el anillo sale para un lado
  // y entra por el otro con el día nuevo.
  //  - Antes el día nuevo llegaba recién después de que el anillo empezaba a
  //    entrar: entraba mostrando el día de antes y ahí cambiaba (parecía que
  //    pasaba un día más). Ahora espera del otro lado, invisible, hasta que el
  //    día nuevo está en pantalla (efecto de abajo) y recién ahí entra.
  //  - Dos toques rápidos: el segundo todavía veía el día de antes y arrancaba
  //    otra salida encima de la primera. Ahora el destino se anota al toque y,
  //    mientras el anillo está saliendo, los toques solo corren el destino.
  const saliendo = useSharedValue(false);
  const dayOffsetRef = useRef(0);
  useEffect(() => {
    dayOffsetRef.current = dayOffset;
    if (!saliendo.value) { dayOffsetShared.value = dayOffset; return; }
    // Si mientras esperaba tocó otra vez, primero va a ese día.
    if (dayOffsetShared.value !== dayOffset) { setDayOffset(dayOffsetShared.value); return; }
    translateX.value = withSpring(0, { damping: 35, stiffness: 400 });
    saliendo.value = false;
  }, [dayOffset]);

  const terminarSalida = useCallback((destino) => {
    if (destino === dayOffsetRef.current) {
      // Volvió al mismo día (ida y vuelta rápida): entra sin esperar nada.
      dayOffsetShared.value = destino;
      translateX.value = withSpring(0, { damping: 35, stiffness: 400 });
      saliendo.value = false;
      return;
    }
    setDayOffset(destino);
    setReplayKey(k => k + 1);
  }, [translateX, dayOffsetShared, saliendo]);

  const doNavigate = useCallback((dir) => {
    const cur  = dayOffsetShared.value;
    const next = Math.max(-6, Math.min(0, cur + dir));
    if (next === cur) {
      if (!saliendo.value) translateX.value = withSpring(0, { damping: 35, stiffness: 400 });
      return;
    }
    dayOffsetShared.value = next;
    if (saliendo.value) return;
    saliendo.value = true;
    const exitSide = dir < 0 ? 150 : -150;
    translateX.value = withTiming(exitSide, { duration: 150 }, (terminada) => {
      'worklet';
      if (!terminada) return;
      translateX.value = -exitSide; // del otro lado, invisible
      runOnJS(terminarSalida)(dayOffsetShared.value);
    });
  }, [translateX, dayOffsetShared, saliendo, terminarSalida]);

  const ringContentStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
    // Del todo invisible al llegar al costado (150): ahí espera el día nuevo.
    opacity: interpolate(Math.abs(translateX.value), [0, 100, 145], [1, 0.25, 0], Extrapolation.CLAMP),
  }));

  const panGesture = useMemo(() => Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-20, 20])
    .onUpdate((e) => {
      'worklet';
      let dx = e.translationX;
      if (dx > 0 && dayOffsetShared.value <= -6) dx *= 0.1;
      if (dx < 0 && dayOffsetShared.value >= 0)  dx *= 0.1;
      translateX.value = dx * 0.7;
    })
    .onEnd((e) => {
      'worklet';
      const cur = dayOffsetShared.value;
      if      (e.translationX >  40 && cur > -6) runOnJS(doNavigate)(-1);
      else if (e.translationX < -40 && cur <  0) runOnJS(doNavigate)(1);
      else translateX.value = withSpring(0, { damping: 35, stiffness: 400 });
    }),
  [doNavigate, dayOffsetShared, translateX]);

  const navigateDay = doNavigate;

  const { isAtGym, showGymCelebration, metaPorFestejar, festejoMetaHecho, metaYaFestejada } = useGymEvents();
  const reloj = useRelojConectado();

  // ── Meta diaria cumplida: anillo dorado ──────────────────────────────────────
  // El festejo sale una vez por día, cuando Inicio está a la vista y ya pasaron
  // todos los avisos ("estás en el gym", nivel, logros; ver GymEventsContext).
  // Hasta entonces el anillo queda violeta y lleno. Cuando toca, no se recarga
  // ni vuelve a contar: la luz da UNA vuelta (BrilloMeta) y a su paso el anillo
  // se va pintando de dorado encima del violeta (barrido). Al cerrar la vuelta
  // queda todo dorado y salen los destellos. Después queda dorado y vivo
  // (OroVivo). Si Inicio se acaba de abrir y el anillo se está llenando, espera
  // a que termine de llenarse.
  const enfocada = useIsFocused();
  const metaCumplidaHoy = dayOffset === 0 && ((!stepsLoading && realSteps >= goal) || pruebaMetaActiva);
  const [disparoMeta, setDisparoMeta] = useState(0);
  // Mientras la luz da la vuelta: el anillo de abajo sigue violeta y encima va
  // el barrido dorado.
  const [barriendoOro, setBarriendoOro] = useState(false);
  const [barrido, setBarrido] = useState(0); // >0 mientras el dorado sigue a la luz
  // Mientras la luz del festejo da la vuelta, el oro vivo espera: arranca al cerrarla.
  const [oroEnEspera, setOroEnEspera] = useState(false);
  // Días anteriores: dorado si ese día se cumplió la meta (la marca de la racha,
  // o si los pasos llegan a la meta de ahora). Sin festejo: ya quedó dorado.
  const metaCumplidaEseDia = dayOffset < 0 && (
    metasMap[localDateString(getOffsetDate(dayOffset))] === true || displaySteps >= goal
  );
  const oroVisible = (metaCumplidaHoy && metaYaFestejada && !barriendoOro) || metaCumplidaEseDia;
  const saltoNumero = useSharedValue(1);

  const ultimoLlenadoRef = useRef(0);
  // ProgressRing se vuelve a llenar al entrar a Inicio y cada vez que cambia el
  // porcentaje (por ejemplo, al llegar a la meta caminando): el barrido espera.
  useEffect(() => { ultimoLlenadoRef.current = Date.now(); }, [replayKey, stepPercent]);

  // Los pasos del festejo van en una lista aparte: festejoMetaHecho() apaga
  // metaPorFestejar y eso reinicia el efecto de abajo; si estos temporizadores
  // estuvieran ahí adentro, se cancelaban a mitad del festejo.
  const timersMetaRef = useRef([]);
  useEffect(() => () => timersMetaRef.current.forEach(clearTimeout), []);
  useEffect(() => {
    if (!metaPorFestejar || !enfocada || dayOffset !== 0) return;
    const despues = (ms, fn) => timersMetaRef.current.push(setTimeout(fn, ms));
    // Un respiro después del último aviso (o de abrir Inicio).
    const t = setTimeout(() => {
      timersMetaRef.current.forEach(clearTimeout);
      timersMetaRef.current = [];
      festejoMetaHecho();
      setBarriendoOro(true); // sigue violeta hasta que pase la luz
      // Si el anillo todavía se está llenando (recién abierto), espera a que termine.
      const falta = Math.max(0, LLENADO_ANILLO - (Date.now() - ultimoLlenadoRef.current));
      despues(falta, () => {
        setOroEnEspera(true);
        setDisparoMeta((d) => d + 1);   // la luz da la vuelta...
        setBarrido((b) => b + 1);       // ...y el dorado la sigue
        // Cuando la luz cierra la vuelta: pop del número, vibración y sonido.
        saltoNumero.value = withDelay(VUELTA - 60, withSequence(
          withTiming(1.1, { duration: 160, easing: Easing.out(Easing.quad) }),
          withSpring(1, { damping: 12, stiffness: 200 }),
        ));
        despues(VUELTA - 60, () => {
          setBarriendoOro(false);       // ya todo dorado
          setBarrido(0);
          setOroEnEspera(false);
          Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
          playMetaSound();
        });
      });
    }, 450);
    return () => clearTimeout(t);
  }, [metaPorFestejar, enfocada, dayOffset, festejoMetaHecho, saltoNumero]);
  const estiloSalto = useAnimatedStyle(() => ({ transform: [{ scale: saltoNumero.value }] }));

  // Calorías totales: caminata + gym (solo si ya salió del gym hoy)
  const gymMinHoy = useMemo(() => {
    if (isHistoryMode || isAtGym) return 0;
    const d = new Date();
    const hoy = `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    return profile?.gymTodayDate === hoy && (profile?.gymTodayMinutes ?? 0) > 0
      ? profile.gymTodayMinutes
      : 0;
  }, [isHistoryMode, isAtGym, profile?.gymTodayDate, profile?.gymTodayMinutes]);

  const displayCalories = baseCalories + calcGymCalories(weightKgHome, gymMinHoy, ageYearsHome);

  const [routine, setRoutine] = useState(undefined); // undefined = cargando, null = sin rutina
  useEffect(() => {
    if (!user?.uid) return;
    return subscribeToClientRoutine(user.uid, setRoutine);
  }, [user?.uid]);

  const todayDay = routine?.dias?.[profile?.gymRoutineDayIndex ?? 0];
  const cargandoRutina = routine === undefined;
  const todayMuscleGroups = useMemo(() => {
    const exs = todayDay?.ejercicios ?? [];
    return [...new Set(exs.map(e => {
      const g = MUSCLE_GROUPS.find(m => m.id === e.grupoMuscular);
      return g?.label ?? e.grupoMuscular;
    }))];
  }, [todayDay]);
  const todayDayTitle = todayDay?.nombre?.trim()
    ? todayDay.nombre
    : todayMuscleGroups.slice(0, 2).join(' + ');

  const [announcement, setAnnouncement]   = useState(null);
  const [annEditOpen,  setAnnEditOpen]    = useState(false);
  useEffect(() => subscribeToAnnouncement(setAnnouncement), []);

  useFocusEffect(
    useCallback(() => {
      setReplayKey(k => k + 1);
    }, [])
  );

  // Entrada al cambiar de pestaña (arranca visible: ver useEntradaPantalla).
  // Los 120 Hz ya los da CADisableMinimumFrameDurationOnPhone (app.json).
  const screenStyle = useEntradaPantalla();
  // Tocar la pestaña estando ya en ella sube arriba de todo.
  const scrollArribaRef = useRef(null);
  useScrollToTop(scrollArribaRef);

  return (
    <Animated.View style={screenStyle}>
    <PantallaSegura style={styles.container}>
      <ScrollView
        ref={scrollArribaRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scroll, { paddingBottom: espacioBarra }]}
      >
        {/* Fondo: ondas rosadas suaves arriba a la derecha (se van con el scroll) */}
        <FondoOndas color={colors.primary} isDark={isDark} />

        {/* ── Header ── */}
        <View style={styles.header}>
          <View style={styles.headerLeft}>
            <TouchableOpacity
              onPress={() => navigation.navigate('Perfil')}
              activeOpacity={0.8}
              style={styles.avatarAro}
            >
              {photoUrl ? (
                <Image source={{ uri: photoUrl }} style={styles.avatar} />
              ) : (
                <View style={styles.avatarFallback}>
                  <Text style={styles.avatarInitial}>
                    {firstName[0]?.toUpperCase() ?? 'A'}
                  </Text>
                </View>
              )}
            </TouchableOpacity>
            <View style={styles.logoBlock}>
              {/* El nombre en dos líneas: completo no entra al lado de la foto y la racha */}
              <View>
                <Text style={styles.logoArriba}>THE HOUSE OF</Text>
                <Text style={styles.logo}>FITNESS</Text>
              </View>
              {isTrainer && (
                <View style={styles.trainerBadge}>
                  <Text style={styles.trainerBadgeText}>✦ ENTRENADOR</Text>
                </View>
              )}
            </View>
          </View>
          <TouchableOpacity
            style={styles.streakPill}
            onPress={() => navigation.navigate('Racha')}
            activeOpacity={0.75}
          >
            <Text style={styles.streakFire}>🔥</Text>
            <Text style={styles.streakPillText}>
              {streakDays} {streakDays === 1 ? 'Día' : 'Días'} en racha
            </Text>
          </TouchableOpacity>
        </View>

        {/* ── Barra "En el gym" ── */}
        {isAtGym && (
          <TouchableOpacity
            style={styles.gymBar}
            onPress={showGymCelebration}
            activeOpacity={0.85}
          >
            <View style={styles.gymDot} />
            <Text style={styles.gymBarText}>En el gym</Text>
            <Text style={styles.gymBarXP}>+{XP_GYM_VISIT} XP</Text>
          </TouchableOpacity>
        )}

        {/* ── Saludo ── */}
        <View style={styles.greeting}>
          <Text style={styles.greetingTitle}>¡Hola, {firstName}! 👋</Text>
          <Text style={styles.greetingSubtitle}>
            Estás en racha. Sigue así para subir al Nivel {nivelJuego + 1}.
          </Text>
        </View>

        {/* ── Announcement ── */}
        {announcement && (
          <AnnouncementCard
            announcement={announcement}
            colors={colors}
            onPress={isTrainer ? () => setAnnEditOpen(true) : undefined}
          />
        )}

        {/* ── Trainer panel (solo visible para entrenadores) ── */}
        {isTrainer && (
          <TouchableOpacity
            style={styles.trainerCard}
            activeOpacity={0.85}
            onPress={() => navigation.navigate('MisClientes')}
          >
            <View style={styles.trainerCardLeft}>
              <View style={styles.trainerCardIcon}>
                <Ionicons name="people" size={26} color={colors.primary} />
              </View>
              <View>
                <Text style={styles.trainerCardTitle}>Mis Clientes</Text>
                <Text style={styles.trainerCardSub}>Buscá, editá y asigná rutinas</Text>
              </View>
            </View>
            <Ionicons name="chevron-forward" size={22} color={colors.primary} />
          </TouchableOpacity>
        )}

        {/* Aviso si en Android falta el permiso de actividad física */}
        <AvisoPermisoPasos />
        {/* Aviso si la batería tiene restricciones (el contador se puede parar) */}
        <AvisoBateria />

        {/* ── Anillo de pasos ── */}
        <View style={styles.ringSection}>
          <View style={styles.ringRow}>
            {/* Flecha atrás: botón cuadrado redondeado */}
            <TouchableOpacity
              hitSlop={8}
              disabled={dayOffset <= -6}
              onPress={() => navigateDay(-1)}
              style={[styles.navArrow, dayOffset <= -6 && styles.navArrowApagada]}
              activeOpacity={0.7}
            >
              <Ionicons name="chevron-back" size={20} color={colors.textSecondary} />
            </TouchableOpacity>

            <GestureDetector gesture={panGesture}>
              <Animated.View style={[styles.ringCaja, ringContentStyle]}>
                <ProgressRing
                  progress={stepPercent}
                  replayKey={replayKey}
                  radius={RING_RADIUS}
                  strokeWidth={RING_STROKE}
                  color={oroVisible ? ORO.medio : isHistoryMode ? colors.primary + 'AA' : colors.primary}
                  gradiente={oroVisible ? DEGRADE_ORO : undefined}
                  trackColor={isDark ? colors.surfaceContainerLow : colors.primary + '1F'}
                >
                  {/* Disco del medio, claro y con sombra suave (tapa el halo rosado de
                      adentro). El contenido va ADENTRO del disco: en Android la sombra
                      (elevation) lo pondría encima del número si fuera un hermano. */}
                  <View style={styles.ringDisco}>
                  <Animated.View style={[styles.ringInner, estiloSalto]}>
                    {/* Zapatilla arriba del número (hoy y en los días anteriores) */}
                    <Zapatilla size={oroVisible ? 34 : 40} color={colors.primary} style={styles.ringZapatilla} />
                    <Text style={styles.stepCount}>
                      {displaySteps.toLocaleString('es-AR')}
                    </Text>
                    <Text style={styles.stepLabel}>{dayLabel}</Text>
                    {oroVisible && (
                      <View style={styles.metaCumplida}>
                        <Ionicons name="checkmark-circle" size={13} color={isDark ? ORO.medio : ORO.fuerte} />
                        <Text style={styles.metaCumplidaTexto}>META CUMPLIDA</Text>
                      </View>
                    )}
                    {/* Reloj o pulsera pasando pasos: puntito naranja en vivo. */}
                    {dayOffset === 0 && reloj && (
                      <View style={styles.relojPunto}>
                        <PuntoReloj apps={reloj.apps} onAbrir={() => navigation.navigate('Reloj')} />
                      </View>
                    )}
                    {dateLabel && (
                      <Text style={[styles.stepDateLabel, { color: colors.primary }]}>
                        {dateLabel}
                      </Text>
                    )}
                  </Animated.View>
                  </View>
                </ProgressRing>
                {/* Barrido dorado: una vuelta encima del anillo violeta, pegado a la luz. */}
                {barrido > 0 && (
                  <View pointerEvents="none" style={styles.barridoOro}>
                    <ProgressRing
                      key={barrido}
                      progress={100}
                      radius={RING_RADIUS}
                      strokeWidth={RING_STROKE}
                      color={ORO.medio}
                      gradiente={DEGRADE_ORO}
                      trackColor="transparent"
                      duration={VUELTA}
                      curva="inOut"
                    />
                  </View>
                )}
                {/* Meta cumplida: el dorado queda vivo (reflejo que recorre el anillo y
                    resplandor que respira). Adelante del anillo: en Android lo de atrás queda tapado. */}
                <OroVivo
                  activa={oroVisible && enfocada && !oroEnEspera}
                  tam={(RING_RADIUS + RING_STROKE + 28) * 2}
                  radio={RING_RADIUS}
                  grosor={RING_STROKE}
                />
                <BrilloMeta
                  disparo={disparoMeta}
                  tam={(RING_RADIUS + RING_STROKE + 28) * 2}
                  radio={RING_RADIUS}
                />
              </Animated.View>
            </GestureDetector>

            {/* Flecha adelante: en hoy queda apagada (no hay días por delante) */}
            <TouchableOpacity
              hitSlop={8}
              disabled={!isHistoryMode}
              onPress={() => navigateDay(1)}
              style={[styles.navArrow, !isHistoryMode && styles.navArrowApagada]}
              activeOpacity={0.7}
            >
              <Ionicons name="chevron-forward" size={20} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {/* Meta diaria (se toca para cambiarla) y progreso */}
          <View style={styles.stepMeta}>
            <TouchableOpacity
              style={[styles.metaCard, styles.metaCardMeta]}
              onPress={() => { setGoalInput(String(goal)); setGoalModal(true); }}
              activeOpacity={0.72}
            >
              <Ionicons name="flag-outline" size={26} color={colors.primary} />
              <View style={styles.metaCardTextos}>
                <Text style={styles.metaCardLabel}>Meta diaria</Text>
                <Text style={styles.metaCardValor} numberOfLines={1} adjustsFontSizeToFit>
                  {goal.toLocaleString('es-AR')} pasos
                </Text>
              </View>
              <Ionicons name="pencil-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
            <View style={[styles.metaCard, styles.metaCardProgreso]}>
              <Ionicons name="stats-chart" size={24} color={colors.primary} />
              <View style={styles.metaCardTextos}>
                <Text style={styles.metaCardLabel}>Progreso</Text>
                <Text style={styles.metaCardValor}>{displayPercent}%</Text>
              </View>
            </View>
          </View>
        </View>


        {/* ── Racha ── */}
        <TouchableOpacity
          style={styles.rachaCard}
          onPress={() => navigation.navigate('Racha')}
          activeOpacity={0.82}
        >
          <View style={styles.rachaIzquierda}>
            <Text style={styles.rachaTitle}>
              Racha de {streakDays} {streakDays === 1 ? 'día' : 'días'} 🔥
            </Text>
            <Text style={styles.rachaSubtitle}>
              {mejorRacha > 0
                ? `Mejor racha: ${mejorRacha} ${mejorRacha === 1 ? 'día' : 'días'}${streakBadge ? ` · ${streakBadge}` : ''}`
                : 'Empezá tu primera racha'}
            </Text>
            <BarraTramos
              valor={streakDays}
              total={nextMilestone}
              color={colors.streak}
              fondo={colors.surfaceContainerHigh}
            />
          </View>
          <View style={styles.rachaDerecha}>
            <MedallaRacha numero={streakDays} color={colors.streak} />
            <Text style={styles.rachaFooterText}>
              {Math.min(streakDays, nextMilestone)} / {nextMilestone} días
            </Text>
          </View>
        </TouchableOpacity>

        {/* ── Estadísticas ── */}
        <View style={styles.statsRow}>
          <StatCard
            icon="flame"
            value={`${displayCalories}`}
            unit="kcal"
            label="Quemadas"
            iconColor={colors.primary}
            tono="color"
            highlighted={isHistoryMode}
            highlightColor={colors.primary}
          />
          <StatCard
            icon="time"
            value={walkLabel}
            unit=""
            label="Caminado"
            iconColor={colors.text}
            tono="gris"
            highlighted={isHistoryMode}
            highlightColor={colors.primary}
          />
        </View>

        {/* Los que no son socios del gym solo usan la app como podómetro: sin
            gente en el gym ni entrenamiento (ver useAccesoGym). */}
        {soloPodometro ? (
          <TouchableOpacity
            activeOpacity={0.85}
            onPress={() => navigation.navigate('Rutina')}
            style={{
              flexDirection: 'row', alignItems: 'center', gap: spacing.md, marginBottom: spacing.xl,
              padding: spacing.md, borderRadius: radius.lg, backgroundColor: colors.surface,
              borderWidth: 1, borderColor: colors.primary + '33',
            }}
          >
            <Ionicons name="lock-closed-outline" size={22} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>
                {acceso.estado === 'vencida' ? 'Tu cuota está vencida' : 'Modo podómetro'}
              </Text>
              <Text style={{ color: colors.textSecondary, fontSize: 13, marginTop: 2 }}>
                {acceso.estado === 'vencida'
                  ? 'Tus pasos siguen contando. La rutina y el gym vuelven cuando renueves en recepción.'
                  : 'Tus pasos cuentan igual. La rutina y el gym son para los socios de The House of Fitness.'}
              </Text>
            </View>
          </TouchableOpacity>
        ) : (<>
        {/* ── Gym en vivo ── */}
        <View style={{ marginBottom: spacing.xl }}>
          <EnSalaCard cantidad={gymCount} ingresosHoy={isTrainer ? gymIngresosHoy : null} onPress={() => navigation.navigate('Gym')} />
        </View>

        {/* ── Entrenamiento de hoy ── */}
        <TouchableOpacity
          style={styles.sectionHeader}
          activeOpacity={0.7}
          onPress={() => navigation.navigate('Rutina')}
        >
          <View style={{ gap: 3, flex: 1 }}>
            <View style={styles.sectionTituloFila}>
              <MaterialCommunityIcons name="arm-flex" size={24} color={colors.primary} />
              <Text style={styles.sectionTitle}>Tu Entrenamiento</Text>
            </View>
            <Text style={styles.sectionSub}>
              {todayDay
                ? `Hoy estás en tu día ${todayDay.numero} de ${todayDayTitle}`
                : cargandoRutina ? 'Cargando rutina...' : 'Armala vos o pedísela a tu entrenador'}
            </Text>
          </View>
          <Ionicons name="chevron-forward" size={22} color={colors.primary} />
        </TouchableOpacity>

        <TouchableOpacity
          activeOpacity={0.92}
          onPress={() => navigation.navigate('Rutina')}
        >
          <ImageBackground
            source={{ uri: todayWorkout.image }}
            style={styles.workoutCard}
            imageStyle={styles.workoutImage}
          >
            <LinearGradient
              colors={['transparent', 'rgba(0,0,0,0.6)', 'rgba(0,0,0,0.96)']}
              style={styles.workoutGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 0, y: 1 }}
            >
              {todayDay && (
                <View style={styles.workoutMeta}>
                  <View style={styles.durationChip}>
                    <Ionicons name="body-outline" size={11} color={colors.textSecondary} />
                    <Text style={styles.durationText}>
                      {todayMuscleGroups.slice(0, 2).join(' · ')}
                    </Text>
                  </View>
                </View>
              )}
              {/* Sin rutina no se inventa una: antes mostraba "Cardio de Alta
                  Intensidad" (dato de ejemplo) como si estuviera asignada. */}
              <Text style={styles.workoutTitle}>
                {todayDay
                  ? `Día ${todayDay.numero}: ${todayDayTitle}`
                  : cargandoRutina ? '' : 'Todavía no tenés rutina'}
              </Text>
              <TouchableOpacity
                style={styles.workoutBtn}
                onPress={() => navigation.navigate('Rutina')}
                activeOpacity={0.85}
              >
                <Ionicons name={todayDay || cargandoRutina ? 'play' : 'barbell-outline'} size={14} color={colors.textInverse} style={{ marginRight: 6 }} />
                <Text style={styles.workoutBtnText}>{todayDay || cargandoRutina ? 'Comenzar Entrenamiento' : 'Armar mi rutina'}</Text>
              </TouchableOpacity>
            </LinearGradient>
          </ImageBackground>
        </TouchableOpacity>
        </>)}

        <View style={{ height: spacing['2xl'] }} />
      </ScrollView>

      {goalModalVisible && (
        <GoalModal
          input={goalInput}
          onChangeInput={setGoalInput}
          onSave={saveGoal}
          onClose={() => setGoalModal(false)}
          colors={colors}
        />
      )}

      <AnnouncementEditSheet
        visible={annEditOpen}
        announcement={announcement}
        onClose={() => setAnnEditOpen(false)}
      />
    </PantallaSegura>

    </Animated.View>
  );
}



// tono "color": fondo rosado suave (el color de la app); "gris": fondo gris claro.
function StatCard({ icon, value, unit, label, iconColor, highlighted, highlightColor, tono = 'gris' }) {
  const { theme: { colors, isDark } } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  return (
    <View style={[
      styles.statCard,
      tono === 'color'
        ? { backgroundColor: colors.primary + (isDark ? '1A' : '14'), borderColor: colors.primary + '26' }
        : { backgroundColor: colors.surfaceContainerLow, borderColor: colors.borderLight },
      highlighted && {
        borderColor: highlightColor,
        borderWidth: 1.5,
        shadowColor: highlightColor,
        shadowOpacity: 0.35,
        shadowRadius: 8,
        shadowOffset: { width: 0, height: 0 },
        elevation: 4,
      },
    ]}>
      <Ionicons name={icon} size={24} color={iconColor} style={styles.statIcono} />
      <Text style={styles.statValue}>{value}</Text>
      {!!unit && <Text style={styles.statUnit}>{unit}</Text>}
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

// Fondo decorativo: manchas suaves del color de la app arriba a la derecha,
// detrás del encabezado y el saludo. Solo dibujo, no se puede tocar.
function FondoOndas({ color, isDark }) {
  const fuerza = isDark ? 0.10 : 0.16;
  return (
    <View pointerEvents="none" style={fondoStyles.wrap}>
      <Svg width={340} height={420}>
        <Defs>
          <RadialGradient id="ondaA" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={fuerza} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
          <RadialGradient id="ondaB" cx="50%" cy="50%" r="50%">
            <Stop offset="0" stopColor={color} stopOpacity={fuerza * 0.8} />
            <Stop offset="1" stopColor={color} stopOpacity={0} />
          </RadialGradient>
        </Defs>
        <Ellipse cx={300} cy={150} rx={170} ry={130} fill="url(#ondaA)" />
        <Ellipse cx={330} cy={320} rx={150} ry={110} fill="url(#ondaB)" />
        {/* Una curva suave, como una onda que baja */}
        <Path
          d="M 340 150 C 260 200, 300 280, 210 350 C 270 350, 320 320, 340 280 Z"
          fill={color}
          fillOpacity={fuerza * 0.35}
        />
      </Svg>
    </View>
  );
}
const fondoStyles = StyleSheet.create({
  wrap: { position: 'absolute', top: 0, right: -spacing.lg },
});

// Barra de la racha partida en 7 tramos (cada tramo = total/7 días; se llena
// de a poco, así también sirve para las metas de 14 y 30 días).
function BarraTramos({ valor, total, color, fondo }) {
  const TRAMOS = 7;
  const porTramo = total / TRAMOS;
  return (
    <View style={tramosStyles.fila}>
      {Array.from({ length: TRAMOS }, (_, i) => {
        const lleno = Math.max(0, Math.min(1, (valor - i * porTramo) / porTramo));
        return (
          <View key={i} style={[tramosStyles.tramo, { backgroundColor: fondo }]}>
            {lleno > 0 && (
              <View style={[tramosStyles.relleno, { width: `${lleno * 100}%`, backgroundColor: color, shadowColor: color }]} />
            )}
          </View>
        );
      })}
    </View>
  );
}
const tramosStyles = StyleSheet.create({
  fila:    { flexDirection: 'row', gap: 5, marginTop: 14 },
  tramo:   { flex: 1, height: 8, borderRadius: 4, overflow: 'hidden' },
  relleno: { height: '100%', borderRadius: 4, shadowOpacity: 0.6, shadowRadius: 4 },
});

// Medalla de la racha: el número en un círculo con borde blanco, cinta abajo
// y ramitas de laurel a los costados. Todo del color que se le pase.
const HOJAS_LAUREL = [112, 128, 144, 160, 176, 192];
function MedallaRacha({ numero, color }) {
  const { theme: { colors } } = useTheme();
  const hojas = [];
  HOJAS_LAUREL.forEach((a, i) => {
    const rad = (a * Math.PI) / 180;
    const x = 50 + 38 * Math.cos(rad);
    const y = 40 + 38 * Math.sin(rad);
    // Izquierda y su espejo a la derecha, con la hoja siguiendo la curva.
    hojas.push(<Ellipse key={`i${i}`} cx={x} cy={y} rx={6} ry={2.8} fill={color} fillOpacity={0.35} transform={`rotate(${a + 60} ${x} ${y})`} />);
    hojas.push(<Ellipse key={`d${i}`} cx={100 - x} cy={y} rx={6} ry={2.8} fill={color} fillOpacity={0.35} transform={`rotate(${120 - a} ${100 - x} ${y})`} />);
  });
  return (
    <View style={medallaStyles.wrap}>
      <Svg width={84} height={72} viewBox="0 0 100 86">
        <Defs>
          <RadialGradient id="medallaRelleno" cx="40%" cy="35%" r="70%">
            <Stop offset="0" stopColor={color} stopOpacity={0.18} />
            <Stop offset="1" stopColor={color} stopOpacity={0.45} />
          </RadialGradient>
        </Defs>
        {hojas}
        {/* Cinta */}
        <Path d="M 38 54 L 38 80 L 50 72 L 62 80 L 62 54 Z" fill={color} />
        {/* Medalla: aro de color, borde blanco y relleno suave */}
        <Circle cx={50} cy={38} r={28} fill={color} fillOpacity={0.3} />
        <Circle cx={50} cy={38} r={24} fill={colors.surface} />
        <Circle cx={50} cy={38} r={24} fill="url(#medallaRelleno)" stroke="#ffffff" strokeWidth={3.5} />
      </Svg>
      <View pointerEvents="none" style={medallaStyles.numeroWrap}>
        <Text style={[medallaStyles.numero, { color }]} numberOfLines={1} adjustsFontSizeToFit>
          {numero}
        </Text>
      </View>
    </View>
  );
}
const medallaStyles = StyleSheet.create({
  wrap:       { width: 84, height: 72 },
  // El centro de la medalla está en y=38 de 86 → 31,8 px de 72.
  numeroWrap: { position: 'absolute', left: 22, right: 22, top: 17, height: 30, alignItems: 'center', justifyContent: 'center' },
  numero:     { fontSize: 22, fontWeight: '900' },
});

function makeStyles(colors, isDark = false) { return StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  scroll: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing['3xl'],
  },

  // Header
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
  },
  headerLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  // Foto con aro de color y un filo claro entre el aro y la foto.
  avatarAro: {
    width: 48,
    height: 48,
    borderRadius: 24,
    borderWidth: 2,
    borderColor: colors.primary,
    padding: 2,
    backgroundColor: colors.surface,
  },
  avatar: {
    width: '100%',
    height: '100%',
    borderRadius: 22,
  },
  avatarFallback: {
    width: '100%',
    height: '100%',
    borderRadius: 22,
    backgroundColor: colors.primaryDim12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitial: {
    fontSize: 17,
    fontWeight: typography.weights.black,
    color: colors.primary,
  },
  logoBlock: {
    gap: 4,
  },
  logoArriba: {
    fontSize: 12,
    fontWeight: typography.weights.semibold,
    color: colors.text,
    letterSpacing: 0.6,
    marginBottom: -4,
  },
  logo: {
    fontSize: 26,
    fontWeight: typography.weights.black,
    color: colors.primary,
    letterSpacing: -0.5,
  },
  trainerBadge: {
    alignSelf: 'flex-start',
    backgroundColor: '#FF3891',
    paddingHorizontal: 7,
    paddingVertical: 2,
    borderRadius: 6,
    shadowColor: '#FF3891',
    shadowOpacity: 0.55,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  trainerBadgeText: {
    fontSize: 9,
    fontWeight: typography.weights.black,
    color: '#fff',
    letterSpacing: 1,
  },
  gymBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#16A34A28',
    borderWidth: 1,
    borderColor: '#22C55E55',
    borderRadius: radius.lg,
    paddingVertical: 12,
    gap: 8,
    marginBottom: spacing.lg,
  },
  gymDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  gymBarText: {
    fontSize: typography.sizes.base,
    fontWeight: typography.weights.bold,
    color: '#22C55E',
    letterSpacing: 0.3,
  },
  gymBarXP: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: '#22C55E',
    opacity: 0.7,
    marginLeft: 4,
  },
  streakPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.streakDim,
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: radius.full,
    borderWidth: 1,
    borderColor: colors.streakBorder,
    gap: 6,
  },
  streakFire: { fontSize: 15 },
  streakPillText: {
    fontSize: 14,
    fontWeight: typography.weights.bold,
    color: colors.streak,
  },

  // Greeting
  greeting: {
    marginBottom: spacing['2xl'],
  },
  greetingTitle: {
    fontSize: typography.sizes['2xl'],
    fontWeight: typography.weights.black,
    color: colors.text,
    marginBottom: 6,
  },
  greetingSubtitle: {
    fontSize: typography.sizes.base,
    color: colors.textSecondary,
    lineHeight: typography.sizes.base * 1.55,
  },

  // Trainer card
  trainerCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: colors.primary + (isDark ? '14' : '0F'),
    borderWidth: 1,
    borderColor: colors.primary + '40',
    borderRadius: radius.xl,
    paddingVertical: spacing.lg,
    paddingHorizontal: spacing.lg,
    marginBottom: spacing.lg,
    shadowColor: colors.primary,
    shadowOpacity: isDark ? 0 : 0.12,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 4 },
  },
  trainerCardLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  trainerCardIcon: {
    width: 52,
    height: 52,
    borderRadius: 16,
    backgroundColor: colors.primary + '26',
    alignItems: 'center',
    justifyContent: 'center',
  },
  trainerCardTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.black,
    color: colors.text,
    marginBottom: 3,
  },
  trainerCardSub: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: '500',
  },

  // Progress ring
  ringSection: {
    alignItems: 'center',
    marginBottom: spacing['2xl'],
  },
  // El anillo ocupa más que el hueco entre las flechas (por el halo): margen
  // negativo para que las flechas queden alineadas con el borde de las tarjetas.
  ringRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: '100%',
  },
  navArrow: {
    width: 40,
    height: 40,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: isDark ? colors.border : 'rgba(0,0,0,0.07)',
    shadowColor: '#000',
    shadowOpacity: isDark ? 0 : 0.06,
    shadowRadius: 6,
    shadowOffset: { width: 0, height: 2 },
    elevation: 1,
    zIndex: 1,
  },
  navArrowApagada: {
    opacity: 0.4,
  },
  ringCaja: {
    marginHorizontal: -4,
  },
  ringDisco: {
    alignItems: 'center',
    justifyContent: 'center',
    width: (RING_RADIUS - RING_STROKE / 2 - 5) * 2,
    height: (RING_RADIUS - RING_STROKE / 2 - 5) * 2,
    borderRadius: RING_RADIUS,
    backgroundColor: isDark ? colors.surfaceContainerLow : colors.surface,
    shadowColor: colors.primary,
    shadowOpacity: isDark ? 0 : 0.18,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 4 },
    elevation: 6,
  },
  ringZapatilla: {
    marginBottom: 2,
  },
  ringInner: {
    alignItems: 'center',
  },
  stepCount: {
    fontSize: 48,
    fontWeight: typography.weights.black,
    color: colors.text,
    letterSpacing: -2,
  },
  stepLabel: {
    fontSize: typography.sizes.xs,
    fontWeight: typography.weights.bold,
    color: colors.textSecondary,
    letterSpacing: 2.5,
    marginTop: 4,
  },
  relojPunto: {
    marginTop: 10,
  },
  barridoOro: {
    position: 'absolute',
    top: 0,
    left: 0,
  },
  metaCumplida: {
    marginTop: 8,
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: ORO.medio + (isDark ? '1F' : '26'),
    borderWidth: 1,
    borderColor: ORO.fuerte + (isDark ? '66' : '80'),
  },
  metaCumplidaTexto: {
    fontSize: 10,
    fontWeight: typography.weights.black,
    color: isDark ? ORO.medio : ORO.viejo,
    letterSpacing: 1.4,
  },
  stepDateLabel: {
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: 3,
  },
  // Meta diaria + Progreso: dos tarjetas lado a lado, la de la meta más ancha.
  stepMeta: {
    flexDirection: 'row',
    gap: spacing.md,
    width: '100%',
    marginTop: spacing.lg,
  },
  metaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingVertical: 14,
    paddingHorizontal: 14,
    borderRadius: radius.xl,
    borderWidth: 1,
  },
  metaCardMeta: {
    flex: 1.3,
    backgroundColor: colors.primary + (isDark ? '1A' : '14'),
    borderColor: colors.primary + '59',
  },
  metaCardProgreso: {
    flex: 1,
    backgroundColor: colors.surface,
    borderColor: colors.primary + '33',
  },
  metaCardTextos: {
    flex: 1,
  },
  metaCardLabel: {
    fontSize: 12,
    fontWeight: typography.weights.medium,
    color: colors.textSecondary,
    marginBottom: 1,
  },
  metaCardValor: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.black,
    color: colors.primary,
  },

  // Racha (sigue en naranja)
  rachaCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: colors.surface,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.streakFaint,
    paddingVertical: spacing.lg,
    paddingLeft: spacing.xl,
    paddingRight: spacing.md,
    marginBottom: spacing.lg,
    shadowColor: colors.streak,
    shadowOpacity: isDark ? 0 : 0.08,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 4 },
  },
  rachaIzquierda: {
    flex: 1,
  },
  rachaDerecha: {
    alignItems: 'center',
    gap: 2,
  },
  rachaTitle: {
    fontSize: 19,
    fontWeight: typography.weights.black,
    color: colors.text,
    marginBottom: 3,
  },
  rachaSubtitle: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  rachaFooterText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.medium,
    color: colors.textSecondary,
  },

  // Stats
  statsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  gymCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: radius.xl,
    borderWidth: 1,
    padding: spacing.lg,
    marginBottom: spacing.xl,
    gap: spacing.md,
  },
  gymCircle: {
    width: 52,
    height: 52,
    borderRadius: 26,
    borderWidth: 2.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gymCircleCount: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.black,
  },
  gymCardTitle: {
    fontSize: typography.sizes.base,
    fontWeight: typography.weights.semibold,
    marginBottom: 2,
  },
  gymCardSub: {
    fontSize: typography.sizes.sm,
  },
  statCard: {
    flex: 1,
    borderRadius: radius.xl,
    borderWidth: 1,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.md,
    alignItems: 'center',
    gap: 2,
  },
  statIcono: {
    marginBottom: 4,
  },
  statIconBg: {
    width: 36,
    height: 36,
    borderRadius: radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  statValue: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.black,
    color: colors.text,
  },
  statUnit: {
    fontSize: 13,
    color: colors.textSecondary,
  },
  statLabel: {
    fontSize: 13,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  // Section header
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.md,
  },
  sectionTituloFila: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  sectionTitle: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.black,
    color: colors.text,
  },
  sectionLink: {
    fontSize: typography.sizes.sm,
    color: colors.primary,
    fontWeight: typography.weights.semibold,
  },
  sectionSub: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },

  // Workout card
  workoutCard: {
    width: '100%',
    height: 290,
    borderRadius: radius.xl,
    overflow: 'hidden',
  },
  workoutImage: {
    borderRadius: radius.xl,
  },
  workoutGradient: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: spacing.xl,
  },
  workoutMeta: {
    flexDirection: 'row',
    marginBottom: spacing.sm,
  },
  durationChip: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255,255,255,0.1)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radius.full,
    gap: 4,
  },
  durationText: {
    fontSize: 11,
    color: 'rgba(255,255,255,0.7)',
    fontWeight: typography.weights.medium,
  },
  workoutTitle: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.black,
    color: colors.text,
    marginBottom: 6,
  },
  workoutDesc: {
    fontSize: typography.sizes.sm,
    color: 'rgba(255,255,255,0.6)',
    lineHeight: typography.sizes.sm * 1.5,
    marginBottom: spacing.lg,
  },
  workoutBtn: {
    backgroundColor: colors.primary,
    borderRadius: radius.full,
    paddingVertical: 14,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOpacity: 0.5,
    shadowRadius: 16,
    elevation: 8,
  },
  workoutBtnText: {
    fontSize: typography.sizes.base,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    letterSpacing: 0.2,
  },
}); }
