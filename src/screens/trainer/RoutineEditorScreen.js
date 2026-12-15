import React, { useState, useCallback, useMemo, useEffect, useLayoutEffect } from 'react';
import {
  View, Text, StyleSheet, ScrollView, TouchableOpacity,
  TextInput, Alert, ActivityIndicator, KeyboardAvoidingView,
  Platform, Modal, Pressable, FlatList, useWindowDimensions, Image,
} from 'react-native';

import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import * as Haptics from 'expo-haptics';
import Animated, {
  useSharedValue, useAnimatedStyle, withSpring, withTiming,
  runOnJS, Easing, useAnimatedRef, useAnimatedScrollHandler,
  useFrameCallback, scrollTo, measure, useAnimatedReaction,
} from 'react-native-reanimated';
import { useTheme } from '../../context/ThemeContext';
import useAuth from '../../hooks/useAuth';
import { typography, spacing, radius } from '../../theme';
import { MUSCLE_GROUPS, EXERCISES_BY_GROUP, EXERCISES, grupoEsNuevo } from '../../constants/exercises';
import { saveRoutine, makeDay, makeExerciseSlot, huellaRutina } from '../../services/routineService';
import { avisarRutinaDelAlumno } from '../../services/avisosService';
import { guardarPlantilla } from '../../services/plantillasService';
import { getExerciseImage, getExerciseGif } from '../../constants/exerciseMedia';
import { SUPERSERIES, colorSuperserie, VERDE_HECHO } from '../../constants/superseries';
import { subscribeHechosDelDia } from '../../services/rutinaHechaService';
import { todayDateString } from '../../services/stepService';

// Arrastrar para reordenar: se usa la altura real de cada tarjeta (medida con
// onLayout), así el hueco es exacto aunque unas tengan más datos que otras.
const ITEM_HEIGHT = 104; // solo hasta que la tarjeta se mide
const CARD_GAP    = 6;   // = cardWrap.marginBottom

function slotDe(medidas, i) {
  'worklet';
  return medidas[i] ?? { y: i * ITEM_HEIGHT, h: ITEM_HEIGHT - CARD_GAP };
}

// Posición a la que va la tarjeta: bajando, cuando su borde de abajo pasa la
// mitad de la de abajo; subiendo, cuando su borde de arriba pasa la mitad de
// la de arriba. Así el hueco la sigue de cerca.
function destinoDe(medidas, desde, total, dy) {
  'worklet';
  const o = slotDe(medidas, desde);
  const arriba = o.y + dy;
  const abajo  = o.y + o.h + dy;
  let destino = desde;
  if (dy > 0) {
    for (let i = desde + 1; i < total; i++) {
      const s = slotDe(medidas, i);
      if (abajo > s.y + s.h / 2) destino = i; else break;
    }
  } else if (dy < 0) {
    for (let i = desde - 1; i >= 0; i--) {
      const s = slotDe(medidas, i);
      if (arriba < s.y + s.h / 2) destino = i; else break;
    }
  }
  return destino;
}

// Cuánto se tiene que mover la tarjeta para quedar justo en su nuevo lugar.
function desplazamientoHasta(medidas, desde, hasta) {
  'worklet';
  if (hasta === desde) return 0;
  const o = slotDe(medidas, desde);
  const d = slotDe(medidas, hasta);
  return hasta > desde ? (d.y + d.h) - (o.y + o.h) : d.y - o.y;
}

// Normaliza texto para comparar en el buscador de ejercicios: quita tildes/diacríticos
// y pasa a minúsculas. Solo se usa para la comparación — no toca el nombre mostrado.
const normalizeSearch = (text) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();

// ── Main Screen ───────────────────────────────────────────────────────────────
export default function RoutineEditorScreen({ route, navigation }) {
  // Modo plantilla: un entrenador arma una rutina modelo (route.params.plantilla)
  // en vez de la rutina de un alumno.
  const { cliente, plantilla: plantillaParam } = route.params;
  const esPlantilla = !!plantillaParam;
  const existingRoutine = esPlantilla ? plantillaParam : route.params.routine;
  const { theme: { colors } } = useTheme();
  const { user } = useAuth();
  // El alumno armándose su propia rutina (desde Mi Rutina).
  const esPropia = !esPlantilla && cliente?.uid === user?.uid;
  const [nombrePlantilla, setNombrePlantilla] = useState(plantillaParam?.nombre ?? '');
  const insets = useSafeAreaInsets();
  const styles = useMemo(() => makeStyles(colors), [colors]);

  const [days, setDays] = useState(() =>
    existingRoutine?.dias?.length ? existingRoutine.dias : [makeDay(1)]
  );
  const [activeDayId, setActiveDayId] = useState(() => days[0]?.id);
  const [saving, setSaving]           = useState(false);

  // Lo que el alumno marcó hoy con el ✓ (se ve "✓ Hoy" en cada ejercicio).
  const [hechosHoy, setHechosHoy] = useState({});
  useEffect(() => {
    if (esPlantilla || !cliente?.uid) return;
    return subscribeHechosDelDia(cliente.uid, todayDateString(), setHechosHoy);
  }, [esPlantilla, cliente?.uid]);
  const [saved, setSaved]             = useState(false);
  const [addSheetOpen, setAddSheet]   = useState(false);
  const [editTarget, setEditTarget]   = useState(null);
  const [scrollEnabled, setScrollEnabled] = useState(true);
  // El scroll de la lista entra al sistema de gestos: así el arrastre de una
  // tarjeta puede tener prioridad sobre él. En iPhone, si el dedo se movía un
  // poquito durante el toque largo, la lista empezaba a scrollear, le robaba
  // el toque al arrastre y la tarjeta se soltaba sola.
  const scrollNativa = React.useMemo(() => Gesture.Native(), []);
  const draggingIndexSV = useSharedValue(-1);
  const hoverIndexSV    = useSharedValue(-1);
  const medidasSV       = useSharedValue({});    // índice → { y, h } de cada tarjeta
  const acomodandoSV    = useSharedValue(false); // la tarjeta soltada va a su lugar
  const resetPendienteRef = React.useRef(false);

  // Scroll automático mientras se arrastra: si el dedo llega cerca del borde de
  // arriba o de abajo de la lista, la lista se mueve sola (más rápido cuanto
  // más cerca del borde) y la tarjeta sigue pegada al dedo.
  const listaRef      = useAnimatedRef();
  const scrollYSV     = useSharedValue(0);   // posición que usa el arrastre
  const scrollRealSV  = useSharedValue(0);   // la que informa la lista
  const ultimoCuadroSV = useSharedValue(0);  // timestamp del último cuadro usado
  const contenidoHSV  = useSharedValue(0);
  const arrastre      = {
    dedoY:       useSharedValue(0),  // dónde está el dedo en la pantalla
    agarre:      useSharedValue(0),  // a qué altura de la tarjeta se la agarró
    fantasmaTop: useSharedValue(0),  // borde de arriba de la tarjeta flotante, relativo a la lista
    listaTop:    useSharedValue(0),
    listaAlto:   useSharedValue(0),
    total:       useSharedValue(0),
    fantasmaListo: useSharedValue(false), // la flotante ya se dibujó
  };
  // La tarjeta arrastrada se dibuja flotando FUERA de la lista y sigue solo al
  // dedo. Antes se movía adentro del contenido con translateY = dedo + scroll:
  // el scroll lo aplica Android (scrollTo) y el translateY Reanimated, y no
  // llegan en el mismo cuadro, así que temblaba mientras la lista se movía
  // sola; y si el dedo salía de la lista, la lista la recortaba y desaparecía.
  // En la lista queda su lugar (invisible) y las demás se corren igual que antes.
  const [fantasma, setFantasma] = useState(null);
  const fantasmaStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: arrastre.fantasmaTop.value }, { scale: 1.03 }],
  }));
  // Mientras el scroll automático está moviendo la lista, manda la posición
  // que él mismo pidió (los eventos llegan un cuadro tarde). Cuando no se está
  // moviendo solo, se usa la real: si la lista se movió por otra cosa, el hueco
  // se calcula con dónde está de verdad.
  const onScrollLista = useAnimatedScrollHandler((e) => {
    scrollRealSV.value = e.contentOffset.y;
    if (draggingIndexSV.value === -1) scrollYSV.value = e.contentOffset.y;
  });

  // Velocidad por tiempo (px/s), no por cuadro: igual de rápido aunque el
  // celular dibuje menos cuadros por segundo. Acelera fuerte cerca del borde.
  useFrameCallback((frame) => {
    const desde = draggingIndexSV.value;
    if (desde === -1 || acomodandoSV.value) { ultimoCuadroSV.value = 0; return; }
    const ZONA = 120;           // px desde cada borde donde empieza a moverse
    const VEL_MIN = 350;        // px/s apenas entra en la zona
    const VEL_MAX = 2200;       // px/s pegado al borde
    const top = arrastre.listaTop.value;
    const alto = arrastre.listaAlto.value;
    const y = arrastre.dedoY.value;
    let dir = 0;
    let fuerza = 0;
    if (y < top + ZONA)             { dir = -1; fuerza = (top + ZONA - y) / ZONA; }
    else if (y > top + alto - ZONA) { dir =  1; fuerza = (y - (top + alto - ZONA)) / ZONA; }
    if (dir === 0) {
      // Sin scroll automático: sincroniza con la posición real.
      if (scrollYSV.value !== scrollRealSV.value) {
        scrollYSV.value = scrollRealSV.value;
        hoverIndexSV.value = destinoDe(medidasSV.value, desde, arrastre.total.value,
          arrastre.fantasmaTop.value + scrollYSV.value - slotDe(medidasSV.value, desde).y);
      }
      return;
    }
    fuerza = Math.min(1, Math.max(0, fuerza));
    // Tiempo desde el último cuadro, calculado acá: timeSincePreviousFrame de
    // Reanimated a veces viene NEGATIVO (cuadros que llegan desordenados, medido
    // en el emulador: -0.5 a -5 ms). Con dt negativo la velocidad cambiaba de
    // signo y la lista iba un cuadro para el lado contrario y volvía: ese era
    // el temblor contra los bordes. Los cuadros desordenados se ignoran.
    const ts = frame.timestamp;
    const previo = ultimoCuadroSV.value;
    if (ts <= previo) return;
    ultimoCuadroSV.value = ts;
    if (previo === 0) return; // primer cuadro del arrastre: todavía no hay dt
    const dt = Math.min(0.05, (ts - previo) / 1000);
    const vel = dir * (VEL_MIN + (VEL_MAX - VEL_MIN) * fuerza * fuerza) * dt;
    const max = Math.max(0, contenidoHSV.value - alto);
    const nuevo = Math.min(max, Math.max(0, scrollYSV.value + vel));
    // Nunca para el lado contrario al del borde donde está el dedo.
    if (dir < 0 ? nuevo >= scrollYSV.value : nuevo <= scrollYSV.value) return;
    scrollYSV.value = nuevo;
    scrollTo(listaRef, 0, nuevo, false);
    hoverIndexSV.value = destinoDe(medidasSV.value, desde, arrastre.total.value,
      arrastre.fantasmaTop.value + nuevo - slotDe(medidasSV.value, desde).y);
  });
  // Track routine ID in a ref so repeated saves update the same document
  const routineIdRef = React.useRef(existingRoutine?.id ?? null);
  // Se avisa a los entrenadores una vez por visita al editor, no en cada Guardar.
  const avisadoRef = React.useRef(false);
  // Cómo estaba la rutina al abrir el editor: si al guardar quedó igual, no se avisa.
  const huellaInicialRef = React.useRef(huellaRutina(existingRoutine?.dias));

  const activeDay = days.find(d => d.id === activeDayId) ?? days[0];

  // ── Day management ──────────────────────────────────────────────────────────
  const addDay = useCallback(() => {
    if (days.length >= 6) return;
    const d = makeDay(days.length + 1);
    setDays(p => [...p, d]);
    setActiveDayId(d.id);
  }, [days.length]);

  const removeDay = useCallback((dayId) => {
    if (days.length === 1) return;
    Alert.alert('Eliminar día', '¿Eliminar este día y sus ejercicios?', [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar', style: 'destructive',
        onPress: () => setDays(p => {
          const filtered = p.filter(d => d.id !== dayId).map((d, i) => ({ ...d, numero: i + 1 }));
          setActiveDayId(filtered[0]?.id);
          return filtered;
        }),
      },
    ]);
  }, [days.length]);

  // ── Exercise management ─────────────────────────────────────────────────────
  const addExercise = useCallback((exercise) => {
    const agregar = () => {
      setDays(p => p.map(day => {
        if (day.id !== activeDayId) return day;
        // El mismo ejercicio puede ir más de una vez (ej.: otra observación u
        // otra carga). Cada tarjeta tiene su propio id, así que series, peso y
        // ✓ hecho no se pisan entre ellas.
        const slot = makeExerciseSlot(exercise, day.ejercicios.length + 1);
        return { ...day, ejercicios: [...day.ejercicios, slot] };
      }));
      setAddSheet(false);
    };
    // Si ya está en el día, se pregunta (puede ser sin querer).
    const dia = days.find(d => d.id === activeDayId);
    if (dia?.ejercicios.some(e => e.exerciseId === exercise.id)) {
      Alert.alert(
        'Ejercicio repetido',
        `Acabás de agregar un ejercicio que ya está agregado (${exercise.nombre}). ¿Continuar?`,
        [
          { text: 'Cancelar', style: 'cancel' },
          { text: 'Continuar', onPress: agregar },
        ],
      );
      return;
    }
    agregar();
  }, [activeDayId, days]);

  const deleteExercise = useCallback((slotId) => {
    setDays(p => p.map(day => {
      if (day.id !== activeDayId) return day;
      return {
        ...day,
        ejercicios: day.ejercicios
          .filter(e => e.id !== slotId)
          .map((e, i) => ({ ...e, orden: i + 1 })),
      };
    }));
  }, [activeDayId]);

  const updateExercise = useCallback((slotId, fields) => {
    setDays(p => p.map(day => {
      if (day.id !== activeDayId) return day;
      return {
        ...day,
        ejercicios: day.ejercicios.map(e => e.id === slotId ? { ...e, ...fields } : e),
      };
    }));
    setEditTarget(null);
  }, [activeDayId]);

  const reorderExercises = useCallback((fromIndex, toIndex) => {
    setDays(p => p.map(day => {
      if (day.id !== activeDayId) return day;
      const arr = [...day.ejercicios];
      const [item] = arr.splice(fromIndex, 1);
      arr.splice(toIndex, 0, item);
      return { ...day, ejercicios: arr.map((e, i) => ({ ...e, orden: i + 1 })) };
    }));
  }, [activeDayId]);

  // ── Save ────────────────────────────────────────────────────────────────────
  const handleSave = useCallback(async () => {
    const totalEx = days.reduce((s, d) => s + d.ejercicios.length, 0);
    if (totalEx === 0) { Alert.alert('Rutina vacía', 'Agregá al menos un ejercicio.'); return; }
    if (esPlantilla && !nombrePlantilla.trim()) { Alert.alert('Falta el nombre', 'Ponele un nombre a la rutina, ej: "Principiante 3 días".'); return; }
    setSaving(true);
    try {
      if (esPlantilla) {
        const id = await guardarPlantilla({
          id: routineIdRef.current,
          nombre: nombrePlantilla,
          dias: days,
          autorUid: user?.uid,
          autorNombre: user?.displayName ?? '',
        });
        routineIdRef.current = id;
        setSaved(true);
        setTimeout(() => setSaved(false), 2000);
        return;
      }
      const savedId = await saveRoutine({
        id:           routineIdRef.current,
        clienteId:    cliente?.uid,
        // Si el alumno edita la que le armó el entrenador, sigue figurando ese
        // entrenador y el mismo nombre.
        entrenadorId: esPropia && existingRoutine?.entrenadorId ? existingRoutine.entrenadorId : user?.uid,
        nombre:       existingRoutine?.nombre ?? (esPropia ? 'Mi rutina' : `Rutina de ${cliente.nombre ?? 'cliente'}`),
        dias:         days,
        creadaPor:    esPropia ? 'alumno' : 'entrenador',
        editadaPor:   esPropia ? 'alumno' : 'entrenador',
      });
      const eraNueva = !routineIdRef.current;
      routineIdRef.current = savedId;
      // Alguien se armó o modificó su propia rutina: aviso a los entrenadores
      // (a todos, también si es un entrenador; ver avisosService).
      const cambio = eraNueva || huellaRutina(days) !== huellaInicialRef.current;
      if (esPropia && cambio && !avisadoRef.current) {
        avisadoRef.current = true;
        avisarRutinaDelAlumno({ uid: cliente.uid, nombre: cliente.nombre, apellido: cliente.apellido, nueva: eraNueva });
      }
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      console.error('[saveRoutine]', err);
      Alert.alert('Error', 'No se pudo guardar. Verificá tu conexión.');
    } finally {
      setSaving(false);
    }
  }, [days, cliente, user, esPropia, esPlantilla, nombrePlantilla]);

  // Terminó el arrastre (la tarjeta ya llegó a su lugar). Si cambió el orden,
  // los desplazamientos se ponen en 0 en el mismo render en que cambia el orden
  // (useLayoutEffect de abajo): cada tarjeta queda donde estaba, sin salto.
  // La tarjeta flotante se saca en el mismo render en que la de la lista vuelve
  // a verse (ya en su lugar nuevo): no hay cuadro sin ninguna de las dos.
  const terminarArrastre = useCallback((desde, hasta) => {
    // Toque suave al soltarla en su lugar.
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light).catch(() => {});
    if (desde !== hasta) {
      resetPendienteRef.current = true;
      reorderExercises(desde, hasta);
    } else {
      draggingIndexSV.value = -1;
      hoverIndexSV.value    = -1;
      acomodandoSV.value    = false;
    }
    arrastre.fantasmaListo.value = false;
    setFantasma(null);
    setScrollEnabled(true);
  }, [reorderExercises]);

  const empezarArrastre = useCallback((slot) => {
    // Toque firme al agarrar la tarjeta.
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium).catch(() => {});
    setFantasma(slot);
    // En Android hace falta apagar el scroll de la lista; en iPhone cambiarlo
    // en pleno toque cancela el arrastre (ahí ya lo bloquea blocksExternalGesture).
    if (Platform.OS === 'android') setScrollEnabled(false);
  }, []);

  useLayoutEffect(() => {
    if (!resetPendienteRef.current) return;
    resetPendienteRef.current = false;
    draggingIndexSV.value = -1;
    hoverIndexSV.value    = -1;
    acomodandoSV.value    = false;
  }, [days]);

  const sortedExercises = useMemo(
    () => (activeDay?.ejercicios ?? []).slice().sort((a, b) => (a.orden ?? 0) - (b.orden ?? 0)),
    [activeDay]
  );

  return (
    <SafeAreaView style={styles.container} edges={['top']}>

      {/* ── Top bar: back + days + save — all in one compact row ── */}
      <View style={styles.topBar}>
        {/* Back */}
        <TouchableOpacity style={styles.backBtn} onPress={() => navigation.goBack()} hitSlop={8}>
          <Ionicons name="chevron-back" size={22} color={colors.text} />
        </TouchableOpacity>

        {/* Day tabs — horizontal scroll fills the remaining space */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.dayTabsScroll}
          contentContainerStyle={styles.dayTabsContent}
          keyboardShouldPersistTaps="handled"
        >
          {days.map(day => {
            const isActive = activeDayId === day.id;
            const count    = day.ejercicios?.length ?? 0;
            return (
              <TouchableOpacity
                key={day.id}
                style={[styles.dayTab, isActive && styles.dayTabActive]}
                onPress={() => setActiveDayId(day.id)}
              >
                <Text style={[styles.dayTabText, isActive && styles.dayTabTextActive]}>
                  Día {day.numero}
                </Text>
                {count > 0 && (
                  <View style={[styles.dayTabBadge, isActive && styles.dayTabBadgeActive]}>
                    <Text style={[styles.dayTabBadgeText, isActive && styles.dayTabBadgeTextActive]}>
                      {count}
                    </Text>
                  </View>
                )}
                {/* Delete button — only shown when more than 1 day */}
                {days.length > 1 && (
                  <TouchableOpacity
                    style={styles.dayTabClose}
                    onPress={() => removeDay(day.id)}
                    hitSlop={6}
                  >
                    <Ionicons
                      name="close"
                      size={11}
                      color={isActive ? colors.primary : colors.textTertiary}
                    />
                  </TouchableOpacity>
                )}
              </TouchableOpacity>
            );
          })}
          {/* Add day — hidden after 6 days */}
          {days.length < 6 && (
            <TouchableOpacity style={styles.addDayBtn} onPress={addDay}>
              <Ionicons name="add" size={16} color={colors.primary} />
            </TouchableOpacity>
          )}
        </ScrollView>

        {/* Save */}
        <TouchableOpacity style={[styles.saveBtn, saved && styles.saveBtnDone]} onPress={handleSave} disabled={saving || saved}>
          {saving
            ? <ActivityIndicator size="small" color={colors.textInverse} />
            : <Text style={styles.saveBtnText}>{saved ? '✓ Listo' : 'Guardar'}</Text>
          }
        </TouchableOpacity>
      </View>

      {/* Client name — compact subtitle line */}
      <Text style={styles.clientName} numberOfLines={1}>
        {esPlantilla ? 'Rutina del gym (plantilla)' : esPropia ? 'Tu rutina' : `${cliente?.nombre ?? ''} ${cliente?.apellido ?? ''}`}
      </Text>
      {esPlantilla && (
        <TextInput
          style={styles.nombrePlantilla}
          value={nombrePlantilla}
          onChangeText={setNombrePlantilla}
          placeholder='Nombre, ej: "Principiante 3 días"'
          placeholderTextColor={colors.textTertiary}
          maxLength={60}
        />
      )}

      {/* ── Exercise list ── */}
      <View style={styles.listScroll}>
      <GestureDetector gesture={scrollNativa}>
      <Animated.ScrollView
        ref={listaRef}
        style={styles.listScroll}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        scrollEnabled={scrollEnabled}
        onScroll={onScrollLista}
        scrollEventThrottle={16}
        overScrollMode="never"
        bounces={false}
        onContentSizeChange={(w, h) => { contenidoHSV.value = h; }}
      >
        {sortedExercises.length === 0 ? (
          <View style={styles.emptyDay}>
            <Ionicons name="barbell-outline" size={40} color={colors.textTertiary} />
            <Text style={styles.emptyDayText}>Sin ejercicios</Text>
            <Text style={styles.emptyDayHint}>Tocá + para agregar</Text>
          </View>
        ) : (
          sortedExercises.map((slot, index) => (
            <ExerciseCard
              key={slot.id}
              slot={slot}
              index={index}
              total={sortedExercises.length}
              colors={colors}
              styles={styles}
              hecho={!!hechosHoy[slot.id]}
              onEdit={() => setEditTarget(slot)}
              onDelete={() => deleteExercise(slot.id)}
              onDrop={terminarArrastre}
              onDragStart={empezarArrastre}
              draggingIndexSV={draggingIndexSV}
              hoverIndexSV={hoverIndexSV}
              medidasSV={medidasSV}
              acomodandoSV={acomodandoSV}
              listaRef={listaRef}
              scrollYSV={scrollYSV}
              arrastre={arrastre}
              scrollNativa={scrollNativa}
            />
          ))
        )}
        <View style={{ height: 100 }} />
      </Animated.ScrollView>
      </GestureDetector>

      {/* Tarjeta que se está arrastrando, flotando sobre la lista */}
      {fantasma && (
        <Animated.View
          pointerEvents="none"
          style={[styles.fantasma, fantasmaStyle]}
          onLayout={() => { arrastre.fantasmaListo.value = true; }}
        >
          <View style={styles.cardWrap}>
            <ContenidoTarjeta
              slot={fantasma}
              colors={colors}
              styles={styles}
              handle={(
                <View style={[styles.dragHandle, { backgroundColor: colors.primaryDim12 }]}>
                  <Ionicons name="reorder-three" size={22} color={colors.textTertiary} />
                </View>
              )}
            />
          </View>
        </Animated.View>
      )}
      </View>

      {/* ── Floating add button ── */}
      <TouchableOpacity
        style={[styles.fab, { bottom: insets.bottom + 24 }]}
        onPress={() => setAddSheet(true)}
        activeOpacity={0.85}
      >
        <Ionicons name="add" size={28} color={colors.textInverse} />
      </TouchableOpacity>

      {/* ── Add Exercise Modal ── */}
      <ExercisePickerModal
        visible={addSheetOpen}
        onDismiss={() => setAddSheet(false)}
        onSelect={addExercise}
        colors={colors}
      />

      {/* ── Edit Exercise Sheet ── */}
      {editTarget && (
        <EditExerciseSheet
          slot={editTarget}
          onDismiss={() => setEditTarget(null)}
          onSave={(fields) => updateExercise(editTarget.id, fields)}
          colors={colors}
        />
      )}
    </SafeAreaView>
  );
}

// ── Contenido de una tarjeta (lo usan la de la lista y la flotante) ─────────
// hecho: el alumno marcó este ejercicio con el ✓ hoy (lo ve el entrenador).
function ContenidoTarjeta({ slot, colors, styles, handle, onThumb, onEdit, onDelete, hecho }) {
  const exRef     = { exerciseId: slot.exerciseId, id: slot.id };
  const thumbUri  = getExerciseImage(exRef);
  const groupMeta = MUSCLE_GROUPS.find(g => g.id === slot.grupoMuscular);
  const ssColor   = colorSuperserie(slot.superserie);
  return (
    <>
      {handle}
      <View style={styles.cardBody}>
        <View style={styles.cardTopRow}>
          {/* Thumbnail — tap to see animated GIF */}
          <TouchableOpacity style={styles.cardThumb} onPress={onThumb} activeOpacity={0.8} disabled={!onThumb}>
            <Image source={{ uri: thumbUri }} style={styles.cardThumbImg} resizeMode="contain" />
          </TouchableOpacity>

          <View style={styles.cardNameWrap}>
            <Text style={styles.cardName} numberOfLines={1}>{slot.nombre}</Text>
            <View style={styles.cardPills}>
              {groupMeta && (
                <View style={styles.cardGroupPill}>
                  <Text style={styles.cardGroupText}>{groupMeta.label}</Text>
                </View>
              )}
              {ssColor && (
                <View style={[styles.cardGroupPill, { backgroundColor: ssColor + '2E', borderColor: ssColor }]}>
                  <Text style={[styles.cardGroupText, { color: ssColor }]}>{`Superserie ${slot.superserie}`}</Text>
                </View>
              )}
              {hecho && (
                <View style={[styles.cardGroupPill, { backgroundColor: VERDE_HECHO + '26', borderColor: VERDE_HECHO }]}>
                  <Text style={[styles.cardGroupText, { color: VERDE_HECHO }]}>✓ Hoy</Text>
                </View>
              )}
            </View>
          </View>
          <View style={styles.cardActions}>
            <TouchableOpacity style={styles.editBtn} onPress={onEdit} hitSlop={8} disabled={!onEdit}>
              <Ionicons name="create-outline" size={18} color={colors.primary} />
            </TouchableOpacity>
            <TouchableOpacity style={styles.deleteBtn} onPress={onDelete} hitSlop={8} disabled={!onDelete}>
              <Ionicons name="trash-outline" size={16} color="#E5302A" />
            </TouchableOpacity>
          </View>
        </View>

        <View style={styles.cardMetaRow}>
          <MetaPill icon="repeat-outline"  label={`${slot.series} series`}     colors={colors} styles={styles} />
          <MetaPill icon="barbell-outline" label={`${slot.repeticiones} reps`} colors={colors} styles={styles} />
          {slot.carga != null && (
            <MetaPill icon="scale-outline" label={`${slot.carga} kg`}          colors={colors} styles={styles} />
          )}
          {slot.descanso && (
            <MetaPill icon="timer-outline" label={`${slot.descanso}s`}         colors={colors} styles={styles} />
          )}
        </View>

        {!!slot.observaciones && (
          <Text style={styles.cardObs} numberOfLines={1}>{slot.observaciones}</Text>
        )}
      </View>
    </>
  );
}

// ── Exercise Card (drag-to-reorder + delete button) ──────────────────────────
function ExerciseCard({ slot, index, total, colors, styles, hecho, onEdit, onDelete, onDrop, onDragStart, draggingIndexSV, hoverIndexSV, medidasSV, acomodandoSV, listaRef, scrollYSV, arrastre, scrollNativa }) {
  const tarjetaRef = useAnimatedRef();

  // Se mide la vista de afuera (sin transform) y se descuenta el margen.
  const medir = useCallback((e) => {
    const { y, height } = e.nativeEvent.layout;
    medidasSV.value = { ...medidasSV.value, [index]: { y, h: height - CARD_GAP } };
  }, [index]);

  // Suelta (o cancelada): la flotante se desliza hasta su lugar en la lista y
  // recién ahí cambia el orden.
  const soltar = (destino) => {
    'worklet';
    acomodandoSV.value = true;
    hoverIndexSV.value = destino;
    const m = medidasSV.value;
    const o = slotDe(m, index);
    const d = slotDe(m, destino);
    const topContenido = destino > index ? d.y + d.h - o.h : destino < index ? d.y : o.y;
    arrastre.fantasmaTop.value = withTiming(
      topContenido - scrollYSV.value,
      { duration: 170, easing: Easing.out(Easing.cubic) },
      () => { runOnJS(onDrop)(index, destino); },
    );
  };

  // El gesto se arma una sola vez (useMemo). Si se volvía a crear en cada
  // redibujo, en iPhone el redibujo que muestra la tarjeta flotante lo
  // cancelaba en pleno arrastre y la tarjeta "se soltaba sola".
  const dragGesture = useMemo(() => Gesture.Pan()
    .activateAfterLongPress(300)
    // Mientras se arrastra, la lista no puede scrollear por su cuenta (el
    // scroll lo maneja el scroll automático). Si el dedo se mueve antes de los
    // 300 ms, el arrastre falla y la lista scrollea normal.
    .blocksExternalGesture(scrollNativa)
    .onStart((e) => {
      if (acomodandoSV.value) return;
      const lista = measure(listaRef);
      const tarjeta = measure(tarjetaRef);
      if (!lista || !tarjeta) return;
      arrastre.listaTop.value    = lista.pageY;
      arrastre.listaAlto.value   = lista.height;
      arrastre.agarre.value      = e.absoluteY - tarjeta.pageY;
      arrastre.fantasmaTop.value = tarjeta.pageY - lista.pageY;
      arrastre.dedoY.value       = e.absoluteY;
      arrastre.total.value       = total;
      draggingIndexSV.value = index;
      hoverIndexSV.value    = index;
      runOnJS(onDragStart)(slot);
    })
    .onUpdate((e) => {
      if (draggingIndexSV.value !== index || acomodandoSV.value) return;
      const alto = slotDe(medidasSV.value, index).h;
      arrastre.dedoY.value = e.absoluteY;
      // Sigue al dedo, pero sin salirse de la lista.
      arrastre.fantasmaTop.value = Math.min(
        Math.max(0, e.absoluteY - arrastre.agarre.value - arrastre.listaTop.value),
        Math.max(0, arrastre.listaAlto.value - alto),
      );
      hoverIndexSV.value = destinoDe(medidasSV.value, index, total,
        arrastre.fantasmaTop.value + scrollYSV.value - slotDe(medidasSV.value, index).y);
    })
    .onEnd(() => {
      if (draggingIndexSV.value !== index || acomodandoSV.value) return;
      soltar(hoverIndexSV.value);
    })
    .onFinalize(() => {
      // Cancelado (sin onEnd): vuelve a su lugar.
      if (draggingIndexSV.value !== index || acomodandoSV.value) return;
      soltar(index);
    }), [index, total, slot, onDragStart, onDrop, scrollNativa]);

  // La original se oculta desde el hilo de la UI apenas la flotante está
  // dibujada (no con estado de React: eso redibujaba la tarjeta que tiene el
  // gesto). 0.01 y no 0: en iPhone una vista con opacidad 0 deja de recibir
  // el toque.
  const ocultaStyle = useAnimatedStyle(() => ({
    opacity: draggingIndexSV.value === index && arrastre.fantasmaListo.value ? 0.01 : 1,
  }));

  const shiftSV    = useSharedValue(0);
  const opacidadSV = useSharedValue(1);

  useAnimatedReaction(() => {
    const desde = draggingIndexSV.value;
    const hasta = hoverIndexSV.value;
    let shift = 0;
    if (desde !== -1 && hasta !== -1 && desde !== index) {
      // Las de en medio se corren lo que ocupa la tarjeta arrastrada.
      const paso = slotDe(medidasSV.value, desde).h + CARD_GAP;
      if (desde < hasta && index > desde && index <= hasta) shift = -paso;      // para abajo: suben
      else if (desde > hasta && index < desde && index >= hasta) shift = paso;  // para arriba: bajan
    }
    return { shift, activo: desde !== -1, yo: desde === index };
  }, (act, prev) => {
    if (!prev || act.shift !== prev.shift || act.activo !== prev.activo) {
      // Durante el arrastre, resorte suave. Al terminar (cambió el orden) va a
      // 0 al instante: la tarjeta ya está en su lugar nuevo.
      shiftSV.value = act.activo ? withSpring(act.shift, { damping: 22, stiffness: 260, mass: 0.9 }) : act.shift;
    }
    const atenuada = act.activo && !act.yo;
    if (!prev || atenuada !== (prev.activo && !prev.yo)) {
      opacidadSV.value = withTiming(atenuada ? 0.55 : 1, { duration: 160 });
    }
  });

  // Solo transform y opacidad: nada que cambie el layout.
  const cardStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: shiftSV.value }],
    opacity:   opacidadSV.value,
  }));

  const handleDelete = () => {
    Alert.alert(
      'Eliminar ejercicio',
      `¿Eliminar "${slot.nombre}" de este día?`,
      [
        { text: 'Cancelar', style: 'cancel' },
        { text: 'Eliminar', style: 'destructive', onPress: onDelete },
      ]
    );
  };

  const [gifOpen, setGifOpen] = useState(false);
  const exRef    = { exerciseId: slot.exerciseId, id: slot.id };
  const thumbUri = getExerciseImage(exRef);
  const gifUri   = getExerciseGif(exRef) ?? thumbUri;

  return (
    <>
      {/* Afuera: sin transform, para medir. Mientras se arrastra queda invisible
          (en su lugar se ve la tarjeta flotante). */}
      <Animated.View ref={tarjetaRef} onLayout={medir} style={ocultaStyle}>
        <Animated.View style={[styles.cardWrap, cardStyle]}>
          <ContenidoTarjeta
            slot={slot}
            colors={colors}
            styles={styles}
            onThumb={() => setGifOpen(true)}
            onEdit={onEdit}
            onDelete={handleDelete}
            hecho={hecho}
            handle={(
              <GestureDetector gesture={dragGesture}>
                <View style={[styles.dragHandle, { backgroundColor: colors.surfaceContainerHigh }]}>
                  <Ionicons name="reorder-three" size={22} color={colors.textTertiary} />
                </View>
              </GestureDetector>
            )}
          />
        </Animated.View>
      </Animated.View>

      {/* GIF preview modal */}
      {gifOpen && (
        <Modal transparent visible animationType="fade" onRequestClose={() => setGifOpen(false)} statusBarTranslucent navigationBarTranslucent>
          <Pressable style={gifSt.backdrop} onPress={() => setGifOpen(false)}>
            <Pressable style={gifSt.card} onPress={() => {}}>
              <View style={gifSt.imgWrap}>
                <Image source={{ uri: gifUri }} style={gifSt.img} resizeMode="contain" />
              </View>
              <Text style={gifSt.name} numberOfLines={2}>{slot.nombre}</Text>
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </>
  );
}

function MetaPill({ icon, label, colors, styles }) {
  return (
    <View style={styles.metaPill}>
      <Ionicons name={icon} size={11} color={colors.primary} />
      <Text style={styles.metaPillText}>{label}</Text>
    </View>
  );
}


// ── Exercise Picker — centered modal with scale+fade animation ─────────────────
function ExercisePickerModal({ visible, onDismiss, onSelect, colors }) {
  const { height: screenH } = useWindowDimensions();
  const [mounted, setMounted]         = useState(visible);
  const [search, setSearch]           = useState('');
  const [activeGroup, setActiveGroup] = useState(null);
  const [gifItem, setGifItem]         = useState(null);
  const scale   = useSharedValue(0.9);
  const opacity = useSharedValue(0);

  useEffect(() => {
    if (visible) {
      setMounted(true);
      scale.value   = withSpring(1,   { damping: 18, stiffness: 280 });
      opacity.value = withTiming(1,   { duration: 220 });
    } else if (mounted) {
      scale.value   = withSpring(0.95, { damping: 18, stiffness: 280 });
      opacity.value = withTiming(0,    { duration: 200 }, (done) => {
        if (done) runOnJS(setMounted)(false);
      });
    }
  }, [visible]);

  const modalAnim = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const filteredExercises = useMemo(() => {
    const q = normalizeSearch(search.trim());
    if (q) return EXERCISES.filter(e => normalizeSearch(e.nombre).includes(q));
    if (activeGroup) return EXERCISES_BY_GROUP[activeGroup] ?? [];
    return [];
  }, [search, activeGroup]);

  const showList = search.length > 0 || activeGroup !== null;

  if (!mounted) return null;

  return (
    <Modal transparent visible animationType="none" onRequestClose={onDismiss} statusBarTranslucent navigationBarTranslucent>
      {/* Outer Pressable = full-screen backdrop + dismiss handler */}
      <Pressable
        style={[pmSt.backdrop, { backgroundColor: 'rgba(0,0,0,0.72)' }]}
        onPress={onDismiss}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={pmSt.kav}
        >
          {/* Inner Pressable claims the touch so backdrop doesn't fire when tapping card */}
          <Pressable style={pmSt.cardWrap} onPress={() => {}}>
            <Animated.View
              style={[pmSt.card, { backgroundColor: colors.surfaceContainer, maxHeight: screenH * 0.70 }, modalAnim]}
            >
              {/* Header */}
              <View style={pmSt.cardHeader}>
                <Text style={[pmSt.cardTitle, { color: colors.text }]}>Agregar ejercicio</Text>
                <TouchableOpacity onPress={onDismiss} hitSlop={10}>
                  <Ionicons name="close-circle" size={22} color={colors.textTertiary} />
                </TouchableOpacity>
              </View>

              {/* Search */}
              <View style={[pmSt.searchRow, { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.borderLight }]}>
                <Ionicons name="search-outline" size={14} color={colors.textTertiary} />
                <TextInput
                  style={[pmSt.searchInput, { color: colors.text }]}
                  placeholder="Buscar ejercicio…"
                  placeholderTextColor={colors.textTertiary}
                  value={search}
                  onChangeText={v => { setSearch(v); setActiveGroup(null); }}
                  autoCapitalize="none"
                  autoCorrect={false}
                />
                {search.length > 0 && (
                  <TouchableOpacity onPress={() => { setSearch(''); setActiveGroup(null); }}>
                    <Ionicons name="close-circle" size={14} color={colors.textTertiary} />
                  </TouchableOpacity>
                )}
              </View>

              {/* Category chips */}
              {!search && (
                <View style={pmSt.chipRow}>
                  {MUSCLE_GROUPS.map(g => {
                    const active = activeGroup === g.id;
                    return (
                      <TouchableOpacity
                        key={g.id}
                        style={[pmSt.chip, {
                          backgroundColor: active ? colors.primaryDim12 : colors.surfaceContainerHigh,
                          borderColor: active ? colors.primary : 'transparent',
                        }]}
                        onPress={() => setActiveGroup(p => p === g.id ? null : g.id)}
                      >
                        <Ionicons name={g.icon} size={11} color={active ? colors.primary : colors.textSecondary} />
                        <Text style={[pmSt.chipText, { color: active ? colors.primary : colors.textSecondary }]}>
                          {g.label}
                        </Text>
                        {/* Cartelito "¡Nuevo!" de los grupos recién agregados (se va solo) */}
                        {grupoEsNuevo(g.id) && (
                          <View style={pmSt.nuevo}><Text style={pmSt.nuevoTexto}>¡NUEVO!</Text></View>
                        )}
                      </TouchableOpacity>
                    );
                  })}
                </View>
              )}

              {/* Results */}
              {showList ? (
                <FlatList
                  data={filteredExercises}
                  keyExtractor={item => item.id}
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={false}
                  style={{ maxHeight: screenH * 0.38 }}
                  ListEmptyComponent={
                    <Text style={[pmSt.empty, { color: colors.textTertiary }]}>Sin resultados</Text>
                  }
                  renderItem={({ item }) => (
                    <View style={[pmSt.exRow, { borderBottomColor: colors.borderLight }]}>
                      <TouchableOpacity
                        style={pmSt.exThumb}
                        onPress={() => setGifItem(item)}
                        activeOpacity={0.8}
                      >
                        <Image source={{ uri: getExerciseImage(item) }} style={pmSt.exThumbImg} resizeMode="contain" />
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={pmSt.exInfo}
                        onPress={() => { setSearch(''); setActiveGroup(null); onSelect(item); }}
                        activeOpacity={0.7}
                      >
                        <Text style={[pmSt.exName, { color: colors.text }]}>{item.nombre}</Text>
                        <Text style={[pmSt.exMeta, { color: colors.textTertiary }]}>{item.maquina}</Text>
                      </TouchableOpacity>
                      <TouchableOpacity
                        style={[pmSt.addBtn, { backgroundColor: colors.primaryDim12 }]}
                        onPress={() => { setSearch(''); setActiveGroup(null); onSelect(item); }}
                        activeOpacity={0.7}
                      >
                        <Ionicons name="add" size={16} color={colors.primary} />
                      </TouchableOpacity>
                    </View>
                  )}
                />
              ) : (
                <View style={pmSt.hint}>
                  <Text style={[pmSt.hintText, { color: colors.textTertiary }]}>
                    Buscá por nombre o elegí una categoría
                  </Text>
                </View>
              )}
            </Animated.View>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>

      {/* GIF preview — stacks on top of the picker */}
      {gifItem && (
        <Modal transparent visible animationType="fade" onRequestClose={() => setGifItem(null)} statusBarTranslucent navigationBarTranslucent>
          <Pressable style={gifSt.backdrop} onPress={() => setGifItem(null)}>
            <Pressable style={gifSt.card} onPress={() => {}}>
              <View style={gifSt.imgWrap}>
                <Image
                  source={{ uri: getExerciseGif(gifItem) ?? getExerciseImage(gifItem) }}
                  style={gifSt.img}
                  resizeMode="contain"
                />
              </View>
              <Text style={gifSt.name} numberOfLines={2}>{gifItem.nombre}</Text>
            </Pressable>
          </Pressable>
        </Modal>
      )}
    </Modal>
  );
}

const pmSt = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  kav: {
    width: '100%',
    alignItems: 'center',
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  cardWrap: { width: '100%' },
  card: {
    width: '100%',
    borderRadius: 24,
    padding: 20,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOpacity: 0.45,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 10 },
    elevation: 18,
  },
  cardHeader: {
    flexDirection: 'row', alignItems: 'center',
    justifyContent: 'space-between', marginBottom: 14,
  },
  cardTitle: { fontSize: 17, fontWeight: '900', letterSpacing: -0.3 },
  searchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 12, borderWidth: 1,
    paddingHorizontal: 12, height: 38, marginBottom: 10,
  },
  searchInput: { flex: 1, fontSize: 14 },
  chipRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 10,
  },
  chip: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 6,
    borderRadius: 20, borderWidth: 1.5,
  },
  chipText: { fontSize: 11, fontWeight: '700' },
  nuevo: {
    marginLeft: 3, paddingHorizontal: 5, paddingVertical: 1, borderRadius: 6,
    backgroundColor: '#e0409a',
  },
  nuevoTexto: { color: '#fff', fontSize: 8, fontWeight: '900', letterSpacing: 0.3 },
  exRow: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 10, borderBottomWidth: 1, gap: 10,
  },
  exThumb: {
    width: 44, height: 44, borderRadius: 8,
    backgroundColor: '#fff', overflow: 'hidden', flexShrink: 0,
  },
  exThumbImg: { width: '100%', height: '100%' },
  exInfo: { flex: 1 },
  exName:  { fontSize: 14, fontWeight: '700', marginBottom: 1 },
  exMeta:  { fontSize: 11 },
  addBtn: {
    width: 28, height: 28, borderRadius: 8,
    alignItems: 'center', justifyContent: 'center',
  },
  empty:    { textAlign: 'center', paddingVertical: 20, fontSize: 13 },
  hint:     { paddingVertical: 20, alignItems: 'center' },
  hintText: { fontSize: 13 },
});

const gifSt = StyleSheet.create({
  backdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.88)',
    alignItems: 'center', justifyContent: 'center',
    padding: 24,
  },
  card: {
    width: '100%', borderRadius: 20, overflow: 'hidden',
    backgroundColor: '#111',
  },
  imgWrap: { height: 280, backgroundColor: '#fff' },
  img: { width: '100%', height: '100%' },
  name: {
    fontSize: 15, fontWeight: '800', color: '#fff',
    paddingHorizontal: 16, paddingVertical: 14,
    textAlign: 'center',
  },
});

// ── Edit Exercise Sheet — same centered modal as ExercisePickerModal ──────────
function EditExerciseSheet({ slot, onDismiss, onSave, colors }) {
  const { height: screenH } = useWindowDimensions();
  const scale   = useSharedValue(0.9);
  const opacity = useSharedValue(0);

  const [form, setForm] = useState({
    series:        slot.series?.toString()        ?? '4',
    repeticiones:  slot.repeticiones?.toString()  ?? '12',
    carga:         slot.carga != null ? slot.carga.toString() : '',
    descanso:      slot.descanso?.toString()      ?? '90',
    observaciones: slot.observaciones             ?? '',
    superserie:    slot.superserie                ?? null,
  });

  useEffect(() => {
    scale.value   = withSpring(1,  { damping: 18, stiffness: 280 });
    opacity.value = withTiming(1,  { duration: 220 });
  }, []);

  const modalAnim = useAnimatedStyle(() => ({
    transform: [{ scale: scale.value }],
    opacity: opacity.value,
  }));

  const set = (key, val) => setForm(p => ({ ...p, [key]: val }));

  const handleSave = () => {
    onSave({
      series:        parseInt(form.series)        || 4,
      repeticiones:  parseInt(form.repeticiones)  || 12,
      carga:         form.carga ? parseFloat(form.carga) : null,
      descanso:      parseInt(form.descanso)      || 90,
      observaciones: form.observaciones,
      superserie:    form.superserie ?? null,
    });
  };

  const dismiss = () => {
    scale.value   = withSpring(0.95, { damping: 18, stiffness: 280 });
    opacity.value = withTiming(0, { duration: 200 }, (done) => {
      if (done) runOnJS(onDismiss)();
    });
  };

  return (
    <Modal transparent visible animationType="none" onRequestClose={dismiss} statusBarTranslucent navigationBarTranslucent>
      <Pressable
        style={[pmSt.backdrop, { backgroundColor: 'rgba(0,0,0,0.72)' }]}
        onPress={dismiss}
      >
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={pmSt.kav}
        >
          <Pressable style={pmSt.cardWrap} onPress={() => {}}>
            <Animated.View
              style={[pmSt.card, { backgroundColor: colors.surfaceContainer, maxHeight: screenH * 0.70 }, modalAnim]}
            >
              {/* Header */}
              <View style={pmSt.cardHeader}>
                <Text style={[editSt.title, { color: colors.text, marginBottom: 0, flex: 1, marginRight: 8 }]} numberOfLines={1}>
                  {slot.nombre}
                </Text>
                <TouchableOpacity onPress={dismiss} hitSlop={10}>
                  <Ionicons name="close-circle" size={22} color={colors.textTertiary} />
                </TouchableOpacity>
              </View>

              {/* Numeric fields */}
              <View style={editSt.row}>
                <EditField label="Series"     value={form.series}       onChangeText={v => set('series', v)}       keyboard="numeric"      colors={colors} />
                <EditField label="Reps"       value={form.repeticiones} onChangeText={v => set('repeticiones', v)} keyboard="numeric"      colors={colors} />
                <EditField label="Carga kg"   value={form.carga}        onChangeText={v => set('carga', v)}        keyboard="decimal-pad"  placeholder="—" colors={colors} />
                <EditField label="Descanso s" value={form.descanso}     onChangeText={v => set('descanso', v)}     keyboard="numeric"      colors={colors} />
              </View>

              {/* Observaciones */}
              <Text style={[editSt.label, { color: colors.textTertiary }]}>Observaciones</Text>
              <TextInput
                style={[editSt.obsInput, { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.borderLight, color: colors.text }]}
                value={form.observaciones}
                onChangeText={v => set('observaciones', v)}
                placeholder="Notas para el cliente…"
                placeholderTextColor={colors.textTertiary}
                multiline
                numberOfLines={3}
              />

              {/* Superserie: misma letra = se hacen seguidos (2 o más) */}
              <Text style={[editSt.label, { color: colors.textTertiary, marginTop: 12 }]}>Superserie</Text>
              <View style={editSt.ssFila}>
                {[{ letra: null, color: null }, ...SUPERSERIES].map((s) => {
                  const elegido = (form.superserie ?? null) === s.letra;
                  const c = s.color ?? colors.textTertiary;
                  return (
                    <TouchableOpacity
                      key={s.letra ?? 'no'}
                      onPress={() => set('superserie', s.letra)}
                      activeOpacity={0.8}
                      style={[editSt.ssChip, { borderColor: elegido ? c : colors.borderLight, backgroundColor: elegido ? c + '2E' : 'transparent' }]}
                    >
                      <Text style={[editSt.ssChipText, { color: elegido ? c : colors.textSecondary }]}>{s.letra ?? 'No'}</Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
              <Text style={[editSt.ssAyuda, { color: colors.textTertiary }]}>
                Poné la misma letra en los ejercicios que van juntos (2 o más).
              </Text>

              {/* Actions */}
              <View style={editSt.actions}>
                <TouchableOpacity style={[editSt.cancelBtn, { borderColor: colors.borderLight }]} onPress={dismiss}>
                  <Text style={[editSt.cancelText, { color: colors.textSecondary }]}>Cancelar</Text>
                </TouchableOpacity>
                <TouchableOpacity style={[editSt.saveBtn, { backgroundColor: colors.primary }]} onPress={handleSave}>
                  <Text style={[editSt.saveText, { color: colors.textInverse }]}>Guardar</Text>
                </TouchableOpacity>
              </View>
            </Animated.View>
          </Pressable>
        </KeyboardAvoidingView>
      </Pressable>
    </Modal>
  );
}

function EditField({ label, value, onChangeText, keyboard, placeholder, colors }) {
  return (
    <View style={editSt.field}>
      <Text style={[editSt.label, { color: colors.textTertiary }]}>{label}</Text>
      <TextInput
        style={[editSt.input, { backgroundColor: colors.surfaceContainerHigh, borderColor: colors.borderLight, color: colors.text }]}
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboard}
        placeholder={placeholder ?? '0'}
        placeholderTextColor={colors.textTertiary}
        selectTextOnFocus
        textAlign="center"
      />
    </View>
  );
}

const editSt = StyleSheet.create({
  ssFila:     { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  ssChip:     { minWidth: 40, paddingHorizontal: 12, paddingVertical: 7, borderRadius: 999, borderWidth: 1.5, alignItems: 'center' },
  ssChipText: { fontSize: 13, fontWeight: '800' },
  ssAyuda:    { fontSize: 11, marginTop: 6 },
  title: {
    fontSize: typography.sizes.lg, fontWeight: typography.weights.black,
    marginBottom: spacing.lg,
  },
  row: { flexDirection: 'row', gap: 8, marginBottom: spacing.lg },
  field: { flex: 1 },
  label: { fontSize: 10, fontWeight: '700', letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 4 },
  input: {
    borderRadius: radius.lg, borderWidth: 1,
    paddingVertical: 10, fontSize: typography.sizes.base,
    fontWeight: typography.weights.bold,
  },
  obsInput: {
    borderRadius: radius.lg, borderWidth: 1,
    padding: 12, fontSize: typography.sizes.sm,
    minHeight: 72, textAlignVertical: 'top',
    marginBottom: spacing.lg,
  },
  actions: { flexDirection: 'row', gap: 12 },
  cancelBtn: {
    flex: 1, borderWidth: 1, borderRadius: radius.full,
    paddingVertical: 14, alignItems: 'center',
  },
  cancelText: { fontSize: typography.sizes.base, fontWeight: '600' },
  saveBtn: {
    flex: 2, borderRadius: radius.full,
    paddingVertical: 14, alignItems: 'center',
  },
  saveText: { fontSize: typography.sizes.base, fontWeight: typography.weights.bold },
});

// ── Styles ────────────────────────────────────────────────────────────────────
function makeStyles(colors) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: colors.background },

    // Header
    // ── Top bar: back + day tabs + save in one flex row ──────────────────────
    topBar: {
      flexDirection: 'row', alignItems: 'center',
      paddingLeft: spacing.md, paddingRight: spacing.md,
      paddingTop: 6, paddingBottom: 6,
      gap: spacing.sm,
    },
    backBtn: {
      width: 36, height: 36, borderRadius: 18,
      backgroundColor: colors.surfaceContainerHigh,
      alignItems: 'center', justifyContent: 'center',
      flexShrink: 0,
    },
    dayTabsScroll: { flex: 1 },
    dayTabsContent: {
      flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 2,
    },
    dayTab: {
      flexDirection: 'row', alignItems: 'center', gap: 5,
      paddingHorizontal: 10, paddingVertical: 7,
      borderRadius: radius.full, borderWidth: 1.5,
      backgroundColor: colors.surfaceContainerHigh,
      borderColor: 'transparent',
    },
    dayTabActive: {
      backgroundColor: colors.primaryDim12, borderColor: colors.primary,
    },
    dayTabText: {
      fontSize: typography.sizes.sm, fontWeight: '700', color: colors.textSecondary,
    },
    dayTabTextActive: { color: colors.primary },
    dayTabBadge: {
      width: 16, height: 16, borderRadius: 8,
      backgroundColor: colors.surfaceContainer,
      alignItems: 'center', justifyContent: 'center',
    },
    dayTabBadgeActive: { backgroundColor: colors.primary },
    dayTabBadgeText: { fontSize: 9, fontWeight: '800', color: colors.textTertiary },
    dayTabBadgeTextActive: { color: colors.textInverse },
    dayTabClose: {
      width: 16, height: 16, borderRadius: 8,
      alignItems: 'center', justifyContent: 'center',
    },
    addDayBtn: {
      width: 30, height: 30, borderRadius: 15,
      backgroundColor: colors.surfaceContainerHigh,
      borderWidth: 1.5, borderColor: colors.borderLight,
      alignItems: 'center', justifyContent: 'center',
      flexShrink: 0,
    },
    saveBtn: {
      backgroundColor: colors.primary, borderRadius: radius.full,
      paddingHorizontal: 14, paddingVertical: 8,
      alignItems: 'center', flexShrink: 0,
    },
    saveBtnDone: {
      backgroundColor: '#2e7d32',
    },
    saveBtnText: {
      fontSize: typography.sizes.sm, fontWeight: typography.weights.bold, color: colors.textInverse,
    },

    // Client name subtitle
    nombrePlantilla: {
      marginHorizontal: spacing.lg, marginBottom: spacing.sm,
      paddingHorizontal: spacing.md, paddingVertical: 10,
      borderRadius: radius.lg, borderWidth: 1, borderColor: colors.border,
      backgroundColor: colors.surfaceContainer,
      color: colors.text, fontSize: typography.sizes.md, fontWeight: '700',
    },
    clientName: {
      fontSize: typography.sizes.xs, color: colors.primary,
      fontWeight: '700', letterSpacing: 0.3,
      paddingHorizontal: spacing.lg,
      paddingBottom: 8,
    },

    // List
    listScroll: { flex: 1 },
    // Tarjeta flotante mientras se arrastra (encima de la lista, mismo ancho).
    fantasma: {
      position: 'absolute', top: 0, left: spacing.lg, right: spacing.lg,
      zIndex: 100, elevation: 12,
      shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 18, shadowOffset: { width: 0, height: 8 },
    },
    tarjetaOculta: { opacity: 0 },
    listContent: { paddingHorizontal: spacing.lg, paddingTop: 4 },

    // Empty state
    emptyDay: {
      alignItems: 'center', paddingVertical: 60, gap: 10,
    },
    emptyDayText: {
      fontSize: typography.sizes.xl, fontWeight: typography.weights.black, color: colors.textTertiary,
    },
    emptyDayHint: {
      fontSize: typography.sizes.sm, color: colors.textTertiary,
    },

    // Exercise card
    cardWrap: {
      marginBottom: 6, borderRadius: radius.xl,
      flexDirection: 'row', alignItems: 'stretch',
    },
    dragHandle: {
      width: 44, alignItems: 'center', justifyContent: 'center',
      borderTopLeftRadius: radius.xl, borderBottomLeftRadius: radius.xl,
    },
    cardBody: {
      flex: 1, backgroundColor: colors.surfaceContainer,
      borderTopWidth: 1, borderBottomWidth: 1, borderRightWidth: 1,
      borderColor: colors.borderLight,
      borderTopRightRadius: radius.xl, borderBottomRightRadius: radius.xl,
      padding: spacing.md, gap: 8,
    },
    cardTopRow: {
      flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 10,
    },
    cardThumb: {
      width: 52, height: 52, borderRadius: 10,
      backgroundColor: '#fff', overflow: 'hidden', flexShrink: 0,
    },
    cardThumbImg: { width: '100%', height: '100%' },
    cardNameWrap: { flex: 1, gap: 4 },
    cardName: {
      fontSize: typography.sizes.base, fontWeight: typography.weights.black, color: colors.text,
    },
    cardPills: { flexDirection: 'row', flexWrap: 'wrap', gap: 4 },
    cardGroupPill: {
      alignSelf: 'flex-start',
      borderWidth: 1, borderColor: 'transparent',
      backgroundColor: colors.primaryDim12,
      paddingHorizontal: 7, paddingVertical: 2,
      borderRadius: radius.md,
    },
    cardGroupText: {
      fontSize: 10, fontWeight: '700', color: colors.primary, letterSpacing: 0.3,
    },
    cardActions: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
    },
    editBtn: { padding: 4 },
    deleteBtn: { padding: 4 },
    cardMetaRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    metaPill: {
      flexDirection: 'row', alignItems: 'center', gap: 4,
      backgroundColor: colors.surfaceContainerHigh,
      paddingHorizontal: 8, paddingVertical: 4, borderRadius: radius.md,
    },
    metaPillText: {
      fontSize: typography.sizes.xs, fontWeight: '700', color: colors.textSecondary,
    },
    cardObs: {
      fontSize: typography.sizes.xs, color: colors.textTertiary, fontStyle: 'italic',
    },

    // FAB
    fab: {
      position: 'absolute', right: spacing.xl,
      width: 56, height: 56, borderRadius: 28,
      backgroundColor: colors.primary,
      alignItems: 'center', justifyContent: 'center',
      shadowColor: colors.primary, shadowOpacity: 0.5,
      shadowRadius: 14, shadowOffset: { width: 0, height: 4 },
      elevation: 8,
    },
  });
}
