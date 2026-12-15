import React, { useState, useCallback, useMemo, useEffect, useRef } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Dimensions,
  Modal,
  Pressable,
  ActivityIndicator,
  Image,
  TextInput,
  Alert,
  LayoutAnimation,
  UIManager,
  Platform,
} from 'react-native';
import { useEspacioBarra } from '../navigation/PremiumTabBar';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  Easing,
  runOnJS,
  interpolate,
  Extrapolation,
  FadeIn,
} from 'react-native-reanimated';
import useEntradaPantalla from '../hooks/useEntradaPantalla';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import PantallaSegura from '../components/ui/PantallaSegura';
import { useFocusEffect, useScrollToTop } from '@react-navigation/native';
import { Ionicons } from '@expo/vector-icons';
import { typography, spacing, radius } from '../theme';
import { useTheme } from '../context/ThemeContext';
import ProgressRing from '../components/ui/ProgressRing';
import useAuth from '../hooks/useAuth';
import useUserProfile from '../hooks/useUserProfile';
import { updateUserProfile, addWeightEntry, deleteWeightEntry, fetchWeeklyStepHistory, fetchWeeklyGymHistory } from '../services/userService';
import { calcCalories, calcGymCalories, localDateString } from '../services/stepService';
import { subscribeToBodyWeightHistory } from '../services/progressService';
import { getSocioByDni } from '../services/gymService';
import { vincularDni, desvincularDni } from '../services/perfilPrivadoService';
import { awardXPAndCoins } from '../services/gamificationService';
import { probarSaludoDeCumple } from '../services/cumpleService';
import useAccesoGym, { esSoloPodometro } from '../hooks/useAccesoGym';
import TrofeosCard from '../components/ui/TrofeosCard';
import { deleteField } from 'firebase/firestore';
import { useStepContext } from '../context/StepContext';
import { rachaVisible } from '../utils/rachaVisible';
import { useGymEvents } from '../context/GymEventsContext';

const DAY_ABBR = ['DOM', 'LUN', 'MAR', 'MIÉ', 'JUE', 'VIE', 'SÁB'];

const { width } = Dimensions.get('window');
const BAR_MAX_HEIGHT = 80;
const DRAWER_WIDTH = Math.min(width * 0.78, 300);

const OBJETIVO_LABEL = {
  bajar_grasa:   'Bajar grasa',
  ganar_musculo: 'Ganar músculo',
  mantener:      'Mantener',
  hipertrofia:   'Hipertrofia',
  perdida_peso:  'Pérdida de peso',
  fuerza:        'Fuerza',
  resistencia:   'Resistencia',
  mantenimiento: 'Mantenimiento',
};

const NIVEL_LABEL = {
  principiante: 'Principiante',
  intermedio:   'Intermedio',
  avanzado:     'Avanzado',
};

function calcCalorias(pesoKg, alturaCm, edadAnios, stepsHoy, gymMinutos, sexo) {
  const kg   = pesoKg    > 0 ? pesoKg    : 70;
  const edad = edadAnios > 0 ? edadAnios : 30;
  const gym  = gymMinutos > 0 ? gymMinutos : 0;
  // Calorías por caminar y por gym: misma fórmula (stepService) que usa el Home,
  // para que ambas pantallas muestren siempre el mismo número.
  const { total: calPasos } = calcCalories(stepsHoy, kg, alturaCm, edad, sexo);
  const calGym = calcGymCalories(kg, gym, edad);
  return { calPasos, calGym, total: calPasos + calGym };
}

function calcEdad(fechaNacimiento) {
  if (!fechaNacimiento) return null;
  const parts = fechaNacimiento.split('/');
  if (parts.length !== 3) return null;
  const [dia, mes, anio] = parts.map(Number);
  if (!dia || !mes || !anio || anio < 1900) return null;
  const hoy = new Date();
  let edad = hoy.getFullYear() - anio;
  if (hoy.getMonth() + 1 < mes || (hoy.getMonth() + 1 === mes && hoy.getDate() < dia)) edad--;
  return edad > 0 ? edad : null;
}

export default function PerfilScreen({ navigation }) {
  // Espacio al final para que la barra flotante no tape lo último.
  const espacioBarra = useEspacioBarra();
  const { theme: { colors } } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const { user: authUser, isTester } = useAuth();
  const { profile, loading } = useUserProfile();
  // Los que no son socios del gym no ven quién está en el gym (ver useAccesoGym).
  const soloPodometro = esSoloPodometro(useAccesoGym().estado);
  const { steps: liveSteps, goal: goalPerfil = 10000 } = useStepContext() ?? { steps: 0 };
  const { isAtGym, showCumple, probarMeta } = useGymEvents();
  const [activeTab, setActiveTab]     = useState('peso');
  const [drawerOpen, setDrawerOpen]   = useState(false);
  const [editVisible, setEditVisible] = useState(false);
  const [photoPreview, setPhotoPreview] = useState(false);
  const scrollRef       = React.useRef(null);
  const scrollOffsetRef = React.useRef(0);
  // Tocar la pestaña estando ya en ella sube arriba de todo.
  useScrollToTop(scrollRef);
  const slideAnim    = useSharedValue(DRAWER_WIDTH);
  const fadeAnim     = useSharedValue(0);
  // Entrada al cambiar de pestaña (arranca visible: ver useEntradaPantalla).
  const screenStyle = useEntradaPantalla();

  // Datos reales del perfil
  const nombre   = profile?.nombre   ?? '';
  const apellido = profile?.apellido ?? '';
  const initials = ((nombre[0] ?? '') + (apellido[0] ?? '')).toUpperCase() || '?';
  const photoUri = profile?.photoBase64
    ? `data:image/jpeg;base64,${profile.photoBase64}`
    : null;

  const nivelJuego  = profile?.nivelJuego ?? 1;
  const xp          = profile?.xp         ?? 0;
  const xpRequired  = nivelJuego * 1000;
  const xpPercent   = xpRequired > 0 ? Math.min(Math.round((xp / xpRequired) * 100), 100) : 0;
  // Con el día de hoy contado apenas se llega a la meta (ver rachaVisible).
  const { racha } = rachaVisible(profile, liveSteps >= goalPerfil);

  const edad  = calcEdad(profile?.fechaNacimiento);

  // ── Navegación histórica (misma lógica y misma fuente de datos que Home) ──────
  // dayOffset: 0=hoy, -1=ayer, …, -6 → los mismos 7 días que ya guarda la app
  // (stepsHistory en Firestore, vía fetchWeeklyStepHistory — no se crea storage nuevo).
  const [dayOffset, setDayOffset]   = useState(0);
  const [historyMap, setHistoryMap] = useState({});
  const [gymHistoryMap, setGymHistoryMap] = useState({});

  useFocusEffect(useCallback(() => {
    if (!authUser?.uid) return;
    fetchWeeklyStepHistory(authUser.uid).then(setHistoryMap).catch(() => {});
    fetchWeeklyGymHistory(authUser.uid).then(setGymHistoryMap).catch(() => {});
  }, [authUser?.uid]));

  const getOffsetDate = (offset) => {
    const d = new Date();
    d.setDate(d.getDate() + offset);
    return d;
  };

  const isHistoryMode  = dayOffset < 0;
  const selectedDate   = getOffsetDate(dayOffset);
  const selectedDateKey = localDateString(selectedDate); // local, no UTC
  // Fecha de "hoy" en LOCAL (no UTC) — es el mismo cálculo que ya usaba esta
  // pantalla para comparar contra gymTodayDate. Se mantiene aparte de
  // selectedDateKey (que es la misma clave UTC-based que ya usa Home para
  // buscar en historyMap) para no alterar el comportamiento actual de "hoy".
  const todayKeyLocal = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  })();

  const dayLabel = dayOffset === 0 ? 'kcal hoy'
    : dayOffset === -1 ? 'kcal ayer'
    : `kcal ${DAY_ABBR[selectedDate.getDay()]}`;

  const { caloriasData, gymMinSelected, stepsSelected } = useMemo(() => {
    // Pasos: hoy usa el valor en tiempo real del sensor (igual que siempre);
    // días anteriores usan el mismo historial de 7 días que ya consulta Home.
    const steps = dayOffset === 0
      ? Math.max(liveSteps ?? 0, profile?.stepsToday ?? 0)
      : (historyMap[selectedDateKey] ?? 0);

    // Gym: hoy usa exactamente la misma lógica que ya existía (gymTodayDate/
    // gymTodayMinutes, el valor "en vivo" del perfil — sin depender del historial
    // recién agregado, para no cambiar el comportamiento actual). Días anteriores
    // usan gymHistory, el historial diario por fecha (misma fuente que a partir
    // de ahora escribe cada checkout real, más el backfill de la última sesión).
    const minSelected = dayOffset === 0
      ? (profile?.gymTodayDate === todayKeyLocal && !isAtGym && (profile?.gymTodayMinutes ?? 0) > 0
          ? profile.gymTodayMinutes
          : 0)
      : (gymHistoryMap[selectedDateKey] ?? 0);

    return {
      caloriasData: calcCalorias(profile?.peso ?? 70, profile?.altura ?? 170, edad ?? 30, steps, minSelected, profile?.sexo),
      gymMinSelected: minSelected,
      stepsSelected: steps,
    };
  }, [
    dayOffset, historyMap, gymHistoryMap, selectedDateKey, todayKeyLocal,
    profile?.peso, profile?.altura, profile?.stepsToday, profile?.gymTodayDate, profile?.gymTodayMinutes,
    isAtGym, liveSteps, edad, profile?.sexo,
  ]);

  // ── Swipe (mismo patrón que Home: RNGH sobre un shared value, sin tocar el ScrollView) ──
  const calTranslateX   = useSharedValue(0);
  const dayOffsetShared = useSharedValue(0);

  // Dos toques rápidos y día nuevo recién dibujado al entrar: igual que en
  // HomeScreen (doNavigate), ver la explicación ahí.
  const saliendo = useSharedValue(false);
  const dayOffsetRef = useRef(0);
  useEffect(() => {
    dayOffsetRef.current = dayOffset;
    if (!saliendo.value) { dayOffsetShared.value = dayOffset; return; }
    if (dayOffsetShared.value !== dayOffset) { setDayOffset(dayOffsetShared.value); return; }
    calTranslateX.value = withSpring(0, { damping: 35, stiffness: 400 });
    saliendo.value = false;
  }, [dayOffset]);

  const terminarSalida = useCallback((destino) => {
    if (destino === dayOffsetRef.current) {
      dayOffsetShared.value = destino;
      calTranslateX.value = withSpring(0, { damping: 35, stiffness: 400 });
      saliendo.value = false;
      return;
    }
    setDayOffset(destino);
  }, [calTranslateX, dayOffsetShared, saliendo]);

  const navigateCalDay = useCallback((dir) => {
    const cur  = dayOffsetShared.value;
    const next = Math.max(-6, Math.min(0, cur + dir));
    if (next === cur) {
      if (!saliendo.value) calTranslateX.value = withSpring(0, { damping: 35, stiffness: 400 });
      return;
    }
    dayOffsetShared.value = next;
    if (saliendo.value) return;
    saliendo.value = true;
    const exitSide = dir < 0 ? 150 : -150;
    calTranslateX.value = withTiming(exitSide, { duration: 150 }, (terminada) => {
      'worklet';
      if (!terminada) return;
      calTranslateX.value = -exitSide; // del otro lado, invisible
      runOnJS(terminarSalida)(dayOffsetShared.value);
    });
  }, [calTranslateX, dayOffsetShared, saliendo, terminarSalida]);

  const calCardStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: calTranslateX.value }],
    opacity: interpolate(Math.abs(calTranslateX.value), [0, 100, 145], [1, 0.25, 0], Extrapolation.CLAMP),
  }));

  const calPanGesture = useMemo(() => Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-20, 20])
    .onUpdate((e) => {
      'worklet';
      let dx = e.translationX;
      if (dx > 0 && dayOffsetShared.value <= -6) dx *= 0.1;
      if (dx < 0 && dayOffsetShared.value >= 0)  dx *= 0.1;
      calTranslateX.value = dx * 0.7;
    })
    .onEnd((e) => {
      'worklet';
      const cur = dayOffsetShared.value;
      if      (e.translationX >  40 && cur > -6) runOnJS(navigateCalDay)(-1);
      else if (e.translationX < -40 && cur <  0) runOnJS(navigateCalDay)(1);
      else calTranslateX.value = withSpring(0, { damping: 35, stiffness: 400 });
    }),
  [navigateCalDay, dayOffsetShared, calTranslateX]);

  const sexo  = profile?.sexo
    ? (profile.sexo === 'masculino' ? 'Masc.' : 'Fem.')
    : '--';
  const peso   = profile?.peso   ? `${profile.peso}kg`   : '--';
  const altura = profile?.altura ? `${profile.altura}cm` : '--';

  const objetivoLabel = OBJETIVO_LABEL[profile?.objetivo] ?? profile?.objetivo ?? '--';
  const nivelLabel    = NIVEL_LABEL[profile?.nivelFitness] ?? profile?.nivelFitness ?? '';
  const goalLine      = [objetivoLabel, nivelLabel].filter(Boolean).join(' · ');

  async function handlePhotoTap() {
    Alert.alert('Foto de perfil', '¿Qué querés hacer?', [
      {
        text: 'Elegir de la galería',
        onPress: async () => {
          const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
          if (status !== 'granted') { Alert.alert('Permisos', 'Se necesitan permisos para acceder a la galería.'); return; }
          const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ImagePicker.MediaTypeOptions.Images, allowsEditing: true, aspect: [1, 1], quality: 0.3, base64: true });
          if (!result.canceled && result.assets?.[0]?.base64 && authUser?.uid) {
            await updateUserProfile(authUser.uid, { photoBase64: result.assets[0].base64 });
          }
        },
      },
      {
        text: 'Sacar una foto',
        onPress: async () => {
          const { status } = await ImagePicker.requestCameraPermissionsAsync();
          if (status !== 'granted') { Alert.alert('Permisos', 'Se necesitan permisos para usar la cámara.'); return; }
          const result = await ImagePicker.launchCameraAsync({ allowsEditing: true, aspect: [1, 1], quality: 0.3, base64: true });
          if (!result.canceled && result.assets?.[0]?.base64 && authUser?.uid) {
            await updateUserProfile(authUser.uid, { photoBase64: result.assets[0].base64 });
          }
        },
      },
      { text: 'Cancelar', style: 'cancel' },
    ]);
  }

  const openDrawer = useCallback(() => {
    setDrawerOpen(true);
    slideAnim.value = withSpring(0, { damping: 26, stiffness: 300, mass: 0.6 });
    fadeAnim.value  = withTiming(1, { duration: 200 });
  }, [slideAnim, fadeAnim]);

  const closeDrawer = useCallback((cb) => {
    const onFinish = () => {
      setDrawerOpen(false);
      cb?.();
    };
    slideAnim.value = withTiming(DRAWER_WIDTH, { duration: 200, easing: Easing.in(Easing.cubic) });
    fadeAnim.value  = withTiming(0, { duration: 180 }, (finished) => {
      'worklet';
      if (finished) runOnJS(onFinish)();
    });
  }, [slideAnim, fadeAnim]);

  return (
    <Animated.View style={screenStyle}>
    <PantallaSegura style={styles.container}>
      {/* ── Drawer lateral ── */}
      <SideDrawer
        visible={drawerOpen}
        slideAnim={slideAnim}
        fadeAnim={fadeAnim}
        onClose={closeDrawer}
        onMedidas={() => navigation.navigate('BodyMeasurements')}
        onAspecto={() => navigation.navigate('Aspecto')}
        onGym={soloPodometro ? null : () => navigation.navigate('Gym')}
        onSettings={() => navigation.navigate('Settings')}
        onActividad={isTester ? () => navigation.navigate('Actividad') : null}
        photoUri={photoUri}
        nombre={nombre}
        apellido={apellido}
        initials={initials}
      />

      {/* ── Modal foto en grande ── */}
      <Modal visible={photoPreview} transparent animationType="fade" onRequestClose={() => setPhotoPreview(false)} statusBarTranslucent navigationBarTranslucent>
        <TouchableOpacity
          style={{ flex: 1, backgroundColor: '#000000CC', alignItems: 'center', justifyContent: 'center' }}
          activeOpacity={1}
          onPress={() => setPhotoPreview(false)}
        >
          {photoUri && (
            <Image
              source={{ uri: photoUri }}
              style={{ width: 300, height: 300, borderRadius: 16 }}
              resizeMode="cover"
            />
          )}
        </TouchableOpacity>
      </Modal>

      {/* ── Modal editar medidas ── */}
      <EditMedidasModal
        visible={editVisible}
        onClose={() => setEditVisible(false)}
        uid={authUser?.uid}
        initialPeso={profile?.peso ?? ''}
        initialAltura={profile?.altura ?? ''}
        fechaNacimiento={profile?.fechaNacimiento}
        edad={edad}
      />

      <ScrollView
        ref={scrollRef}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[styles.scroll, { paddingBottom: espacioBarra }]}
        onScroll={(e) => { scrollOffsetRef.current = e.nativeEvent.contentOffset.y; }}
        scrollEventThrottle={100}
      >
        {/* ── Header ── */}
        <View style={styles.header}>
          <Text style={styles.headerTitle}>Mi Perfil</Text>
          <TouchableOpacity style={styles.menuBtn} onPress={openDrawer} activeOpacity={0.7}>
            <Ionicons name="menu" size={22} color={colors.text} />
          </TouchableOpacity>
        </View>

        {/* ── Avatar + info básica ── */}
        <View style={styles.profileCard}>
          <View style={styles.avatarBox}>
            <TouchableOpacity
              style={styles.avatarCircle}
              onPress={handlePhotoTap}
              onLongPress={() => {
                if (!photoUri) return;
                Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
                setPhotoPreview(true);
              }}
              delayLongPress={300}
              activeOpacity={0.8}
            >
              {photoUri ? (
                <ProfilePhoto uri={photoUri} />
              ) : (
                <Text style={styles.avatarInitials}>{initials}</Text>
              )}
              <View style={styles.avatarCameraOverlay}>
                <Ionicons name="camera" size={14} color="#fff" />
              </View>
            </TouchableOpacity>
            <View style={styles.levelBadge}>
              <Text style={styles.levelBadgeText}>{nivelJuego}</Text>
            </View>
          </View>

          <Text style={styles.profileName}>
            {nombre} {apellido}
          </Text>
          {!!goalLine && <Text style={styles.profileGoal}>{goalLine}</Text>}

          {/* XP Bar */}
          <View style={styles.xpSection}>
            <View style={styles.xpHeader}>
              <Text style={styles.xpLabel}>Nivel {nivelJuego}</Text>
              <Text style={styles.xpValue}>
                {xp.toLocaleString('es-AR')} / {xpRequired.toLocaleString('es-AR')} XP
              </Text>
              <Text style={styles.xpLabel}>Nivel {nivelJuego + 1}</Text>
            </View>
            <View style={styles.xpTrack}>
              <View style={[styles.xpFill, { width: `${xpPercent}%` }]} />
            </View>
          </View>

          {/* ── TEMP TEST — solo cuenta dev ── */}
          {isTester && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', gap: 8, alignSelf: 'center', marginBottom: 8 }}>
              <TouchableOpacity
                onPress={async () => {
                  if (!authUser?.uid || !profile) return;
                  const existing = await AsyncStorage.getItem('tester_xp_snap');
                  if (!existing) await AsyncStorage.setItem('tester_xp_snap', JSON.stringify({
                    xp: profile.xp ?? 0,
                    xpTotal: profile.xpTotal ?? 0,
                        xpExtra: profile.xpExtra ?? 0,
                    nivelJuego: profile.nivelJuego ?? 1,
                    gymVisitCount: profile.gymVisitCount ?? 0,
                    logros: profile.logros ?? {},
                  }));
                  await awardXPAndCoins(authUser.uid, 400, { extra: true });
                }}
                style={{ backgroundColor: '#7C3AED', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>🧪 +400 XP</Text>
              </TouchableOpacity>
              <TouchableOpacity
                onPress={async () => {
                  if (!authUser?.uid) return;
                  const raw = await AsyncStorage.getItem('tester_xp_snap');
                  if (raw) {
                    await updateUserProfile(authUser.uid, { ...JSON.parse(raw), sinAutoReparar: deleteField() });
                  } else {
                    await updateUserProfile(authUser.uid, { nivelJuego: 1, xp: 0, xpTotal: 0, xpExtra: 0, gymVisitCount: 0, logros: {}, logrosCompletados: [], sinAutoReparar: true });
                  }
                }}
                style={{ backgroundColor: '#DC2626', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>🔄 Restaurar</Text>
              </TouchableOpacity>
              {/* El saludo y el festejo de cumpleaños, sin esperar al día. */}
              <TouchableOpacity
                onPress={() => {
                  probarSaludoDeCumple(profile?.nombre).catch(() => {});
                  showCumple();
                }}
                style={{ backgroundColor: '#DB2777', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>🎂 Cumple</Text>
              </TouchableOpacity>
              {/* El festejo de la meta de pasos en Inicio: dorado 30 s y vuelve a la normalidad. */}
              <TouchableOpacity
                onPress={() => {
                  probarMeta();
                  navigation.navigate('Inicio');
                }}
                style={{ backgroundColor: '#B8860B', borderRadius: 10, paddingVertical: 8, paddingHorizontal: 12 }}
              >
                <Text style={{ color: '#fff', fontWeight: '800', fontSize: 13 }}>✨ Meta</Text>
              </TouchableOpacity>
            </View>
          )}

          {/* Stats de usuario */}
          <View style={styles.userStatsRow}>
            <UserStat label="Peso"   value={peso}   />
            <View style={styles.statDivider} />
            <UserStat label="Altura" value={altura} />
            <View style={styles.statDivider} />
            <UserStat label="Sexo"   value={sexo}   />
            <View style={styles.statDivider} />
            <UserStat label="Edad"   value={edad != null ? `${edad} años` : '--'} />
          </View>
        </View>

        {/* ── Racha y nivel ── */}
        <View style={styles.coinsStreakRow}>
          <View style={styles.coinsCard}>
            <Text style={styles.coinsIcon}>🔥</Text>
            <Text style={styles.coinsValue}>{racha}</Text>
            <Text style={styles.coinsLabel}>Días de racha</Text>
          </View>
          <View style={styles.coinsCard}>
            <View style={styles.miniRing}>
              <ProgressRing
                progress={xpPercent}
                radius={26}
                strokeWidth={5}
                color={colors.primary}
                trackColor={colors.surfaceActive}
              >
                <Text style={styles.miniRingText}>{xpPercent}%</Text>
              </ProgressRing>
            </View>
            <Text style={styles.coinsLabel}>Nivel {nivelJuego}</Text>
          </View>
        </View>

        {/* ── Trofeos de torneos (estilo PlayStation) ── */}
        <TrofeosCard uid={authUser?.uid} colors={colors} />

        {/* ── Calorías quemadas (deslizable o con las flechitas, como el anillo de Inicio) ── */}
        <View style={styles.calNav}>
        <TouchableOpacity
          onPress={() => navigateCalDay(-1)}
          disabled={dayOffset <= -6}
          hitSlop={10}
          style={[styles.calFlecha, { opacity: dayOffset <= -6 ? 0.2 : 0.6 }]}
        >
          <Ionicons name="chevron-back" size={22} color={colors.textTertiary} />
        </TouchableOpacity>
        <GestureDetector gesture={calPanGesture}>
          <Animated.View style={[calCardStyle, { flex: 1 }]}>
            <View style={[styles.calCard, isHistoryMode && styles.calCardHistory]}>
              <View style={styles.calLeft}>
                <Text style={styles.calFireIcon}>🔥</Text>
                <Text style={styles.calTotal}>{caloriasData.total.toLocaleString('es-AR')}</Text>
                <Text style={styles.calLabel}>{dayLabel}</Text>
              </View>
              <View style={styles.calDivider} />
              <View style={styles.calRight}>
                <View style={styles.calRow}>
                  <Text style={styles.calRowIcon}>🚶</Text>
                  <View>
                    <Text style={styles.calRowValue}>{caloriasData.calPasos} kcal</Text>
                    <Text style={styles.calRowLabel}>{stepsSelected.toLocaleString('es-AR')} pasos</Text>
                  </View>
                </View>
                <View style={[styles.calRow, { marginTop: 8 }]}>
                  <Text style={styles.calRowIcon}>💪</Text>
                  <View>
                    <Text style={styles.calRowValue}>{caloriasData.calGym} kcal</Text>
                    <Text style={styles.calRowLabel}>
                      {gymMinSelected > 0 ? `Gym · ${gymMinSelected} min` : 'Sin visita al gym'}
                    </Text>
                  </View>
                </View>
              </View>
            </View>
          </Animated.View>
        </GestureDetector>
        <TouchableOpacity
          onPress={() => navigateCalDay(1)}
          disabled={dayOffset >= 0}
          hitSlop={10}
          style={[styles.calFlecha, { opacity: dayOffset >= 0 ? 0.2 : 0.6 }]}
        >
          <Ionicons name="chevron-forward" size={22} color={colors.textTertiary} />
        </TouchableOpacity>
        </View>

        {/* ── Tabs ── */}
        <View style={styles.tabs}>
          {[
            { key: 'peso',    label: 'Peso'     },
            { key: 'medidas', label: 'Medidas'  },
            { key: 'gym',     label: 'Gym'      },
          ].map(({ key, label }) => (
            <TouchableOpacity
              key={key}
              style={[styles.tab, activeTab === key && styles.tabActive]}
              onPress={() => {
                const savedY = scrollOffsetRef.current;
                setActiveTab(key);
                setTimeout(() => {
                  scrollRef.current?.scrollTo({ y: savedY, animated: false });
                }, 50);
              }}
            >
              <Text style={[styles.tabText, activeTab === key && styles.tabTextActive]}>
                {label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ── Contenido del tab ── */}
        <View style={{ minHeight: 520 }}>
          {activeTab === 'peso' && <PesoTab uid={authUser?.uid} currentPeso={profile?.peso} />}
          {activeTab === 'medidas' && (
            <MedidasTab
              profile={profile}
              edad={edad}
              onEdit={() => setEditVisible(true)}
            />
          )}
          {activeTab === 'gym' && (
            <GymTab uid={authUser?.uid} profile={profile} />
          )}
        </View>

        <View style={{ height: spacing.xl }} />
      </ScrollView>
    </PantallaSegura>
    </Animated.View>
  );
}

const TRAIN_OPTIONS = [
  { label: '30 min',  value: 30  },
  { label: '45 min',  value: 45  },
  { label: '1 h',     value: 60  },
  { label: '1h 15',   value: 75  },
  { label: '1h 30',   value: 90  },
  { label: '1h 45',   value: 105 },
  { label: '2 h',     value: 120 },
  { label: '2h 30',   value: 150 },
];

function formatVen(ts) {
  if (!ts?.toDate) return null;
  return ts.toDate().toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function GymTab({ uid, profile }) {
  const { isTrainer } = useAuth();
  const { theme: { colors } } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [dniInput, setDniInput]     = useState('');
  const [linking, setLinking]       = useState(false);
  const [socioData, setSocioData]   = useState(null);
  const [loadingSocio, setLoadingSocio] = useState(false);

  const linkedDni    = profile?.gymDni ?? null;
  const trainMinutes = profile?.gymTrainMinutes ?? 60;

  // Load socio data when tab mounts (if already linked)
  React.useEffect(() => {
    if (!linkedDni) return;
    setLoadingSocio(true);
    getSocioByDni(linkedDni)
      .then(setSocioData)
      .catch(() => setSocioData(null))
      .finally(() => setLoadingSocio(false));
  }, [linkedDni]);

  async function handleLink() {
    const trimmed = dniInput.trim();
    if (!trimmed || !uid) return;
    setLinking(true);
    try {
      const socio = await getSocioByDni(trimmed);
      if (!socio) {
        Alert.alert('No encontrado', 'No hay ningún socio con ese DNI en el gimnasio.');
        return;
      }
      // Cada DNI es de una sola cuenta: así nadie ve los ingresos ni la cuota
      // de otro vinculando su DNI.
      const r = await vincularDni(uid, trimmed, { dniRegistro: profile?.dni, esEntrenador: isTrainer });
      if (r === 'otro-dni') {
        Alert.alert('DNI distinto', `Tiene que ser el DNI con el que te registraste${profile?.dni ? ` (${profile.dni})` : ''}. Si está mal, avisale al gimnasio.`);
        return;
      }
      if (r === 'ocupado') {
        Alert.alert('DNI ya vinculado', 'Ese DNI ya está vinculado a otra cuenta. Si es tuyo, avisale al gimnasio.');
        return;
      }
      setSocioData(socio);
      setDniInput('');
    } catch {
      Alert.alert('Error', 'No se pudo vincular el DNI. Intentá de nuevo.');
    } finally {
      setLinking(false);
    }
  }

  async function handleUnlink() {
    Alert.alert('Desvincular DNI', '¿Querés desvincular tu cuenta del gimnasio?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Desvincular',
        style: 'destructive',
        onPress: async () => {
          await desvincularDni(uid).catch(() => {});
          setSocioData(null);
        },
      },
    ]);
  }

  async function handleTrainTime(minutes) {
    if (!uid) return;
    await updateUserProfile(uid, { gymTrainMinutes: minutes });
  }

  const isVencido = socioData?.estado === 'VENCIDO';
  const estadoColor = isVencido ? '#EF4444' : '#22C55E';

  return (
    <View>
      {/* ── Vinculación DNI ── */}
      <Text style={styles.tabSectionTitle}>Mi cuenta del gimnasio</Text>

      {loadingSocio ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.xl }} />
      ) : linkedDni && socioData ? (
        <View style={[styles.medidasList, { marginBottom: spacing.lg }]}>
          <View style={styles.medidasRow}>
            <Text style={styles.medidasRowEmoji}>👤</Text>
            <Text style={styles.medidasRowLabel}>Nombre</Text>
            <Text style={styles.medidasRowValue}>{socioData.nombre}</Text>
          </View>
          <View style={styles.medidasRowDivider} />
          <View style={styles.medidasRow}>
            <Text style={styles.medidasRowEmoji}>🪪</Text>
            <Text style={styles.medidasRowLabel}>DNI</Text>
            <Text style={styles.medidasRowValue}>{linkedDni}</Text>
          </View>
          <View style={styles.medidasRowDivider} />
          <View style={styles.medidasRow}>
            <Text style={styles.medidasRowEmoji}>{isVencido ? '❌' : '✅'}</Text>
            <Text style={styles.medidasRowLabel}>Cuota</Text>
            <Text style={[styles.medidasRowValue, { color: estadoColor, fontWeight: '700' }]}>
              {isVencido ? 'Vencida' : 'Al día'}
            </Text>
          </View>
          {socioData.fechaVencimiento && (
            <>
              <View style={styles.medidasRowDivider} />
              <View style={styles.medidasRow}>
                <Text style={styles.medidasRowEmoji}>📅</Text>
                <Text style={styles.medidasRowLabel}>Vence</Text>
                <Text style={styles.medidasRowValue}>{formatVen(socioData.fechaVencimiento)}</Text>
              </View>
            </>
          )}
          {socioData.ultimaVisita && (
            <>
              <View style={styles.medidasRowDivider} />
              <View style={styles.medidasRow}>
                <Text style={styles.medidasRowEmoji}>🏋️</Text>
                <Text style={styles.medidasRowLabel}>Última visita</Text>
                <Text style={styles.medidasRowValue}>{formatVen(socioData.ultimaVisita)}</Text>
              </View>
            </>
          )}
        </View>
      ) : linkedDni && !socioData ? (
        <View style={[styles.medidasList, { marginBottom: spacing.lg }]}>
          <View style={styles.medidasRow}>
            <Text style={styles.medidasRowEmoji}>🪪</Text>
            <Text style={styles.medidasRowLabel}>DNI vinculado</Text>
            <Text style={styles.medidasRowValue}>{linkedDni}</Text>
          </View>
          <View style={styles.medidasRowDivider} />
          <View style={styles.medidasRow}>
            <Text style={styles.medidasRowEmoji}>⚠️</Text>
            <Text style={[styles.medidasRowLabel, { color: colors.textSecondary }]}>
              Sin datos del gym todavía
            </Text>
          </View>
        </View>
      ) : (
        <View style={[styles.medidasList, { marginBottom: spacing.lg }]}>
          <View style={[styles.medidasRow, { gap: spacing.md }]}>
            <TextInput
              style={[styles.gymDniInput, { color: colors.text, borderColor: colors.border, backgroundColor: colors.surfaceElevated }]}
              value={dniInput}
              onChangeText={v => setDniInput(v.replace(/\D/g, '').slice(0, 8))}
              placeholder="Ingresá tu DNI del gym"
              placeholderTextColor={colors.textTertiary}
              keyboardType="number-pad"
              maxLength={8}
            />
            <TouchableOpacity
              style={[styles.gymLinkBtn, { backgroundColor: colors.primary }, (!dniInput.trim() || linking) && { opacity: 0.4 }]}
              onPress={handleLink}
              disabled={!dniInput.trim() || linking}
              activeOpacity={0.82}
            >
              {linking
                ? <ActivityIndicator color={colors.textInverse} size="small" />
                : <Text style={[styles.gymLinkBtnText, { color: colors.textInverse }]}>Vincular</Text>
              }
            </TouchableOpacity>
          </View>
        </View>
      )}

      {linkedDni && (
        <TouchableOpacity onPress={handleUnlink} style={styles.gymUnlinkBtn} activeOpacity={0.75}>
          <Text style={[styles.gymUnlinkText, { color: colors.textTertiary }]}>Desvincular cuenta del gym</Text>
        </TouchableOpacity>
      )}

    </View>
  );
}


const MONTH_SHORT = ['Ene','Feb','Mar','Abr','May','Jun','Jul','Ago','Sep','Oct','Nov','Dic'];
const MONTH_FULL  = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

function groupWeightByMonth(sortedDesc) {
  const groups = [];
  const map = {};
  for (const entry of sortedDesc) {
    if (!entry.date) continue;
    const [y, m] = entry.date.split('-').map(Number);
    const key = `${y}-${String(m).padStart(2,'0')}`;
    if (!map[key]) {
      map[key] = { label: `${MONTH_FULL[m-1]} ${y}`, entries: [] };
      groups.push(map[key]);
    }
    map[key].entries.push(entry);
  }
  return groups;
}
function weightDateLabel(dateStr) {
  if (!dateStr) return '';
  const [y, m, d] = dateStr.split('-').map(Number);
  const today = new Date();
  if (today.getFullYear() === y && today.getMonth()+1 === m && today.getDate() === d) return 'Hoy';
  return `${d} ${MONTH_SHORT[m-1]}`;
}

// Mes del historial de peso que se abre y se cierra al tocarlo. Antes se
// medía el alto de los datos y se animaba esa altura: en Android la medida a
// veces llegaba mal, el mes se abría y no se volvía a cerrar, y los datos
// quedaban transparentes. Ahora los datos se muestran o no, con un fundido.
function CollapsibleMonthGroup({ label, entries, defaultExpanded, onDelete, colors }) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const chevronAnim  = useSharedValue(defaultExpanded ? 1 : 0);

  const toggle = React.useCallback(() => {
    setExpanded((prev) => {
      const next = !prev;
      chevronAnim.value = withTiming(next ? 1 : 0, { duration: 280, easing: Easing.out(Easing.ease) });
      return next;
    });
  }, [chevronAnim]);

  const chevronStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${chevronAnim.value * 180}deg` }],
  }));

  return (
    <View>
      <TouchableOpacity onPress={toggle} activeOpacity={0.7}
        style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10 }}
      >
        <Text style={{ flex: 1, color: colors.textTertiary, fontSize: typography.sizes.xs, fontWeight: '700', letterSpacing: 1.2, textTransform: 'uppercase' }}>
          {label}
        </Text>
        <Animated.View style={chevronStyle}>
          <Ionicons name="chevron-down" size={14} color={colors.textTertiary} />
        </Animated.View>
      </TouchableOpacity>

      {expanded && (
        <Animated.View entering={FadeIn.duration(220)}>
          {entries.map((entry) => (
            <View key={entry.id ?? entry.date}
              style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: colors.borderLight }}
            >
              <Text style={{ flex: 1, color: colors.text, fontSize: typography.sizes.base, fontWeight: '600' }}>
                {entry.weight} kg
              </Text>
              <Text style={{ color: colors.textTertiary, fontSize: typography.sizes.sm, marginRight: spacing.md }}>
                {weightDateLabel(entry.date)}
              </Text>
              <TouchableOpacity onPress={() => onDelete(entry)} hitSlop={10} activeOpacity={0.7}>
                <Ionicons name="trash-outline" size={18} color={colors.textTertiary} />
              </TouchableOpacity>
            </View>
          ))}
        </Animated.View>
      )}
    </View>
  );
}

function PesoTab({ uid, currentPeso }) {
  const { theme: { colors } } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [history, setHistory]       = useState([]);
  const [loadingH, setLoadingH]     = useState(true);
  const [addVisible, setAddVisible] = useState(false);
  const [newPeso, setNewPeso]       = useState('');
  const [saving, setSaving]         = useState(false);

  // Suscripción en tiempo real — se actualiza sola cuando cambian los datos
  useEffect(() => {
    if (!uid) return;
    const unsub = subscribeToBodyWeightHistory(uid, (data) => {
      // progressService devuelve {peso, fecha} → mapeamos a {weight, date}
      setHistory(data.map(r => ({ id: r.id, weight: r.peso, date: r.fecha })));
      setLoadingH(false);
    });
    return unsub;
  }, [uid]);

  const handleAdd = useCallback(async () => {
    const n = parseFloat(newPeso.replace(',', '.'));
    if (!n || n < 20 || n > 300) return;
    setSaving(true);
    try {
      await addWeightEntry(uid, n);
      setNewPeso('');
      setAddVisible(false);
    } catch {}
    setSaving(false);
  }, [uid, newPeso]);

  const handleDelete = useCallback((entry) => {
    Alert.alert(
      'Borrar registro',
      `¿Borrar el registro de ${entry.weight} kg del ${weightDateLabel(entry.date)}?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Borrar', style: 'destructive', onPress: async () => {
          try { await deleteWeightEntry(uid, entry.date); } catch {}
        }},
      ],
    );
  }, [uid]);

  const visible = history.slice(-6);
  const maxW = visible.length ? Math.max(...visible.map(e => e.weight)) : 0;
  const minW = visible.length ? Math.min(...visible.map(e => e.weight)) : 0;
  const range = maxW - minW || 1;
  const first = visible[0];
  const last  = visible[visible.length - 1];
  const change = first && last ? (last.weight - first.weight) : 0;

  return (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 4 }}>
        <Text style={[styles.tabSectionTitle, { flex: 1, marginBottom: 0 }]}>Historial de peso</Text>
        <TouchableOpacity
          onPress={() => { setNewPeso(currentPeso ? String(currentPeso) : ''); setAddVisible(true); }}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: colors.primaryDim12, paddingHorizontal: spacing.md, paddingVertical: 6, borderRadius: radius.full }}
          activeOpacity={0.75}
        >
          <Ionicons name="add" size={15} color={colors.primary} />
          <Text style={{ color: colors.primary, fontSize: typography.sizes.sm, fontWeight: '600' }}>Registrar</Text>
        </TouchableOpacity>
      </View>
      <Text style={{ color: colors.textTertiary, fontSize: typography.sizes.xs, marginBottom: spacing.md }}>
        Podés registrar un peso por día
      </Text>

      {loadingH ? (
        <ActivityIndicator color={colors.primary} style={{ marginVertical: spacing.xl }} />
      ) : visible.length === 0 ? (
        <View style={{ alignItems: 'center', paddingVertical: spacing['3xl'] }}>
          <Ionicons name="scale-outline" size={40} color={colors.textTertiary} />
          <Text style={{ color: colors.textSecondary, marginTop: spacing.md, fontSize: typography.sizes.sm }}>
            Todavía no registraste ningún peso.
          </Text>
          <Text style={{ color: colors.textTertiary, fontSize: typography.sizes.xs, marginTop: 4 }}>
            Tocá "Registrar" para empezar tu historial.
          </Text>
        </View>
      ) : (
        <>
          <View style={styles.weightChart}>
            {visible.map((entry, idx) => {
              const yPercent = 1 - (entry.weight - minW) / range;
              return (
                <View key={entry.id ?? idx} style={styles.weightCol}>
                  <View style={[styles.weightDot, idx === visible.length - 1 && styles.weightDotActive, { marginTop: yPercent * 60 }]} />
                  <Text style={styles.weightValue}>{entry.weight}</Text>
                  <Text style={styles.weightDate}>{weightDateLabel(entry.date)}</Text>
                </View>
              );
            })}
          </View>
          <View style={styles.weightSummary}>
            <View style={styles.weightSummaryItem}>
              <Text style={styles.weightSummaryLabel}>Inicial</Text>
              <Text style={styles.weightSummaryValue}>{first.weight}kg</Text>
            </View>
            <View style={styles.weightSummaryItem}>
              <Text style={styles.weightSummaryLabel}>Actual</Text>
              <Text style={[styles.weightSummaryValue, { color: colors.primary }]}>{last.weight}kg</Text>
            </View>
            <View style={styles.weightSummaryItem}>
              <Text style={styles.weightSummaryLabel}>Cambio</Text>
              <Text style={[styles.weightSummaryValue, { color: change <= 0 ? colors.success : '#EF4444' }]}>
                {change > 0 ? '+' : ''}{change.toFixed(1)}kg
              </Text>
            </View>
          </View>
        </>
      )}

      {/* Listado completo agrupado por mes (colapsable) */}
      {history.length > 0 && (
        <View style={{ marginTop: spacing.sm }}>
          {groupWeightByMonth([...history].reverse()).map(({ label, entries }, idx) => (
            <CollapsibleMonthGroup
              key={label}
              label={label}
              entries={entries}
              defaultExpanded={idx === 0}
              onDelete={handleDelete}
              colors={colors}
            />
          ))}
        </View>
      )}

      {/* Modal registrar peso */}
      <Modal visible={addVisible} transparent animationType="fade" onRequestClose={() => setAddVisible(false)} statusBarTranslucent navigationBarTranslucent>
        <TouchableOpacity style={{ flex: 1, backgroundColor: '#00000060', justifyContent: 'center', alignItems: 'center' }} activeOpacity={1} onPress={() => setAddVisible(false)}>
          <TouchableOpacity activeOpacity={1} style={{ width: '80%', backgroundColor: colors.surface, borderRadius: radius.xl, padding: spacing.xl, borderWidth: 1, borderColor: colors.border }}>
            <Text style={{ color: colors.text, fontSize: typography.sizes.md, fontWeight: '700', marginBottom: spacing.lg }}>Registrar peso</Text>
            <TextInput
              value={newPeso}
              onChangeText={setNewPeso}
              keyboardType="decimal-pad"
              placeholder="Ej: 85.5"
              placeholderTextColor={colors.textTertiary}
              style={{ backgroundColor: colors.surfaceElevated, borderRadius: radius.md, paddingHorizontal: spacing.md, paddingVertical: spacing.sm, color: colors.text, fontSize: typography.sizes.lg, borderWidth: 1, borderColor: colors.border, marginBottom: spacing.lg }}
              autoFocus
            />
            <TouchableOpacity
              onPress={handleAdd}
              disabled={saving}
              style={{ backgroundColor: colors.primary, borderRadius: radius.md, paddingVertical: spacing.md, alignItems: 'center', opacity: saving ? 0.6 : 1 }}
            >
              {saving ? <ActivityIndicator color="#fff" /> : <Text style={{ color: '#fff', fontWeight: '700', fontSize: typography.sizes.base }}>Guardar</Text>}
            </TouchableOpacity>
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

function MedidasTab({ profile, edad, onEdit }) {
  const { theme: { colors } } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const sexoDisplay = profile?.sexo
    ? (profile.sexo === 'masculino' ? 'Masculino' : 'Femenino')
    : '--';

  const birthYear = profile?.fechaNacimiento
    ? (profile.fechaNacimiento.split('/')[2] ?? '--')
    : '--';

  const rows = [
    { emoji: '🚶', label: 'Sexo',                value: sexoDisplay,                           editable: false },
    { emoji: '🎂', label: 'Año de nacimiento',   value: birthYear,                             editable: false },
    { emoji: '⚖️', label: 'Peso',                value: profile?.peso   ? `${profile.peso} kg`   : '--', editable: true },
    { emoji: '🧍', label: 'Talla corporal',      value: profile?.altura ? `${profile.altura} cm` : '--', editable: true },
  ];

  return (
    <View>
      <View style={styles.medidasHeader}>
        <Text style={styles.tabSectionTitle}>Medidas corporales</Text>
      </View>

      {/* Lista estilo Health app */}
      <View style={styles.medidasList}>
        {rows.map((row, idx) => (
          <React.Fragment key={idx}>
            <View style={styles.medidasRow}>
              <Text style={styles.medidasRowEmoji}>{row.emoji}</Text>
              <Text style={styles.medidasRowLabel}>{row.label}</Text>
              <Text style={styles.medidasRowValue}>{row.value}</Text>
              {row.editable && (
                <Ionicons name="chevron-forward" size={14} color={colors.textTertiary} style={{ marginLeft: 4 }} />
              )}
            </View>
            {idx < rows.length - 1 && <View style={styles.medidasRowDivider} />}
          </React.Fragment>
        ))}
      </View>

      <Text style={styles.medidasNote}>
        Tus medidas corporales son importantes para calcular tu progreso y metas personalizadas.
      </Text>
    </View>
  );
}

function ProfilePhoto({ uri }) {
  return <Image source={{ uri }} style={{ width: 80, height: 80, borderRadius: 40 }} />;
}

function EditMedidasModal({ visible, onClose, uid, initialPeso, initialAltura, fechaNacimiento, edad }) {
  const { theme: { colors } } = useTheme();
  const insets = useSafeAreaInsets();
  const editModalStyles = useMemo(() => makeEditModalStyles(colors), [colors]);
  const [peso,   setPeso]   = useState('');
  const [altura, setAltura] = useState('');
  const [saving, setSaving] = useState(false);

  // Sync when modal opens
  React.useEffect(() => {
    if (visible) {
      setPeso(initialPeso !== '' && initialPeso != null ? String(initialPeso) : '');
      setAltura(initialAltura !== '' && initialAltura != null ? String(initialAltura) : '');
    }
  }, [visible, initialPeso, initialAltura]);

  async function handleSave() {
    if (!uid) return;
    setSaving(true);
    try {
      const updates = {};
      const pesoNum = Number(peso);
      if (peso.trim() && !isNaN(pesoNum) && pesoNum >= 20 && pesoNum <= 300) updates.peso = pesoNum;
      if (altura.trim() && !isNaN(+altura)) updates.altura = Number(altura);
      if (Object.keys(updates).length > 0) await updateUserProfile(uid, updates);
      // Si cambió el peso, guardarlo también en el historial de hoy
      if (updates.peso != null) await addWeightEntry(uid, updates.peso);
      onClose();
    } catch {
      Alert.alert('Error', 'No se pudo guardar. Intentá de nuevo.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
      <Pressable style={editModalStyles.backdrop} onPress={onClose} />
      <View style={[editModalStyles.sheet, Platform.OS === 'android' && { paddingBottom: 40 + insets.bottom }]}>
        <View style={editModalStyles.handle} />
        <Text style={editModalStyles.title}>Editar medidas</Text>

        <View style={editModalStyles.row}>
          <EditField label="Peso (kg)" value={peso} onChangeText={setPeso} placeholder={String(initialPeso || '93')} keyboardType="decimal-pad" />
          <View style={{ width: 12 }} />
          <EditField label="Altura (cm)" value={altura} onChangeText={setAltura} placeholder={String(initialAltura || '190')} keyboardType="numeric" />
        </View>

        {/* Edad — solo lectura */}
        <View style={editModalStyles.readOnlyRow}>
          <Ionicons name="calendar-outline" size={16} color={colors.textTertiary} />
          <Text style={editModalStyles.readOnlyText}>
            Edad: <Text style={editModalStyles.readOnlyValue}>{edad != null ? `${edad} años` : '--'}</Text>
            {'  ·  '}
            <Text style={editModalStyles.readOnlyHint}>Se actualiza automáticamente con tu fecha de nacimiento</Text>
          </Text>
        </View>

        <TouchableOpacity
          style={[editModalStyles.saveBtn, saving && { opacity: 0.6 }]}
          onPress={handleSave}
          disabled={saving}
          activeOpacity={0.82}
        >
          {saving
            ? <ActivityIndicator color={colors.textInverse} />
            : <Text style={editModalStyles.saveBtnText}>Guardar cambios</Text>
          }
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

function EditField({ label, ...inputProps }) {
  const { theme: { colors } } = useTheme();
  const editModalStyles = useMemo(() => makeEditModalStyles(colors), [colors]);
  const [focused, setFocused] = useState(false);
  return (
    <View style={editModalStyles.fieldWrap}>
      <Text style={editModalStyles.label}>{label}</Text>
      <TextInput
        style={[editModalStyles.input, focused && editModalStyles.inputFocused]}
        placeholderTextColor={colors.textTertiary}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        {...inputProps}
      />
    </View>
  );
}

function UserStat({ label, value }) {
  const { theme: { colors } } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  return (
    <View style={styles.userStat}>
      <Text style={styles.userStatValue}>{value}</Text>
      <Text style={styles.userStatLabel}>{label}</Text>
    </View>
  );
}

function SideDrawer({ visible, slideAnim, fadeAnim, onClose, onMedidas, onAspecto, onGym, onSettings, onActividad, photoUri, nombre, apellido, initials }) {
  const { theme: { colors } } = useTheme();
  const drawerStyles = useMemo(() => makeDrawerStyles(colors), [colors]);
  const insets = useSafeAreaInsets();
  const { user: authUser, signOut, authLoading } = useAuth();
  const [signingOut, setSigningOut] = useState(false);

  const backdropStyle = useAnimatedStyle(() => ({ opacity: fadeAnim.value }));
  const panelStyle    = useAnimatedStyle(() => ({ transform: [{ translateX: slideAnim.value }] }));

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await signOut();
    } catch {
      setSigningOut(false);
    }
  }

  const displayName = [nombre, apellido].filter(Boolean).join(' ') || authUser?.displayName || 'Mi cuenta';

  if (!visible) return null;

  return (
    <Modal transparent animationType="none" visible={visible} onRequestClose={() => onClose()} statusBarTranslucent navigationBarTranslucent>
      {/* Backdrop */}
      <Animated.View style={[drawerStyles.backdrop, backdropStyle]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={() => onClose()} />
      </Animated.View>

      {/* Panel */}
      <Animated.View
        style={[
          drawerStyles.panel,
          panelStyle,
          {
            paddingTop: insets.top + 16,
            paddingBottom: insets.bottom + 24,
          },
        ]}
      >
        {/* Close button */}
        <TouchableOpacity style={drawerStyles.closeBtn} onPress={() => onClose()} activeOpacity={0.7}>
          <Ionicons name="close" size={20} color={colors.text} />
        </TouchableOpacity>

        {/* User info */}
        <View style={drawerStyles.userInfo}>
          <View style={drawerStyles.drawerAvatar}>
            {photoUri ? (
              <Image source={{ uri: photoUri }} style={drawerStyles.drawerAvatarPhoto} />
            ) : (
              <Text style={drawerStyles.drawerAvatarText}>
                {initials || (authUser?.email?.[0] ?? '?').toUpperCase()}
              </Text>
            )}
          </View>
          <Text style={drawerStyles.drawerName} numberOfLines={1}>
            {displayName}
          </Text>
          <Text style={drawerStyles.drawerEmail} numberOfLines={1}>
            {authUser?.email ?? ''}
          </Text>
        </View>

        <View style={drawerStyles.divider} />

        {/* Medidas corporales — neon card */}
        <TouchableOpacity
          style={drawerStyles.neonCard}
          onPress={() => onClose(onMedidas)}
          activeOpacity={0.75}
        >
          <View style={drawerStyles.neonCardIcon}>
            <Text style={drawerStyles.neonCardEmoji}>🧍</Text>
          </View>
          <View style={drawerStyles.neonCardBody}>
            <Text style={drawerStyles.neonCardTitle}>Medidas corporales</Text>
            <Text style={drawerStyles.neonCardSub}>Peso · Altura · Sexo</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.primary} />
        </TouchableOpacity>

        {/* Aspecto — neon card */}
        <TouchableOpacity
          style={drawerStyles.neonCard}
          onPress={() => onClose(onAspecto)}
          activeOpacity={0.75}
        >
          <View style={drawerStyles.neonCardIcon}>
            <Text style={drawerStyles.neonCardEmoji}>🎨</Text>
          </View>
          <View style={drawerStyles.neonCardBody}>
            <Text style={drawerStyles.neonCardTitle}>Aspecto</Text>
            <Text style={drawerStyles.neonCardSub}>Tema · Color de acento</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.primary} />
        </TouchableOpacity>

        {/* En el Gym — neon card (no para los que solo usan el podómetro) */}
        {onGym && (
        <TouchableOpacity
          style={drawerStyles.neonCard}
          onPress={() => onClose(onGym)}
          activeOpacity={0.75}
        >
          <View style={drawerStyles.neonCardIcon}>
            <Text style={drawerStyles.neonCardEmoji}>🏋️</Text>
          </View>
          <View style={drawerStyles.neonCardBody}>
            <Text style={drawerStyles.neonCardTitle}>En el Gym</Text>
            <Text style={drawerStyles.neonCardSub}>¿Cuánta gente hay ahora?</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.primary} />
        </TouchableOpacity>
        )}

        {/* Actividad — solo testers */}
        {onActividad && (
          <TouchableOpacity
            style={drawerStyles.neonCard}
            onPress={() => onClose(onActividad)}
            activeOpacity={0.75}
          >
            <View style={drawerStyles.neonCardIcon}>
              <Ionicons name="pulse-outline" size={18} color={colors.primary} />
            </View>
            <View style={drawerStyles.neonCardBody}>
              <Text style={drawerStyles.neonCardTitle}>Actividad</Text>
              <Text style={drawerStyles.neonCardSub}>Quién usa la app · En vivo</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.primary} />
          </TouchableOpacity>
        )}

        {/* Configuración — neon card */}
        <TouchableOpacity
          style={drawerStyles.neonCard}
          onPress={() => onClose(onSettings)}
          activeOpacity={0.75}
        >
          <View style={drawerStyles.neonCardIcon}>
            <Ionicons name="settings-outline" size={18} color={colors.primary} />
          </View>
          <View style={drawerStyles.neonCardBody}>
            <Text style={drawerStyles.neonCardTitle}>Configuración</Text>
            <Text style={drawerStyles.neonCardSub}>Notificaciones · Servicio de pasos</Text>
          </View>
          <Ionicons name="chevron-forward" size={16} color={colors.primary} />
        </TouchableOpacity>

        <View style={[drawerStyles.divider, { marginTop: spacing.md }]} />

        {/* Cerrar sesión */}
        <TouchableOpacity
          style={drawerStyles.logoutBtn}
          onPress={handleSignOut}
          activeOpacity={0.75}
          disabled={signingOut || authLoading}
        >
          {signingOut || authLoading ? (
            <ActivityIndicator size="small" color={colors.danger} />
          ) : (
            <>
              <Ionicons name="log-out-outline" size={20} color={colors.danger} />
              <Text style={drawerStyles.logoutText}>Cerrar sesión</Text>
            </>
          )}
        </TouchableOpacity>
      </Animated.View>
    </Modal>
  );
}

function makeDrawerStyles(colors) { return StyleSheet.create({
  backdrop: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: colors.overlayMedium,
  },
  panel: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    right: 0,
    width: DRAWER_WIDTH,
    backgroundColor: colors.surface,
    borderLeftWidth: 0.5,
    borderLeftColor: colors.border,
    paddingHorizontal: spacing.xl,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 24,
    shadowOffset: { width: -4, height: 0 },
    elevation: 20,
  },
  closeBtn: {
    alignSelf: 'flex-end',
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceContainer,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.xl,
  },
  userInfo: {
    alignItems: 'center',
    marginBottom: spacing.xl,
  },
  drawerAvatar: {
    width: 68,
    height: 68,
    borderRadius: 34,
    backgroundColor: colors.primaryDim,
    borderWidth: 2,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: spacing.md,
  },
  drawerAvatarText: {
    fontSize: typography.sizes['2xl'],
    fontWeight: typography.weights.black,
    color: colors.primary,
  },
  drawerAvatarPhoto: {
    width: 68,
    height: 68,
    borderRadius: 34,
  },
  drawerName: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 4,
  },
  drawerEmail: {
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
  },
  divider: {
    height: 0.5,
    backgroundColor: colors.border,
    marginBottom: spacing.xl,
  },
  logoutBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radius.md,
    backgroundColor: colors.dangerDim,
    borderWidth: 1,
    borderColor: colors.dangerBorder,
    minHeight: 48,
    justifyContent: 'center',
  },
  logoutText: {
    fontSize: typography.sizes.base,
    fontWeight: typography.weights.semibold,
    color: colors.danger,
  },
  neonCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    padding: spacing.md,
    borderRadius: radius.xl,
    backgroundColor: colors.primaryGlow,
    borderWidth: 1.5,
    borderColor: colors.primary,
    shadowColor: colors.primary,
    shadowOpacity: 0.28,
    shadowRadius: 12,
    shadowOffset: { width: 0, height: 0 },
    elevation: 5,
    marginBottom: spacing.sm,
  },
  neonCardIcon: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.primaryDim12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  neonCardEmoji: { fontSize: 22 },
  neonCardBody: { flex: 1 },
  neonCardTitle: {
    fontSize: typography.sizes.base,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: 2,
  },
  neonCardSub: {
    fontSize: typography.sizes.xs,
    color: colors.primary,
    fontWeight: typography.weights.medium,
  },
}); }

function makeStyles(colors) { return StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  scroll: { paddingHorizontal: spacing.xl, paddingBottom: spacing['3xl'] },

  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: spacing.md,
    paddingBottom: spacing.lg,
  },
  headerTitle: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.black,
    color: colors.text,
  },
  menuBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.surfaceElevated,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 0.5,
    borderColor: colors.border,
  },

  // Profile card
  profileCard: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.xl,
    borderWidth: 0.5,
    borderColor: colors.border,
    padding: spacing.xl,
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  avatarBox: {
    position: 'relative',
    marginBottom: spacing.md,
  },
  avatarCircle: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: colors.primaryDim,
    borderWidth: 2.5,
    borderColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  avatarCameraOverlay: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    height: 24,
    backgroundColor: 'rgba(0,0,0,0.45)', // overlay on photo, intentionally neutral
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: typography.sizes['2xl'],
    fontWeight: typography.weights.black,
    color: colors.primary,
  },
  levelBadge: {
    position: 'absolute',
    bottom: -4,
    right: -4,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: colors.primary,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: colors.surfaceElevated,
  },
  levelBadgeText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.black,
    color: colors.textInverse,
  },
  profileName: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.black,
    color: colors.text,
    marginBottom: 4,
  },
  profileGoal: {
    fontSize: typography.sizes.base,
    color: colors.textSecondary,
    marginBottom: spacing.xl,
  },

  // XP bar
  xpSection: { width: '100%', marginBottom: spacing.xl },
  xpHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: spacing.sm,
  },
  xpLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  xpValue: {
    fontSize: typography.sizes.xs,
    color: colors.primary,
    fontWeight: typography.weights.bold,
  },
  xpTrack: {
    height: 6,
    backgroundColor: colors.surfaceActive,
    borderRadius: radius.full,
    overflow: 'hidden',
  },
  xpFill: {
    height: '100%',
    backgroundColor: colors.primary,
    borderRadius: radius.full,
  },

  // User stats row
  userStatsRow: {
    flexDirection: 'row',
    width: '100%',
    alignItems: 'center',
  },
  userStat: { flex: 1, alignItems: 'center' },
  userStatValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.black,
    color: colors.text,
  },
  userStatLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginTop: 2,
  },
  statDivider: {
    width: 0.5,
    height: 32,
    backgroundColor: colors.border,
  },

  // Coins & streak
  coinsStreakRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    marginBottom: spacing.xl,
  },
  coinsCard: {
    flex: 1,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.lg,
    borderWidth: 0.5,
    borderColor: colors.border,
    padding: spacing.md,
    alignItems: 'center',
    gap: 3,
  },

  // Calorías
  calNav: { flexDirection: 'row', alignItems: 'center', gap: 2 },
  calFlecha: { paddingVertical: 12, paddingHorizontal: 2 },
  calCard: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.lg,
    borderWidth: 0.5,
    borderColor: colors.border,
    padding: spacing.md,
    marginBottom: spacing.xl,
    alignItems: 'center',
    gap: spacing.md,
  },
  // Mismo tratamiento visual que el StatCard "highlighted" de Home cuando se
  // está navegando un día anterior.
  calCardHistory: {
    borderColor: colors.primary,
    borderWidth: 1.5,
    shadowColor: colors.primary,
    shadowOpacity: 0.35,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
    elevation: 4,
  },
  calLeft: {
    alignItems: 'center',
    minWidth: 76,
    gap: 2,
  },
  calFireIcon: { fontSize: 26 },
  calTotal: {
    fontSize: 22,
    fontWeight: typography.weights.black,
    color: colors.text,
    letterSpacing: -0.5,
  },
  calLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  calDivider: {
    width: 0.5,
    alignSelf: 'stretch',
    backgroundColor: colors.border,
    marginVertical: 4,
  },
  calRight: {
    flex: 1,
    gap: 0,
    paddingLeft: 4,
  },
  calRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  calRowIcon: { fontSize: 18 },
  calRowValue: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  calRowLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textTertiary,
  },
  coinsIcon: { fontSize: 24, marginBottom: 2 },
  miniRing: { marginBottom: 2 },
  miniRingText: {
    fontSize: 9,
    fontWeight: typography.weights.bold,
    color: colors.primary,
  },
  coinsValue: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.black,
    color: colors.text,
  },
  coinsLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    textAlign: 'center',
  },

  // Tabs
  tabs: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.xl,
    padding: 4,
    marginBottom: spacing.xl,
    borderWidth: 0.5,
    borderColor: colors.border,
  },
  tab: {
    flex: 1,
    paddingVertical: spacing.sm,
    alignItems: 'center',
    borderRadius: radius.lg,
  },
  tabActive: { backgroundColor: colors.primary },
  tabText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
  },
  tabTextActive: { color: colors.textInverse },

  tabSectionTitle: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.bold,
    color: colors.text,
    marginBottom: spacing.lg,
  },

  // Bars chart
  barsChart: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.xl,
    borderWidth: 0.5,
    borderColor: colors.border,
    padding: spacing.lg,
    paddingTop: spacing['2xl'],
    marginBottom: spacing.sm,
    height: 180,
  },
  barCol: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
  },
  barValue: {
    fontSize: 9,
    color: colors.textTertiary,
    fontWeight: typography.weights.medium,
  },
  barTrack: {
    width: 24,
    height: BAR_MAX_HEIGHT,
    backgroundColor: colors.surfaceActive,
    borderRadius: 4,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  barFill: {
    width: '100%',
    borderRadius: 4,
    minHeight: 4,
  },
  barDay: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  trainedDot: {
    width: 5,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.primary,
  },
  chartLegend: {
    fontSize: typography.sizes.xs,
    color: colors.textTertiary,
    marginBottom: spacing.xl,
  },

  // Weight chart
  weightChart: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.xl,
    borderWidth: 0.5,
    borderColor: colors.border,
    padding: spacing.lg,
    height: 160,
    marginBottom: spacing.md,
  },
  weightCol: { flex: 1, alignItems: 'center' },
  weightDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.surfaceActive,
    borderWidth: 2,
    borderColor: colors.border,
    marginBottom: 4,
  },
  weightDotActive: {
    backgroundColor: colors.primary,
    borderColor: colors.primary,
  },
  weightValue: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    fontWeight: typography.weights.bold,
    marginTop: 4,
  },
  weightDate: {
    fontSize: 9,
    color: colors.textTertiary,
    marginTop: 2,
  },
  weightSummary: {
    flexDirection: 'row',
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.lg,
    borderWidth: 0.5,
    borderColor: colors.border,
    padding: spacing.lg,
    marginBottom: spacing.xl,
    justifyContent: 'space-around',
  },
  weightSummaryItem: { alignItems: 'center' },
  weightSummaryLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  weightSummaryValue: {
    fontSize: typography.sizes.lg,
    fontWeight: typography.weights.black,
    color: colors.text,
  },

  // Medidas
  medidasGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.lg,
  },
  medidaCard: {
    width: (width - spacing.xl * 2 - spacing.sm * 2) / 3,
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.lg,
    borderWidth: 0.5,
    borderColor: colors.border,
    padding: spacing.md,
    alignItems: 'center',
    gap: 4,
  },
  medidaValue: {
    fontSize: typography.sizes.md,
    fontWeight: typography.weights.black,
    color: colors.text,
  },
  medidaLabel: {
    fontSize: typography.sizes.xs,
    color: colors.textSecondary,
  },
  addMedidaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    backgroundColor: colors.primary,
    borderRadius: radius.full,
    paddingVertical: 14,
    marginBottom: spacing.xl,
  },
  addMedidaText: {
    fontSize: typography.sizes.base,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
  },
  medidasHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: spacing.lg,
  },
  editMedidaBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 6,
    paddingHorizontal: 12,
    borderRadius: radius.full,
    backgroundColor: colors.primaryDim12,
    borderWidth: 1,
    borderColor: colors.primaryDim,
  },
  editMedidaText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.primary,
  },

  // Medidas list (Health-app style)
  medidasList: {
    backgroundColor: colors.surfaceElevated,
    borderRadius: radius.xl,
    borderWidth: 1,
    borderColor: colors.border,
    overflow: 'hidden',
    marginBottom: spacing.md,
    // neon glow
    shadowColor: colors.primary,
    shadowOpacity: 0.10,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 0 },
    elevation: 3,
  },
  medidasRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 15,
    paddingHorizontal: spacing.lg,
    gap: spacing.md,
  },
  medidasRowEmoji: { fontSize: 22, width: 28, textAlign: 'center' },
  medidasRowLabel: {
    flex: 1,
    fontSize: typography.sizes.base,
    color: colors.text,
    fontWeight: typography.weights.medium,
  },
  medidasRowValue: {
    fontSize: typography.sizes.base,
    color: colors.textSecondary,
    fontWeight: typography.weights.medium,
  },
  medidasRowDivider: {
    height: 0.5,
    backgroundColor: colors.border,
    marginLeft: 28 + spacing.md + spacing.lg, // indent past emoji
  },
  medidasNote: {
    fontSize: typography.sizes.xs,
    color: colors.textTertiary,
    lineHeight: 18,
    marginBottom: spacing.xl,
  },

  // Gym tab
  gymDniInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    fontSize: typography.sizes.base,
    minHeight: 44,
  },
  gymLinkBtn: {
    borderRadius: radius.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.sm,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  gymLinkBtnText: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.bold,
  },
  gymUnlinkBtn: {
    alignSelf: 'center',
    paddingVertical: spacing.sm,
    marginBottom: spacing.md,
  },
  gymUnlinkText: {
    fontSize: typography.sizes.xs,
    textDecorationLine: 'underline',
  },
  trainTimeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    marginBottom: spacing.md,
  },
  trainTimeChip: {
    borderWidth: 1,
    borderRadius: radius.full,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
  },
  trainTimeChipText: {
    fontSize: typography.sizes.sm,
  },
}); }

function makeEditModalStyles(colors) { return StyleSheet.create({
  backdrop: {
    flex: 1,
    backgroundColor: colors.overlayMedium,
  },
  sheet: {
    backgroundColor: colors.surface,
    borderTopLeftRadius: radius.xl,
    borderTopRightRadius: radius.xl,
    padding: spacing.xl,
    paddingBottom: 40,
    borderTopWidth: 0.5,
    borderColor: colors.border,
  },
  handle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.border,
    alignSelf: 'center',
    marginBottom: spacing.xl,
  },
  title: {
    fontSize: typography.sizes.xl,
    fontWeight: typography.weights.black,
    color: colors.text,
    marginBottom: spacing.xl,
  },
  row: { flexDirection: 'row', marginBottom: spacing.xl },
  fieldWrap: { flex: 1 },
  label: {
    fontSize: typography.sizes.sm,
    fontWeight: typography.weights.semibold,
    color: colors.textSecondary,
    marginBottom: 7,
  },
  input: {
    backgroundColor: colors.surfaceContainer,
    borderWidth: 1.5,
    borderColor: colors.border,
    borderRadius: radius.md,
    paddingHorizontal: spacing.md,
    paddingVertical: 14,
    fontSize: typography.sizes.base,
    color: colors.text,
    minHeight: 52,
  },
  inputFocused: {
    borderColor: colors.primaryDim,
    backgroundColor: colors.surfaceContainerHigh,
  },
  readOnlyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 8,
    backgroundColor: colors.surfaceContainer,
    borderRadius: radius.md,
    padding: spacing.md,
    marginBottom: spacing.xl,
  },
  readOnlyText: {
    flex: 1,
    fontSize: typography.sizes.sm,
    color: colors.textSecondary,
    lineHeight: 20,
  },
  readOnlyValue: {
    fontWeight: typography.weights.bold,
    color: colors.text,
  },
  readOnlyHint: {
    color: colors.textTertiary,
    fontStyle: 'italic',
  },
  saveBtn: {
    backgroundColor: colors.primaryDim,
    borderRadius: radius.full,
    height: 56,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: colors.primary,
    shadowOpacity: 0.45,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 0 },
    elevation: 8,
  },
  saveBtnText: {
    fontSize: typography.sizes.base,
    fontWeight: typography.weights.bold,
    color: colors.textInverse,
    letterSpacing: 0.3,
  },
}); }
