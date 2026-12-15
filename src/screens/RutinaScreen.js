import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useScrollToTop } from '@react-navigation/native';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  ActivityIndicator, Image, Modal, Pressable, Dimensions,
  TextInput, AppState,
} from 'react-native';
import { useEspacioBarra } from '../navigation/PremiumTabBar';
import Animated, {
  useSharedValue, useAnimatedStyle,
  withSpring, withTiming, withDelay, runOnJS, Easing,
} from 'react-native-reanimated';
import useEntradaPantalla from '../hooks/useEntradaPantalla';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { saveGymWeight } from '../services/progressService';
import { todayDateString } from '../services/stepService';
import { subscribeHechosDelDia, marcarHecho } from '../services/rutinaHechaService';
import { colorSuperserie, VERDE_HECHO } from '../constants/superseries';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PantallaSegura from '../components/ui/PantallaSegura';
import { Ionicons } from '@expo/vector-icons';
import { LinearGradient } from 'expo-linear-gradient';
import { useTheme } from '../context/ThemeContext';
import useAuth from '../hooks/useAuth';
import { typography, spacing, radius } from '../theme';
import { subscribeToClientRoutine } from '../services/routineService';
import { MUSCLE_GROUPS, EXERCISE_BY_ID } from '../constants/exercises';
import Svg, { Defs, RadialGradient, Stop, Rect } from 'react-native-svg';
import { getExerciseImage, getExerciseGif, getExerciseVideo } from '../constants/exerciseMedia';
import VideoTecnica from '../components/ui/VideoTecnica';
import BotonVideo from '../components/ui/BotonVideo';
import VentanaExpandible from '../components/ui/VentanaExpandible';
import ZoomPellizco from '../components/ui/ZoomPellizco';
import useUserProfile from '../hooks/useUserProfile';
import useAccesoGym, { esSoloPodometro } from '../hooks/useAccesoGym';

// Brillo suave del color de acento detrás de la pantalla (arriba a la derecha
// y a la izquierda). Sale del tema: cambia con el color y con claro/oscuro.
function FondoAmbiente({ color, fuerte }) {
  return (
    <Svg style={StyleSheet.absoluteFill} pointerEvents="none">
      <Defs>
        <RadialGradient id="amb1" cx="80%" cy="8%" r="55%">
          <Stop offset="0" stopColor={color} stopOpacity={fuerte ? 0.16 : 0.1} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
        <RadialGradient id="amb2" cx="8%" cy="40%" r="45%">
          <Stop offset="0" stopColor={color} stopOpacity={fuerte ? 0.1 : 0.06} />
          <Stop offset="1" stopColor={color} stopOpacity={0} />
        </RadialGradient>
      </Defs>
      <Rect width="100%" height="100%" fill="url(#amb1)" />
      <Rect width="100%" height="100%" fill="url(#amb2)" />
    </Svg>
  );
}

export default function RutinaScreen({ navigation, route }) {
  // "Ver rutina" del entrenador (desde la ficha del alumno): la misma pantalla
  // que ve el alumno, con sus videos y GIF, pero de solo lectura: no se marca
  // nada ni se anotan series. Se ven los ✓ que el alumno marcó hoy.
  const vista = route?.params?.cliente ?? null;
  const insets = useSafeAreaInsets();
  // Espacio al final para que la barra flotante no tape lo último. En "Ver
  // rutina" no hay barra de pestañas (vista no cambia mientras la pantalla está
  // abierta, así que el orden de los hooks es siempre el mismo).
  const espacioBarra = vista ? insets.bottom + 24 : useEspacioBarra();
  const { theme: { colors, isDark } } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { user: yo } = useAuth();
  const { profile: miPerfil } = useUserProfile();
  // De quién es la rutina que se muestra: el alumno (vista) o uno mismo.
  const user = vista ? { uid: vista.uid, displayName: `${vista.nombre ?? ''} ${vista.apellido ?? ''}`.trim() } : yo;
  const profile = vista ?? miPerfil;
  const fondo = <FondoAmbiente color={colors.primary} fuerte={isDark} />;
  // La rutina es para los socios con la cuota al día: si no, un cartel en vez
  // de la rutina (ver useAccesoGym).
  const accesoPropio = useAccesoGym();
  const acceso = vista ? { estado: 'ok' } : accesoPropio;
  const [reintentando, setReintentando] = useState(false);

  // El alumno se arma o edita su rutina (también la que le armó el entrenador)
  // con el mismo editor que usan los entrenadores.
  const abrirEditor = (rutina) => navigation.navigate('RoutineEditor', {
    cliente: { uid: user?.uid, nombre: profile?.nombre ?? '', apellido: profile?.apellido ?? '' },
    routine: rutina ?? null,
  });

  const [routine, setRoutine]                   = useState(undefined);
  const [diaElegido, setDayId]                  = useState(null);
  const [selectedExercise, setSelectedExercise] = useState(null);
  // Dónde estaba el botón "Ver Técnica"/"Ver video" que se tocó: la ventana sale de ahí.
  const [origenTecnica, setOrigenTecnica] = useState(null);
  const [weightModalId, setWeightModalId]       = useState(null); // exercise slot id | null
  const [savedWeights, setSavedWeights]         = useState({});

  // Entrada al cambiar de pestaña (arranca visible: ver useEntradaPantalla).
  const headerFadeStyle = null;
  const screenStyle = useEntradaPantalla();
  // Tocar la pestaña estando ya en ella sube arriba de todo.
  const scrollArribaRef = useRef(null);
  useScrollToTop(scrollArribaRef);

  useEffect(() => {
    if (!user?.uid) return;
    const unsub = subscribeToClientRoutine(user.uid, setRoutine);
    return unsub;
  }, [user?.uid]);

  // Día que se muestra: el que tocó, o si no (o si ya no está en la rutina
  // porque se cambió de rutina) el que toca según la visita al gym. Se calcula
  // en el momento: antes se elegía un instante después de que llegaba la
  // rutina, y la primera vez se veía "Este día no tiene ejercicios" con
  // ningún día marcado y después saltaba a la rutina.
  const activeDayId = useMemo(() => {
    const dias = routine?.dias ?? [];
    if (!dias.length) return null;
    if (diaElegido && dias.some((d) => d.id === diaElegido)) return diaElegido;
    const storedIdx = profile?.gymRoutineDayIndex ?? 0;
    const safeIdx   = Math.min(Math.max(0, storedIdx), dias.length - 1);
    return dias[safeIdx]?.id ?? null;
  }, [routine, diaElegido, profile?.gymRoutineDayIndex]);

  useEffect(() => {
    if (!user?.uid || vista) return;
    AsyncStorage.getItem(`userWeights_${user.uid}`).then(v => {
      if (v) setSavedWeights(JSON.parse(v));
    });
  }, [user?.uid]);

  const saveWeight = useCallback((slotId, value, auto, realExerciseId, exerciseName) => {
    setSavedWeights(prev => {
      const previousPeso = prev[slotId]?.value ?? null;
      const next = { ...prev, [slotId]: { value, auto } };
      AsyncStorage.setItem(`userWeights_${user.uid}`, JSON.stringify(next));
      if (realExerciseId && value > 0) {
        saveGymWeight(user.uid, realExerciseId, exerciseName, value, previousPeso);
      }
      return next;
    });
  }, [user?.uid]);

  // El día de hoy. La pantalla queda abierta de un día para el otro (el
  // celular no la cierra): al volver a la app o pasada la medianoche se
  // actualiza, y con él arrancan de cero las series y los ✓ del día.
  const [hoy, setHoy] = useState(todayDateString);
  useEffect(() => {
    const revisar = () => setHoy(todayDateString());
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') revisar(); });
    const t = setInterval(revisar, 60 * 1000);
    return () => { sub.remove(); clearInterval(t); };
  }, []);

  // Series hechas HOY en cada ejercicio: { [slotId]: [{ reps, peso }] }.
  // Antes la ventana de series arrancaba de cero cada vez que se abría: si
  // alguien hacía superseries (una serie de A, una de B, volvía a A) perdía
  // en qué serie iba. Se guarda en el celular con su fecha; las de otro día
  // no cuentan (antes quedaban en memoria y se volvían a guardar como de hoy).
  const [seriesGuardadas, setSeriesGuardadas] = useState({ fecha: null, ejercicios: {} });
  const seriesHoy = useMemo(
    () => (seriesGuardadas.fecha === hoy ? seriesGuardadas.ejercicios : {}),
    [seriesGuardadas, hoy],
  );
  const claveSeries = user?.uid && !vista ? `seriesHoy_${user.uid}` : null;
  useEffect(() => {
    if (!claveSeries) return;
    AsyncStorage.getItem(claveSeries).then((v) => {
      const g = v ? JSON.parse(v) : null;
      if (g?.fecha === hoy) setSeriesGuardadas({ fecha: hoy, ejercicios: g.ejercicios ?? {} });
    }).catch(() => {});
  }, [claveSeries, hoy]);
  const guardarSeriesHoy = useCallback((cambiar) => {
    setSeriesGuardadas((prev) => {
      const next = cambiar(prev.fecha === hoy ? prev.ejercicios : {});
      if (claveSeries) {
        AsyncStorage.setItem(claveSeries, JSON.stringify({ fecha: hoy, ejercicios: next })).catch(() => {});
      }
      return { fecha: hoy, ejercicios: next };
    });
  }, [claveSeries, hoy]);
  // Ejercicios marcados con el ✓ hoy (en Firestore: así los ve el entrenador).
  const [hechos, setHechos] = useState({});
  useEffect(() => {
    if (!user?.uid) return;
    setHechos({});
    return subscribeHechosDelDia(user.uid, hoy, setHechos);
  }, [user?.uid, hoy]);
  const cambiarHecho = useCallback((slotId, hecho) => {
    setHechos((prev) => {
      const n = { ...prev };
      if (hecho) n[slotId] = true; else delete n[slotId];
      return n;
    });
    marcarHecho(user?.uid, hoy, slotId, hecho);
  }, [user?.uid, hoy]);

  // total: series del ejercicio. Al completarlas, el ejercicio se marca solo.
  const anotarSerie = useCallback((slotId, registro, total) => {
    guardarSeriesHoy((prev) => ({ ...prev, [slotId]: [...(prev[slotId] ?? []), registro] }));
    if (total && (seriesHoy[slotId]?.length ?? 0) + 1 >= total) cambiarHecho(slotId, true);
  }, [guardarSeriesHoy, cambiarHecho, seriesHoy]);
  const reiniciarSeries = useCallback((slotId) => {
    guardarSeriesHoy((prev) => { const n = { ...prev }; delete n[slotId]; return n; });
  }, [guardarSeriesHoy]);

  const exercises = useMemo(() => {
    const day = routine?.dias?.find(d => d.id === activeDayId);
    return (day?.ejercicios ?? []).slice().sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0));
  }, [routine, activeDayId]);

  const activeDay      = routine?.dias?.find(d => d.id === activeDayId);
  const muscleGroups   = useMemo(() =>
    [...new Set(exercises.map(e => {
      const g = MUSCLE_GROUPS.find(m => m.id === e.grupoMuscular);
      return g?.label ?? e.grupoMuscular;
    }))],
    [exercises]
  );

  const estimatedMinutes = Math.max(15, exercises.length * 8);

  const dayTitle = useMemo(() => {
    if (!activeDay) return '';
    if (activeDay.nombre?.trim()) return activeDay.nombre;
    const groups = muscleGroups.slice(0, 2).join(' + ');
    return groups ? `Día ${activeDay.numero}: ${groups}` : `Día ${activeDay.numero}`;
  }, [activeDay, muscleGroups]);

  const userInitials = user?.displayName
    ? user.displayName.split(' ').map(n => n[0]).join('').toUpperCase().slice(0, 2)
    : (user?.email?.[0]?.toUpperCase() ?? '?');

  const selectedGroupMeta = selectedExercise
    ? MUSCLE_GROUPS.find(g => g.id === selectedExercise.grupoMuscular)
    : null;

  // ── No es socio del gym ──────────────────────────────────────────────────────
  if (esSoloPodometro(acceso.estado)) {
    const vencida = acceso.estado === 'vencida';
    const fechaVence = acceso.vence?.toDate?.()?.toLocaleDateString('es-AR', { day: 'numeric', month: 'long' });
    return (
      <Animated.View style={screenStyle}>
      <PantallaSegura style={styles.container}>
        {fondo}
        <Animated.View style={[styles.header, headerFadeStyle]}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>Mi Rutina</Text>
        </Animated.View>
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyIconWrap, { backgroundColor: colors.primaryDim12 }]}>
            <Ionicons name="lock-closed-outline" size={42} color={colors.primary} />
          </View>
          <Text style={styles.emptyTitle}>{vencida ? 'Tu cuota está vencida' : 'La rutina es para los socios del gym'}</Text>
          <Text style={styles.emptySub}>
            {vencida
              ? `${fechaVence ? `Venció el ${fechaVence}. ` : ''}Mientras tanto la app funciona como podómetro.\nCuando la renueves en recepción, tu rutina vuelve sola.`
              : `${acceso.dni ? `Tu DNI (${acceso.dni}) no figura como socio de The House of Fitness.` : 'Tu DNI no figura como socio de The House of Fitness.'}\nSi ya sos socio, pedí en recepción que te carguen con ese DNI y tocá "Volver a intentar".`}
          </Text>
          <TouchableOpacity
            style={[styles.armarBtn, { backgroundColor: colors.primary }]}
            onPress={() => {
              setReintentando(true);
              acceso.reintentar();
              setTimeout(() => setReintentando(false), 1500);
            }}
            disabled={reintentando}
            activeOpacity={0.85}
          >
            {reintentando
              ? <ActivityIndicator color={colors.textInverse} />
              : <>
                  <Ionicons name="refresh" size={18} color={colors.textInverse} />
                  <Text style={[styles.armarBtnText, { color: colors.textInverse }]}>Volver a intentar</Text>
                </>}
          </TouchableOpacity>
        </View>
      </PantallaSegura>
      </Animated.View>
    );
  }

  // ── Loading ──────────────────────────────────────────────────────────────────
  if (routine === undefined || acceso.estado === 'cargando') {
    return (
      <Animated.View style={screenStyle}>
      <PantallaSegura style={styles.container}>
        {fondo}
        <View style={styles.loadingWrap}>
          <ActivityIndicator color={colors.primary} size="large" />
        </View>
      </PantallaSegura>
      </Animated.View>
    );
  }

  // ── No routine ───────────────────────────────────────────────────────────────
  if (!routine) {
    return (
      <Animated.View style={screenStyle}>
      <PantallaSegura style={styles.container}>
        {fondo}
        <Animated.View style={[styles.header, headerFadeStyle]}>
          {vista && (
            <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={10} style={styles.volverBtn} accessibilityLabel="Volver">
              <Ionicons name="chevron-back" size={26} color={colors.text} />
            </TouchableOpacity>
          )}
          <Text style={[styles.headerTitle, { flex: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>{vista ? 'Rutina del alumno' : 'Mi Rutina'}</Text>
        </Animated.View>
        <View style={styles.emptyWrap}>
          <View style={[styles.emptyIconWrap, { backgroundColor: colors.primaryDim12 }]}>
            <Ionicons name="barbell-outline" size={44} color={colors.primary} />
          </View>
          <Text style={styles.emptyTitle}>{vista ? 'Este alumno no tiene rutina' : 'Todavía no tenés rutina'}</Text>
          {!vista && <>
          <Text style={styles.emptySub}>
            Armate la tuya o pedísela a tu entrenador.{'\n'}
            Tu entrenador también la va a poder ver.
          </Text>
          <TouchableOpacity
            style={[styles.armarBtn, { backgroundColor: colors.primary }]}
            onPress={() => abrirEditor(null)}
            activeOpacity={0.85}
          >
            <Ionicons name="add" size={18} color={colors.textInverse} />
            <Text style={[styles.armarBtnText, { color: colors.textInverse }]}>Armar mi rutina</Text>
          </TouchableOpacity>
          <TouchableOpacity
            style={[styles.gymBtn, { borderColor: colors.primary + '66' }]}
            onPress={() => navigation.navigate('Plantillas', { modo: 'elegir' })}
            activeOpacity={0.85}
          >
            <Ionicons name="albums-outline" size={17} color={colors.primary} />
            <Text style={[styles.armarBtnText, { color: colors.primary }]}>Elegir una rutina del gym</Text>
          </TouchableOpacity>
          </>}
        </View>
      </PantallaSegura>
      </Animated.View>
    );
  }

  return (
    <Animated.View style={screenStyle}>
    <PantallaSegura style={styles.container}>
      {fondo}

      {/* ── Header ─────────────────────────────────────────────────────────── */}
      <Animated.View style={[styles.header, headerFadeStyle]}>
        {vista && (
          <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={10} style={styles.volverBtn} accessibilityLabel="Volver">
            <Ionicons name="chevron-back" size={26} color={colors.text} />
          </TouchableOpacity>
        )}
        <View style={styles.headerLeft}>
          <Text style={styles.headerTitle} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {vista ? (vista.nombre ? `Rutina de ${vista.nombre}` : 'Rutina del alumno') : 'Mi Rutina'}
          </Text>
          <Text style={styles.headerSub} numberOfLines={1}>
            {vista
              ? (routine.creadaPor === 'alumno' ? 'Armada por el alumno · solo para ver' : `${routine.nombre ?? 'Entrenamiento'} · solo para ver`)
              : (routine.creadaPor === 'alumno' ? 'Armada por vos' : (routine.nombre ?? 'Entrenamiento'))}
          </Text>
        </View>
        {/* Rutinas armadas por los entrenadores (para cambiar la actual) */}
        {!vista && <TouchableOpacity
          style={[styles.rutinasGymBtn, { borderColor: colors.primary + '55', backgroundColor: colors.primaryDim12 }]}
          onPress={() => navigation.navigate('Plantillas', { modo: 'elegir' })}
          activeOpacity={0.8}
          hitSlop={6}
          accessibilityLabel="Rutinas del gym"
        >
          <View style={[styles.rutinasGymIcono, { backgroundColor: colors.primary }]}>
            <Ionicons name="barbell" size={14} color={colors.textOnPrimary} />
          </View>
          <Text style={[styles.rutinasGymText, { color: colors.primary }]}>Rutinas</Text>
        </TouchableOpacity>}
        {!vista && (
          <TouchableOpacity
            style={[styles.editarBtn, { shadowColor: colors.primary }]}
            onPress={() => abrirEditor(routine)}
            activeOpacity={0.8}
            hitSlop={6}
            accessibilityLabel="Editar rutina"
          >
            <LinearGradient
              colors={[colors.primary, colors.primaryShadow]}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
              style={styles.editarBtnFondo}
            >
              <View style={styles.editarIcono}>
                <Ionicons name="pencil" size={12} color={colors.primary} />
              </View>
              <Text style={[styles.editarBtnText, { color: colors.textOnPrimary }]}>Editar</Text>
            </LinearGradient>
          </TouchableOpacity>
        )}
        <View style={styles.avatar}>
          {profile?.photoBase64
            ? <Image source={{ uri: `data:image/jpeg;base64,${profile.photoBase64}` }} style={styles.avatarImg} />
            : <Text style={styles.avatarText}>{userInitials}</Text>
          }
        </View>
      </Animated.View>

      <ScrollView
        ref={scrollArribaRef}
        style={styles.scroll}
        contentContainerStyle={[styles.scrollContent, { paddingBottom: espacioBarra }]}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Day tabs ────────────────────────────────────────────────────── */}
        {routine.dias.length > 1 && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.dayTabs}
            style={styles.dayTabsScroll}
          >
            {routine.dias.map(day => {
              const isActive = activeDayId === day.id;
              return (
                <TouchableOpacity
                  key={day.id}
                  style={[styles.dayTab, isActive && [styles.dayTabActive, { shadowColor: colors.primary }]]}
                  onPress={() => setDayId(day.id)}
                  activeOpacity={0.85}
                >
                  {isActive ? (
                    <LinearGradient
                      colors={[colors.primary, colors.primaryShadow]}
                      start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
                      style={styles.dayTabFondo}
                    >
                      <Text style={[styles.dayTabText, { color: colors.textOnPrimary }]}>Día {day.numero}</Text>
                    </LinearGradient>
                  ) : (
                    <View style={[styles.dayTabFondo, { backgroundColor: colors.surfaceContainer, borderColor: colors.border, borderWidth: 1 }]}>
                      <Text style={styles.dayTabText}>Día {day.numero}</Text>
                    </View>
                  )}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        )}

        {/* ── Day title ───────────────────────────────────────────────────── */}
        <LinearGradient
          colors={[colors.surfaceContainer, colors.surfaceContainerHigh]}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
          style={[styles.resumenCard, { borderColor: colors.border }]}
        >
          <Text style={styles.dayTitle}>{dayTitle}</Text>
          <View style={styles.dayMetaRow}>
            <MetaItem icon="time-outline"    label={`${estimatedMinutes} min`}         colors={colors} styles={styles} />
            <View style={styles.metaDot} />
            <MetaItem icon="barbell-outline" label={`${exercises.length} ejercicios`}  colors={colors} styles={styles} />
          </View>
          {muscleGroups.length > 0 && (
            <View style={[styles.resumenMusculos, { borderTopColor: colors.border }]}>
              <Text style={[styles.muscleGroups, { color: colors.primary }]}>{muscleGroups.join('  •  ')}</Text>
            </View>
          )}
        </LinearGradient>

        {/* ── Empty day ───────────────────────────────────────────────────── */}
        {exercises.length === 0 && (
          <View style={styles.emptyDay}>
            <Ionicons name="barbell-outline" size={34} color={colors.textTertiary} />
            <Text style={styles.emptyDayText}>Este día no tiene ejercicios</Text>
          </View>
        )}

        {/* ── Rutina de hoy completa (todos con el ✓) ─────────────────────── */}
        {exercises.length > 0 && exercises.every(e => hechos[e.id]) && (
          <View style={[styles.completa, { backgroundColor: VERDE_HECHO + '1F', borderColor: VERDE_HECHO }]}>
            <Ionicons name="checkmark-done-circle" size={26} color={VERDE_HECHO} />
            <View style={{ flex: 1 }}>
              <Text style={[styles.completaTitulo, { color: VERDE_HECHO }]}>¡Rutina de hoy completa!</Text>
              <Text style={[styles.completaSub, { color: colors.textSecondary }]}>Hiciste todos los ejercicios. ¡Bien ahí! 💪</Text>
            </View>
          </View>
        )}

        {/* ── Exercise cards ──────────────────────────────────────────────── */}
        {exercises.map((ex, index) => {
          const gm = MUSCLE_GROUPS.find(g => g.id === ex.grupoMuscular);
          // Superserie: si el que sigue es del mismo grupo, se unen con una línea.
          const ssColor = colorSuperserie(ex.superserie);
          const sigueJunto = ssColor && exercises[index + 1]?.superserie === ex.superserie;
          return (
            <View key={ex.id}>
              <ExerciseCard
                exercise={ex}
                groupMeta={gm}
                index={index}
                colors={colors}
                styles={styles}
                savedWeight={savedWeights[ex.id]}
                seriesHechas={(seriesHoy[ex.id] ?? []).length}
                hecho={!!hechos[ex.id]}
                onToggleHecho={vista ? undefined : () => cambiarHecho(ex.id, !hechos[ex.id])}
                juntoAbajo={sigueJunto}
                onPress={(origen) => { setOrigenTecnica(origen); setSelectedExercise(ex); }}
                onWeightPress={vista ? undefined : () => setWeightModalId(ex.id)}
              />
              {sigueJunto && (
                <View style={styles.ssConector}>
                  <View style={[styles.ssLinea, { backgroundColor: ssColor }]} />
                  <Text style={[styles.ssConectorTexto, { color: ssColor }]}>+ sin descanso</Text>
                </View>
              )}
            </View>
          );
        })}

      </ScrollView>

      {selectedExercise && (
        <ExerciseVideoModal
          exercise={selectedExercise}
          groupMeta={selectedGroupMeta}
          onClose={() => setSelectedExercise(null)}
          colors={colors}
          origen={origenTecnica}
        />
      )}

      {(() => {
        const modalEx = exercises.find(e => e.id === weightModalId);
        return modalEx ? (
          <SeriesLogModal
            key={modalEx.id}
            exercise={modalEx}
            savedWeight={savedWeights[modalEx.id]}
            hechas={seriesHoy[modalEx.id] ?? []}
            onSerie={(registro) => anotarSerie(modalEx.id, registro, modalEx.series ?? 4)}
            onReiniciar={() => reiniciarSeries(modalEx.id)}
            onWeightSave={(value) => saveWeight(modalEx.id, value, false, modalEx.exerciseId, modalEx.nombre)}
            onClose={() => setWeightModalId(null)}
            colors={colors}
          />
        ) : null;
      })()}
    </PantallaSegura>
    </Animated.View>
  );
}

// ── MetaItem ──────────────────────────────────────────────────────────────────
function MetaItem({ icon, label, colors, styles }) {
  return (
    <View style={styles.metaItem}>
      <Ionicons name={icon} size={12} color={colors.textTertiary} />
      <Text style={styles.metaText}>{label}</Text>
    </View>
  );
}

// ── ExerciseCard ──────────────────────────────────────────────────────────────
function ExerciseCard({ exercise, groupMeta, index, colors, styles, savedWeight, seriesHechas = 0, hecho = false, onToggleHecho, juntoAbajo = false, onPress, onWeightPress }) {
  // Superserie: color propio del grupo (misma letra = se hacen seguidos).
  const ssColor = colorSuperserie(exercise.superserie);
  // Hecho (✓): la tarjeta se pone verde.
  const acento = hecho ? VERDE_HECHO : colors.primary;
  const fadeAnim  = useSharedValue(0);
  const scaleAnim = useSharedValue(0.94);

  useEffect(() => {
    fadeAnim.value  = withDelay(index * 75, withTiming(1, { duration: 420 }));
    scaleAnim.value = withDelay(index * 75, withSpring(1, { damping: 20, stiffness: 200 }));
  }, []);

  const cardAnimStyle = useAnimatedStyle(() => ({
    opacity: fadeAnim.value,
    transform: [{ scale: scaleAnim.value }],
  }));

  const displayWeight = savedWeight?.auto
    ? (exercise.carga != null ? exercise.carga : '—')
    : (savedWeight?.value != null ? savedWeight.value : (exercise.carga ?? '—'));

  const hasUserWeight = savedWeight?.value != null && !savedWeight?.auto;

  const maquina = EXERCISE_BY_ID[exercise.exerciseId]?.maquina;
  const conMaquina = maquina && maquina !== 'Ninguna';

  const botonRef = useRef(null);
  const abrirTecnica = () => {
    const nodo = botonRef.current;
    if (!nodo?.measureInWindow) { onPress?.(null); return; }
    nodo.measureInWindow((x, y, w, h) => onPress?.(w > 0 ? { x, y, w, h } : null));
  };

  // Tocar la tarjeta abre el registro de series/peso (como antes);
  // solo "Ver Técnica" abre el video.
  return (
    <TouchableOpacity activeOpacity={0.97} onPress={onWeightPress}>
    <Animated.View style={[
      styles.exCard,
      { borderColor: hecho ? VERDE_HECHO : colors.border, backgroundColor: colors.surfaceContainer },
      hecho && { borderWidth: 1.5 },
      ssColor && { borderLeftWidth: 4, borderLeftColor: ssColor },
      juntoAbajo && { marginBottom: 0 },
      cardAnimStyle,
    ]}>
      {/* Etiqueta del músculo y número */}
      <LinearGradient colors={[acento + '1F', acento + '00']} style={styles.exArriba}>
        {ssColor && (
          <View style={[styles.ssCartel, { backgroundColor: ssColor + '26', borderColor: ssColor }]}>
            <Ionicons name="link" size={12} color={ssColor} />
            <Text style={[styles.ssCartelTexto, { color: ssColor }]}>{`SUPERSERIE ${exercise.superserie}`}</Text>
          </View>
        )}
        <View style={styles.exTagFila}>
          {groupMeta ? (
            <View style={[styles.exTag, { backgroundColor: colors.primary + '2E', borderColor: colors.primary + '55' }]}>
              <Ionicons name={groupMeta.icon} size={11} color={colors.primary} />
              <Text style={[styles.exTagText, { color: colors.primary }]}>{groupMeta.label.toUpperCase()}</Text>
            </View>
          ) : <View />}
          <View style={styles.exNumFila}>
            {/* Series hechas hoy (quedan guardadas aunque cambie de ejercicio). */}
            {seriesHechas > 0 && (
              <View style={[styles.exHechas, { backgroundColor: colors.primary + '2E', borderColor: colors.primary + '66' }]}>
                <Ionicons name={seriesHechas >= (exercise.series ?? 4) ? 'checkmark-done' : 'checkmark'} size={11} color={colors.primary} />
                <Text style={[styles.exHechasText, { color: colors.primary }]}>{`${Math.min(seriesHechas, exercise.series ?? 4)}/${exercise.series ?? 4}`}</Text>
              </View>
            )}
            <Text style={styles.exNumero}>#{String(index + 1).padStart(2, '0')}</Text>
          </View>
        </View>

        {/* Imagen del ejercicio (la del dataset), con el nombre abajo */}
        <View style={[styles.exImagen, { borderColor: colors.border }]}>
          <Image source={{ uri: getExerciseImage(exercise) }} style={styles.heroImage} resizeMode="contain" />
          <LinearGradient
            colors={[colors.surfaceContainer + '00', colors.surfaceContainer + 'CC', colors.surfaceContainer]}
            locations={[0.45, 0.8, 1]}
            style={StyleSheet.absoluteFill}
            pointerEvents="none"
          />
          <View style={styles.exNombreFila}>
            <Text style={styles.exNombre} numberOfLines={2}>{exercise.nombre}</Text>
            {conMaquina && (
              <View style={[styles.exEquipo, { backgroundColor: colors.background + 'CC', borderColor: colors.border }]}>
                <Text style={[styles.exEquipoText, { color: colors.primary }]} numberOfLines={1}>{maquina}</Text>
              </View>
            )}
          </View>
        </View>

        {/* Nota del entrenador, justo abajo del nombre (igual que en el registro de series). */}
        {!!exercise.observaciones?.trim() && (
          <View style={[styles.exNota, { borderLeftColor: colors.primary, backgroundColor: colors.primary + '1F' }]}>
            <View style={styles.exNotaHead}>
              <Ionicons name="chatbubble-ellipses" size={12} color={colors.primary} />
              <Text style={[styles.exNotaLabel, { color: colors.primary }]}>NOTA DEL ENTRENADOR</Text>
            </View>
            <Text style={[styles.exNotaTexto, { color: colors.text }]}>{exercise.observaciones.trim()}</Text>
          </View>
        )}
      </LinearGradient>

      {/* Series, reps, descanso, peso */}
      <View style={[styles.exGrilla, { borderColor: colors.border, backgroundColor: colors.surfaceContainerHigh }]}>
        {[
          { label: 'Series',   value: exercise.series,         unit: null },
          { label: 'Reps',     value: exercise.repeticiones,   unit: null },
          { label: 'Descanso', value: exercise.descanso ?? 90, unit: 's' },
        ].map(stat => (
          <View key={stat.label} style={[styles.exCelda, { borderRightColor: colors.border }]}>
            <Text style={styles.statLabel}>{stat.label}</Text>
            <View style={styles.statValueRow}>
              <Text style={[styles.statValue, { color: colors.primary }]}>{stat.value}</Text>
              {stat.unit && <Text style={styles.statUnit}>{stat.unit}</Text>}
            </View>
          </View>
        ))}
        <TouchableOpacity style={[styles.exCelda, { borderRightWidth: 0 }]} onPress={onWeightPress} activeOpacity={0.7}>
          <Text style={styles.statLabel}>PESO</Text>
          <View style={styles.statValueRow}>
            <Text style={[styles.statValue, { color: hasUserWeight ? colors.primary : colors.textTertiary }]}>{displayWeight}</Text>
            {displayWeight !== '—' && <Text style={styles.statUnit}>kg</Text>}
            <Ionicons name="create-outline" size={11} color={colors.primary} style={{ marginLeft: 3 }} />
          </View>
        </TouchableOpacity>
      </View>

      {/* ✓ Hecho y Ver Técnica */}
      <View style={[styles.exPie, styles.exPieFila]}>
        <TouchableOpacity
          style={[styles.exTecnica, styles.exHechoBtn, hecho
            ? { backgroundColor: VERDE_HECHO, borderColor: VERDE_HECHO }
            : { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.border }]}
          onPress={onToggleHecho}
          disabled={!onToggleHecho}
          activeOpacity={0.82}
        >
          <Ionicons name={hecho ? 'checkmark-circle' : 'checkmark-circle-outline'} size={17} color={hecho ? '#000' : colors.textSecondary} />
          <Text style={[styles.cardVideoBtnText, { color: hecho ? '#000' : colors.textSecondary }]}>{hecho ? 'Hecho' : 'Listo'}</Text>
        </TouchableOpacity>
        {/* Con video: botón animado con camarita. Sin video: el de siempre (GIF).
            Se mide dónde está el botón para que la ventana salga de ahí. */}
        <View ref={botonRef} collapsable={false} style={{ flex: 1 }}>
          {getExerciseVideo(exercise) ? (
            <BotonVideo onPress={abrirTecnica} color={colors.primary} style={{ flex: 1 }} />
          ) : (
            <TouchableOpacity
              style={[styles.exTecnica, { flex: 1, backgroundColor: colors.primary + '1A', borderColor: colors.primary + '40' }]}
              onPress={abrirTecnica}
              activeOpacity={0.82}
            >
              <Ionicons name="body-outline" size={16} color={colors.primary} />
              <Text style={[styles.cardVideoBtnText, { color: colors.primary }]}>Ver Técnica</Text>
            </TouchableOpacity>
          )}
        </View>
      </View>
    </Animated.View>
    </TouchableOpacity>
  );
}

// ── SeriesLogModal ────────────────────────────────────────────────────────────
const SCREEN_H = Dimensions.get('window').height;

// hechas: las series que ya registró hoy en este ejercicio ([{ reps, peso }]).
// Quedan guardadas en RutinaScreen, así puede ir y venir entre ejercicios
// (superseries) sin perder en cuál iba.
function SeriesLogModal({ exercise, savedWeight, hechas = [], onSerie, onReiniciar, onWeightSave, onClose, colors }) {
  const totalSeries  = exercise.series ?? 4;
  const targetReps   = Number(exercise.repeticiones) || 12;
  const neon         = colors.primary;
  const groupMeta    = MUSCLE_GROUPS.find(g => g.id === exercise.grupoMuscular);
  const completo     = hechas.length >= totalSeries;

  // La serie que toca ahora: la siguiente a las ya hechas.
  const currentSeries = Math.min(hechas.length + 1, totalSeries);
  const [weight, setWeight] = useState(
    savedWeight?.value != null ? savedWeight.value : (exercise.carga ?? 0)
  );
  const [weightInput, setWeightInput] = useState(() => {
    const v = savedWeight?.value != null ? savedWeight.value : (exercise.carga ?? 0);
    return v > 0 ? String(v) : '';
  });
  // Arranca con las reps de la última serie que hizo hoy (si bajó a 10, sigue
  // en 10); la primera, con las de la rutina.
  const [reps, setReps] = useState(() => Number(hechas[hechas.length - 1]?.reps) || targetReps);

  const slideAnim  = useSharedValue(SCREEN_H);
  const slideStyle = useAnimatedStyle(() => ({ transform: [{ translateY: slideAnim.value }] }));
  const insets     = useSafeAreaInsets();

  useEffect(() => {
    slideAnim.value = withTiming(0, { duration: 340, easing: Easing.out(Easing.cubic) });
  }, []);

  const dismiss = useCallback(() => {
    if (weight > 0) onWeightSave(weight);
    slideAnim.value = withTiming(SCREEN_H, { duration: 280, easing: Easing.in(Easing.cubic) }, (finished) => {
      if (finished) runOnJS(onClose)();
    });
  }, [weight, onWeightSave, onClose]);

  const adjustWeight = useCallback((delta) => {
    setWeight(w => {
      const next = Math.max(0, Number(((w || 0) + delta).toFixed(1)));
      setWeightInput(next > 0 ? String(next) : '');
      return next;
    });
  }, []);

  const handleWeightChange = useCallback((text) => {
    const clean = text.replace(/[^0-9.]/g, '').replace(/(\..*?)\..*/g, '$1');
    setWeightInput(clean);
    const parsed = parseFloat(clean);
    setWeight(!isNaN(parsed) && parsed >= 0 ? parsed : 0);
  }, []);

  const handleWeightBlur = useCallback(() => {
    setWeightInput(w => {
      const parsed = parseFloat(w);
      return !isNaN(parsed) && parsed > 0 ? String(parsed) : '';
    });
  }, []);

  const adjustReps = useCallback((delta) => {
    setReps(r => Math.max(1, r + delta));
  }, []);

  const handleSaveSeries = useCallback(() => {
    if (completo) return;
    if (weight > 0) onWeightSave(weight);
    onSerie?.({ reps, peso: weight > 0 ? weight : null });
    // Las reps quedan como las puso para la serie siguiente (no vuelven a las
    // de la rutina).
    if (hechas.length + 1 >= totalSeries) {
      slideAnim.value = withTiming(SCREEN_H, { duration: 280, easing: Easing.in(Easing.cubic) }, (finished) => {
        if (finished) runOnJS(onClose)();
      });
    }
  }, [completo, hechas.length, totalSeries, weight, reps, onWeightSave, onSerie, onClose]);

  const hintText = completo
    ? '¡Ejercicio completado hoy! ✓'
    : hechas.length === 0
      ? 'Listo para registrar tu primera serie.'
      : `Serie ${hechas.length} completada ✓  ¡Seguí así!`;

  return (
    <Modal visible animationType="none" onRequestClose={dismiss} statusBarTranslucent transparent navigationBarTranslucent>
      <Animated.View style={[slSt.root, slideStyle]}>
        <ScrollView bounces={false} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom }}>

          {/* ── Hero ── */}
          <View style={slSt.hero}>
            <Image
              source={{ uri: getExerciseGif(exercise) || getExerciseImage(exercise) }}
              style={slSt.heroImg}
              resizeMode="contain"
            />
            <View style={slSt.heroBottomFade} pointerEvents="none" />

            {/* Top row */}
            <View style={[slSt.heroTop, { paddingTop: insets.top + 14 }]}>
              <TouchableOpacity style={slSt.circleBtn} onPress={dismiss} hitSlop={8}>
                <Ionicons name="close" size={18} color="#fff" />
              </TouchableOpacity>

              {groupMeta && (
                <View style={[slSt.badge, { borderColor: neon, backgroundColor: neon + '33' }]}>
                  <Ionicons name={groupMeta.icon} size={11} color={neon} />
                  <Text style={[slSt.badgeText, { color: neon }]}>
                    {groupMeta.label.toUpperCase()}
                  </Text>
                </View>
              )}

              <View style={{ width: 38 }} />
            </View>

            {/* Exercise name */}
            <View style={slSt.heroBottom}>
              <View style={slSt.accentRow}>
                <View style={[slSt.accentLine, { backgroundColor: neon }]} />
                <Text style={slSt.heroCategory}>
                  {groupMeta ? `${groupMeta.label.toUpperCase()} · TREN` : 'EJERCICIO'}
                </Text>
              </View>
              <Text style={slSt.heroTitle}>{exercise.nombre}</Text>
              {/* La observación del entrenador, bien a la vista (antes era
                  un texto gris chiquito que casi no se leía). */}
              {exercise.observaciones?.trim() ? (
                <View style={[slSt.nota, { borderLeftColor: neon, backgroundColor: neon + '26' }]}>
                  <View style={slSt.notaHead}>
                    <Ionicons name="chatbubble-ellipses" size={13} color={neon} />
                    <Text style={[slSt.notaLabel, { color: neon }]}>NOTA DEL ENTRENADOR</Text>
                  </View>
                  <Text style={slSt.notaTexto}>{exercise.observaciones.trim()}</Text>
                </View>
              ) : (
                <Text style={slSt.heroDesc}>Controlá la técnica en cada repetición</Text>
              )}
            </View>
          </View>

          {/* ── Stats row ── */}
          <View style={slSt.statsRow}>
            {[
              { icon: 'layers-outline',  label: 'Series',   val: totalSeries,              sub: 'Totales'  },
              { icon: 'refresh-outline', label: 'Reps',     val: exercise.repeticiones ?? 12, sub: 'Por serie' },
              { icon: 'time-outline',    label: 'Descanso', val: exercise.descanso ?? 90,  sub: 'Seg'      },
            ].map((s, i) => (
              <View key={s.label} style={[slSt.statCol, i > 0 && slSt.statBorder]}>
                <View style={slSt.statLabelRow}>
                  <Ionicons name={s.icon} size={13} color="#555" />
                  <Text style={slSt.statLabelTxt}>{s.label}</Text>
                </View>
                <View style={slSt.statValRow}>
                  <Text style={slSt.statVal}>{s.val}</Text>
                  <Text style={slSt.statSub}>{s.sub}</Text>
                </View>
              </View>
            ))}
          </View>

          {/* ── Registration card ── */}
          <View style={slSt.cardWrap}>
            <View style={slSt.card}>

              {/* Header */}
              <View style={slSt.cardHeader}>
                <Text style={slSt.cardTitle}>{completo ? 'SERIES DE HOY' : 'REGISTRAR SERIE'}</Text>
                <Text style={slSt.seriesCounter}>
                  <Text style={{ color: neon }}>{completo ? totalSeries : currentSeries}</Text>
                  {' / '}{totalSeries}
                </Text>
              </View>

              {/* Progreso: hechas en color, la que toca ahora más clarita */}
              <View style={slSt.progressRow}>
                {Array.from({ length: totalSeries }).map((_, i) => (
                  <View
                    key={i}
                    style={[
                      slSt.progressSeg,
                      i < hechas.length && { backgroundColor: neon },
                      i === hechas.length && !completo && { backgroundColor: neon + '55' },
                    ]}
                  />
                ))}
              </View>

              {/* Las series que ya hizo hoy, para que vea dónde quedó */}
              {hechas.length > 0 && (
                <View style={slSt.hechasLista}>
                  {hechas.map((h, i) => (
                    <View key={i} style={slSt.hechaFila}>
                      <Ionicons name="checkmark-circle" size={15} color={neon} />
                      <Text style={slSt.hechaTexto}>
                        {`Serie ${i + 1}: ${h.reps} reps${h.peso ? ` · ${h.peso} kg` : ''}`}
                      </Text>
                    </View>
                  ))}
                </View>
              )}

              {/* Controls: Peso + Reps */}
              <View style={slSt.controlsRow}>

                {/* Weight */}
                <View style={[slSt.control, { borderColor: neon + '30' }]}>
                  <Text style={slSt.controlLabel}>PESO</Text>
                  <View style={slSt.controlInner}>
                    <TouchableOpacity style={slSt.adjBtn} onPress={() => adjustWeight(-2.5)}>
                      <Ionicons name="remove" size={16} color="#ccc" />
                    </TouchableOpacity>
                    <View style={slSt.centerVal}>
                      <TextInput
                        style={slSt.controlInput}
                        value={weightInput}
                        onChangeText={handleWeightChange}
                        onBlur={handleWeightBlur}
                        keyboardType="decimal-pad"
                        returnKeyType="done"
                        placeholder="0"
                        placeholderTextColor="#555"
                        selectTextOnFocus
                      />
                      <Text style={slSt.controlUnit}>kg</Text>
                    </View>
                    <TouchableOpacity style={slSt.adjBtn} onPress={() => adjustWeight(2.5)}>
                      <Ionicons name="add" size={16} color="#ccc" />
                    </TouchableOpacity>
                  </View>
                  <Text style={slSt.controlHint}>Elegí tu carga</Text>
                </View>

                {/* Reps */}
                <View style={[slSt.control, { borderColor: 'rgba(255,255,255,0.06)' }]}>
                  <Text style={slSt.controlLabel}>REPETICIONES</Text>
                  <View style={slSt.controlInner}>
                    <TouchableOpacity style={slSt.adjBtn} onPress={() => adjustReps(-1)}>
                      <Ionicons name="remove" size={16} color="#ccc" />
                    </TouchableOpacity>
                    <View style={slSt.centerVal}>
                      <Text style={slSt.controlNum}>{reps}</Text>
                      <Text style={slSt.controlUnit}>reps</Text>
                    </View>
                    <TouchableOpacity style={slSt.adjBtn} onPress={() => adjustReps(1)}>
                      <Ionicons name="add" size={16} color="#ccc" />
                    </TouchableOpacity>
                  </View>
                  <Text style={slSt.controlHint}>Objetivo por serie</Text>
                </View>

              </View>

              {/* Guardar serie, o (ya completo) cerrar / empezar de nuevo */}
              {completo ? (
                <>
                  <TouchableOpacity
                    style={[slSt.saveBtn, { backgroundColor: neon }]}
                    onPress={dismiss}
                    activeOpacity={0.88}
                  >
                    <Ionicons name="checkmark-done" size={20} color="#000" />
                    <Text style={slSt.saveBtnText}>LISTO</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => { setReps(targetReps); onReiniciar?.(); }} style={slSt.reiniciarBtn} activeOpacity={0.7}>
                    <Ionicons name="refresh" size={14} color="#888" />
                    <Text style={slSt.reiniciarTexto}>Empezar de nuevo</Text>
                  </TouchableOpacity>
                </>
              ) : (
                <TouchableOpacity
                  style={[slSt.saveBtn, { backgroundColor: neon }]}
                  onPress={handleSaveSeries}
                  activeOpacity={0.88}
                >
                  <Ionicons name="checkmark" size={20} color="#000" />
                  <Text style={slSt.saveBtnText}>
                    {hechas.length + 1 < totalSeries ? 'GUARDAR SERIE' : 'FINALIZAR'}
                  </Text>
                </TouchableOpacity>
              )}

              <Text style={slSt.hintText}>{hintText}</Text>
            </View>
          </View>

        </ScrollView>
      </Animated.View>
    </Modal>
  );
}

const slSt = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0c0c0c' },

  // Hero
  hero:           { height: 290, position: 'relative', backgroundColor: '#fff', overflow: 'hidden' },
  heroImg:        { width: '100%', height: '100%' },
  heroBottomFade: {
    position: 'absolute', bottom: 0, left: 0, right: 0, height: 130,
    backgroundColor: 'rgba(12,12,12,0.72)',
  },
  heroTop: {
    position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10,
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 18,
  },
  circleBtn: {
    width: 38, height: 38, borderRadius: 19,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)',
  },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 12, paddingVertical: 6,
    borderRadius: 99, borderWidth: 1,
  },
  badgeText: { fontSize: 10, fontWeight: '900', letterSpacing: 1.4 },
  heroBottom: {
    position: 'absolute', bottom: 0, left: 0, right: 0, zIndex: 10,
    paddingHorizontal: 20, paddingBottom: 20,
  },
  accentRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 6 },
  accentLine: { width: 22, height: 3, borderRadius: 2 },
  heroCategory: { fontSize: 10, fontWeight: '700', color: 'rgba(255,255,255,0.45)', letterSpacing: 2 },
  heroTitle: { fontSize: 30, fontWeight: '900', color: '#fff', letterSpacing: -0.4, marginBottom: 5 },
  heroDesc:  { fontSize: 13, color: 'rgba(255,255,255,0.4)', fontWeight: '500' },
  nota: {
    marginTop: 6, paddingVertical: 10, paddingHorizontal: 12,
    borderRadius: 12, borderLeftWidth: 3,
  },
  notaHead:  { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 4 },
  notaLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
  notaTexto: { fontSize: 15, lineHeight: 21, color: '#fff', fontWeight: '600' },

  // Stats
  statsRow: {
    flexDirection: 'row',
    paddingHorizontal: 22, paddingVertical: 16,
    borderBottomWidth: 1, borderBottomColor: 'rgba(255,255,255,0.05)',
  },
  statCol:      { flex: 1 },
  statBorder:   { borderLeftWidth: 1, borderLeftColor: 'rgba(255,255,255,0.08)', paddingLeft: 14 },
  statLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginBottom: 4 },
  statLabelTxt: { fontSize: 10, fontWeight: '700', color: '#555', textTransform: 'uppercase', letterSpacing: 0.6 },
  statValRow:   { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  statVal:      { fontSize: 22, fontWeight: '700', color: '#fff' },
  statSub:      { fontSize: 10, fontWeight: '700', color: '#555', textTransform: 'uppercase' },

  // Card
  cardWrap: { padding: 14, paddingBottom: 48 },
  card: {
    backgroundColor: '#151515',
    borderRadius: 30,
    padding: 22,
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.05)',
  },
  cardHeader: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginBottom: 18,
  },
  cardTitle:     { fontSize: 10, fontWeight: '700', color: '#555', letterSpacing: 2 },
  seriesCounter: { fontSize: 10, fontWeight: '700', color: '#fff', letterSpacing: 2 },

  // Progress
  progressRow: { flexDirection: 'row', gap: 7, marginBottom: 24 },
  progressSeg: {
    flex: 1, height: 4, borderRadius: 99,
    backgroundColor: 'rgba(255,255,255,0.08)',
  },

  // Controls
  controlsRow: { flexDirection: 'row', gap: 10, marginBottom: 22 },
  control: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.45)',
    borderWidth: 1, borderRadius: 22,
    paddingVertical: 16, paddingHorizontal: 10,
    alignItems: 'center',
  },
  controlLabel: { fontSize: 9, fontWeight: '800', color: '#555', letterSpacing: 1.8, marginBottom: 12 },
  controlInner: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', width: '100%',
  },
  adjBtn: {
    width: 36, height: 36, borderRadius: 10,
    backgroundColor: 'rgba(255,255,255,0.06)',
    alignItems: 'center', justifyContent: 'center',
  },
  centerVal: { alignItems: 'center', flex: 1 },
  emptyLine: { width: 22, height: 3, borderRadius: 2, marginBottom: 5 },
  controlNum:  { fontSize: 28, fontWeight: '800', color: '#fff', lineHeight: 32 },
  controlInput: {
    fontSize: 28, fontWeight: '800', color: '#fff',
    textAlign: 'center', minWidth: 72, padding: 0,
    includeFontPadding: false,
  },
  controlUnit: { fontSize: 9, fontWeight: '700', color: '#555', marginTop: 3, letterSpacing: 0.6 },
  controlHint: { fontSize: 9, color: '#444', marginTop: 12, fontWeight: '500' },

  // Save
  saveBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 16, borderRadius: 18, marginBottom: 14,
  },
  saveBtnText: { fontSize: 14, fontWeight: '900', color: '#000', letterSpacing: 0.8 },
  hintText:    { fontSize: 11, color: '#444', textAlign: 'center', fontWeight: '500' },
  hechasLista: { gap: 6, marginBottom: 14 },
  hechaFila:   { flexDirection: 'row', alignItems: 'center', gap: 8 },
  hechaTexto:  { fontSize: 13, color: '#ccc', fontWeight: '600', fontVariant: ['tabular-nums'] },
  reiniciarBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 10, marginTop: 4 },
  reiniciarTexto: { fontSize: 12, color: '#888', fontWeight: '600' },
});

// ── ExerciseVideoModal ────────────────────────────────────────────────────────
function ExerciseVideoModal({ exercise, groupMeta, onClose, colors, origen }) {
  // Si el ejercicio tiene video de técnica, se abre ese (ventana con la app atrás);
  // si no, o si el video no carga, el GIF de siempre.
  const video = getExerciseVideo(exercise);
  const [videoFallo, setVideoFallo] = useState(false);
  if (video && !videoFallo) {
    return <VideoTecnica uri={video} titulo={exercise.nombre} onClose={onClose} onError={() => setVideoFallo(true)} origen={origen} colorBoton={colors.primary} />;
  }
  return <ExerciseGifModal exercise={exercise} groupMeta={groupMeta} onClose={onClose} colors={colors} origen={videoFallo ? null : origen} colorBoton={colors.primary + '33'} />;
}

// Ventana del GIF ("Ver Técnica" sin video): centrada, casi del ancho de la
// pantalla y con el GIF grande, con la app atrás oscurecida. Sale del botón
// expandiéndose (VentanaExpandible). Tocar afuera o la X la cierra.
function ExerciseGifModal({ exercise, groupMeta, onClose, colors, origen, colorBoton }) {
  const anchoVentana = Math.min(Dimensions.get('window').width * 0.92, 480);

  return (
    <VentanaExpandible
      origen={origen}
      ancho={anchoVentana}
      colorBoton={colorBoton}
      fondoVentana={colors.surfaceContainer}
      radio={26}
      onCerrada={onClose}
    >
      {(cerrar) => (
        <View style={{ backgroundColor: colors.surfaceContainer }}>
          {/* GIF grande, cuadrado, sobre blanco (los GIF tienen fondo blanco) */}
          <View style={[vmSt.imageWrap, { height: anchoVentana }]}>
            {/* Zoom con dos dedos, como una foto de Instagram */}
            <ZoomPellizco style={StyleSheet.absoluteFill}>
              <Image
                source={{ uri: getExerciseGif(exercise) || getExerciseImage(exercise) }}
                style={vmSt.vmImage}
                resizeMode="contain"
              />
            </ZoomPellizco>
            {groupMeta && (
              <View style={[vmSt.groupBadge, { backgroundColor: colors.primary }]}>
                <Ionicons name={groupMeta.icon} size={11} color={colors.textInverse} />
                <Text style={[vmSt.groupBadgeText, { color: colors.textInverse }]}>
                  {groupMeta.label}
                </Text>
              </View>
            )}
            <TouchableOpacity style={vmSt.closeBtn} onPress={cerrar} hitSlop={12}>
              <Ionicons name="close" size={20} color="#fff" />
            </TouchableOpacity>
          </View>

          {/* Nombre y datos */}
          <View style={vmSt.body}>
            <Text style={[vmSt.exerciseName, { color: colors.text }]} numberOfLines={2}>
              {exercise.nombre}
            </Text>
            <Text style={[vmSt.exerciseMeta, { color: colors.textSecondary }]}>
              {exercise.series} series · {exercise.repeticiones} reps
              {exercise.carga ? ` · ${exercise.carga} kg` : ''}
              {exercise.observaciones ? `  —  ${exercise.observaciones}` : ''}
            </Text>
          </View>
        </View>
      )}
    </VentanaExpandible>
  );
}

const vmSt = StyleSheet.create({
  imageWrap: { backgroundColor: '#fff', overflow: 'hidden' },
  vmImage:   { width: '100%', height: '100%' },
  groupBadge: {
    position: 'absolute', top: 14, left: 14,
    flexDirection: 'row', alignItems: 'center', gap: 5,
    paddingHorizontal: 10, paddingVertical: 5, borderRadius: 99,
  },
  groupBadgeText: { fontSize: 10, fontWeight: '800', letterSpacing: 0.3 },
  closeBtn: {
    position: 'absolute', top: 12, right: 12, width: 34, height: 34, borderRadius: 17,
    alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.45)',
  },
  body: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 20, gap: 14 },
  exerciseName: { fontSize: 22, fontWeight: '900', letterSpacing: -0.4 },
  exerciseMeta: { fontSize: 13, fontWeight: '600', lineHeight: 18, marginTop: -4 },
});

// ── Styles ────────────────────────────────────────────────────────────────────
function makeStyles(colors) {
  return StyleSheet.create({
    container:   { flex: 1, backgroundColor: colors.background },
    loadingWrap: { flex: 1, alignItems: 'center', justifyContent: 'center' },

    // Header
    header: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
      paddingHorizontal: spacing.lg, paddingTop: spacing.md, paddingBottom: 10,
    },
    headerLeft:  { flex: 1 },
    volverBtn:   { marginLeft: -8, marginRight: 4, padding: 2 },
    headerTitle: { fontSize: 26, fontWeight: '900', color: colors.text, letterSpacing: -0.7 },
    headerSub:   { fontSize: typography.sizes.xs, color: colors.primary, fontWeight: '700', letterSpacing: 0.2, marginTop: 1 },
    avatar: {
      width: 40, height: 40, borderRadius: 20,
      backgroundColor: colors.primaryDim12, borderWidth: 2, borderColor: colors.primary,
      alignItems: 'center', justifyContent: 'center', overflow: 'hidden',
    },
    avatarImg:  { width: 40, height: 40, borderRadius: 20 },
    avatarText: { fontSize: 14, fontWeight: '900', color: colors.primary },

    // Scroll
    scroll:        { flex: 1 },
    scrollContent: { paddingHorizontal: spacing.lg },

    // Day tabs
    dayTabsScroll: { marginHorizontal: -spacing.lg, marginBottom: 16 },
    dayTabs:       { paddingHorizontal: spacing.lg, paddingVertical: 6, flexDirection: 'row', gap: 8 },
    // El fondo lo pone dayTabFondo (degradé si está elegido).
    dayTab: { borderRadius: radius.full },
    // Brillo del día elegido: en iOS con sombra de color; en Android la
    // elevation sin fondo propio dibujaba un rectángulo oscuro.
    dayTabActive: {
      shadowOpacity: 0.55, shadowRadius: 10, shadowOffset: { width: 0, height: 2 },
    },
    dayTabFondo: { paddingHorizontal: 20, paddingVertical: 9, borderRadius: 999, alignItems: 'center' },
    dayTabText:   { fontSize: 13, fontWeight: '700', color: colors.textSecondary },

    // Day section
    daySection:   { marginBottom: 18 },
    resumenCard:  { borderRadius: 18, borderWidth: 1, padding: 16, marginBottom: 18 },
    resumenMusculos: { borderTopWidth: 1, marginTop: 6, paddingTop: 10 },
    exCard: {
      borderRadius: 18, borderWidth: 1, overflow: 'hidden', marginBottom: 16,
      shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 8 }, elevation: 3,
    },
    exArriba:    { paddingTop: 12, paddingHorizontal: 14, paddingBottom: 10 },
    exTagFila:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
    exTag:       { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 9, paddingVertical: 4, borderRadius: 7, borderWidth: 1 },
    exTagText:   { fontSize: 10, fontWeight: '900', letterSpacing: 0.8 },
    exNumero:    { fontSize: 11, fontWeight: '700', color: colors.textTertiary, fontVariant: ['tabular-nums'] },
    exNumFila:   { flexDirection: 'row', alignItems: 'center', gap: 8 },
    exHechas:    { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 7, paddingVertical: 2, borderRadius: 999, borderWidth: 1 },
    exHechasText: { fontSize: 11, fontWeight: '800', fontVariant: ['tabular-nums'] },
    exImagen:    { height: 170, borderRadius: 13, overflow: 'hidden', borderWidth: 1, backgroundColor: '#fff' },
    exNombreFila: { position: 'absolute', left: 12, right: 12, bottom: 10, flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 },
    exNombre:    { flex: 1, fontSize: 17, fontWeight: '800', color: colors.text },
    exEquipo:    { paddingHorizontal: 8, paddingVertical: 3, borderRadius: 6, borderWidth: 1, maxWidth: '45%' },
    exEquipoText: { fontSize: 11, fontWeight: '700' },
    exGrilla:    { flexDirection: 'row', borderTopWidth: 1, borderBottomWidth: 1, paddingVertical: 12 },
    exCelda:     { flex: 1, alignItems: 'center', borderRightWidth: 1 },
    exPie:       { padding: 10 },
    exPieFila:   { flexDirection: 'row', gap: 8 },
    exHechoBtn:  { paddingHorizontal: 16 },
    ssCartel:    { flexDirection: 'row', alignSelf: 'flex-start', alignItems: 'center', gap: 5, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 999, borderWidth: 1, marginBottom: 8 },
    ssCartelTexto: { fontSize: 11, fontWeight: '900', letterSpacing: 1 },
    ssConector:  { height: 30, flexDirection: 'row', alignItems: 'center', paddingLeft: 22 },
    ssLinea:     { position: 'absolute', left: 22, top: 0, bottom: 0, width: 4, borderRadius: 2 },
    ssConectorTexto: { marginLeft: 16, fontSize: 11, fontWeight: '800', letterSpacing: 0.5 },
    completa:    { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14, borderRadius: 16, borderWidth: 1.5, marginBottom: 16 },
    completaTitulo: { fontSize: 16, fontWeight: '900' },
    completaSub: { fontSize: 12, marginTop: 2 },
    exNota:      { marginTop: 10, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 12, borderLeftWidth: 3 },
    exNotaHead:  { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
    exNotaLabel: { fontSize: 10, fontWeight: '800', letterSpacing: 1.5 },
    exNotaTexto: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
    exTecnica:   { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, paddingVertical: 11, borderRadius: 13, borderWidth: 1 },
    dayTitle:     { fontSize: 23, fontWeight: '900', color: colors.text, letterSpacing: -0.5, marginBottom: 8 },
    dayMetaRow:   { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 6 },
    metaItem:     { flexDirection: 'row', alignItems: 'center', gap: 4 },
    metaText:     { fontSize: 12, color: colors.textTertiary, fontWeight: '600' },
    metaDot:      { width: 3, height: 3, borderRadius: 1.5, backgroundColor: colors.textTertiary, opacity: 0.4 },
    muscleGroups: { fontSize: 11, fontWeight: '700', letterSpacing: 0.4 },

    // Empty
    emptyDay:     { alignItems: 'center', paddingVertical: 48, gap: 10 },
    emptyDayText: { fontSize: typography.sizes.base, color: colors.textTertiary, fontWeight: '600' },
    emptyWrap:    { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 40, gap: 16 },
    emptyIconWrap: {
      width: 80, height: 80, borderRadius: 40,
      alignItems: 'center', justifyContent: 'center', marginBottom: 8,
    },
    emptyTitle: { fontSize: 22, fontWeight: '900', color: colors.text, textAlign: 'center' },
    emptySub:   { fontSize: typography.sizes.base, color: colors.textSecondary, textAlign: 'center', lineHeight: 22 },
    armarBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      paddingHorizontal: spacing.xl, paddingVertical: spacing.md,
      borderRadius: radius.full, marginTop: spacing.lg,
    },
    armarBtnText: { fontSize: typography.sizes.base, fontWeight: '800' },
    gymBtn: {
      flexDirection: 'row', alignItems: 'center', gap: 6,
      paddingHorizontal: spacing.xl, paddingVertical: spacing.md,
      borderRadius: radius.full, borderWidth: 1, marginTop: spacing.md,
    },
    // Pastilla "Rutinas": secundaria al lado de Editar (borde y fondo suave).
    rutinasGymBtn: {
      height: 40, borderRadius: 20, borderWidth: 1, marginRight: 8,
      flexDirection: 'row', alignItems: 'center', gap: 6,
      paddingLeft: 6, paddingRight: 12,
    },
    rutinasGymIcono: {
      width: 26, height: 26, borderRadius: 13,
      alignItems: 'center', justifyContent: 'center',
    },
    rutinasGymText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.2 },
    // Pastilla de la misma altura que el avatar: degradé del color de acento,
    // lápiz en un círculo claro y brillo.
    editarBtn: {
      height: 40, borderRadius: 20, marginRight: 10,
      shadowOpacity: 0.55, shadowRadius: 10, shadowOffset: { width: 0, height: 3 },
      elevation: 6,
    },
    editarBtnFondo: {
      flex: 1, flexDirection: 'row', alignItems: 'center', gap: 7,
      paddingLeft: 5, paddingRight: 15, borderRadius: 20,
      borderWidth: 1, borderColor: 'rgba(255,255,255,0.18)',
    },
    editarIcono: {
      width: 28, height: 28, borderRadius: 14,
      backgroundColor: 'rgba(255,255,255,0.92)',
      alignItems: 'center', justifyContent: 'center',
    },
    editarBtnText: { fontSize: 14, fontWeight: '800', letterSpacing: 0.3 },

    // Hero card — outer has shadow, inner clips
    heroOuter: {
      borderRadius: radius.xl + 2,
      marginBottom: 12,
      shadowColor: '#000',
      shadowOpacity: 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 6 },
      elevation: 6,
      backgroundColor: colors.surfaceContainer,
    },
    heroInner: {
      borderRadius: radius.xl,
      overflow: 'hidden',
      borderWidth: 1,
    },
    heroImageWrap: { height: 130, backgroundColor: '#fff', overflow: 'hidden' },
    heroImage: { width: '100%', height: '100%' },
    heroImageBottomFade: {
      position: 'absolute', bottom: 0, left: 0, right: 0, height: 60,
      backgroundColor: 'rgba(0,0,0,0.55)',
    },
    heroBadge: {
      position: 'absolute', top: 10, left: 10,
      flexDirection: 'row', alignItems: 'center', gap: 4,
      paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.full,
    },
    heroBadgeText: { fontSize: 8, fontWeight: '900', letterSpacing: 1.2 },
    heroTitleWrap: { position: 'absolute', bottom: 0, left: 0, right: 0, padding: 10 },
    heroName: {
      fontSize: 17, fontWeight: '900', color: '#fff', letterSpacing: -0.2,
      textShadowColor: 'rgba(0,0,0,0.9)', textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 6,
    },

    // Stats
    statsGrid: { flexDirection: 'row', borderTopWidth: 1 },
    statCell: {
      flex: 1, alignItems: 'center', justifyContent: 'center',
      paddingVertical: 10, borderRightWidth: 1,
    },
    statLabel: {
      fontSize: 7, fontWeight: '700', color: colors.textTertiary,
      textTransform: 'uppercase', letterSpacing: 0.8, marginBottom: 3,
    },
    statValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 2 },
    statValue:    { fontSize: 17, fontWeight: '900', letterSpacing: -0.5 },
    statUnit:     { fontSize: 9, color: colors.textTertiary, fontWeight: '700' },

    // Ver Ejercicio (inside card)
    cardVideoBtn: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
      paddingVertical: 11, borderTopWidth: 1,
    },
    cardVideoBtnText: { fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
  });
}