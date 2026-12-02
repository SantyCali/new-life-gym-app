/**
 * PremiumTabBar — Custom animated bottom navigation.
 *
 * Unified iOS + Android — single code path, no Platform.select for behavior.
 *
 * COLOR REACTIVITY
 * ─────────────────
 * useAnimatedProps worklets only re-run when a referenced SharedValue changes.
 * Plain JS closure strings (colors.primary) captured at render time become
 * stale after a theme switch unless position also moves. Fix: store colors in
 * SharedValues and update them via useEffect. Direct SharedValue assignment
 * triggers a synchronous UI-thread re-run so icons update immediately.
 *
 * GESTURE COEXISTENCE ON iOS
 * ───────────────────────────
 * RN Pressable uses the native UIGestureRecognizer system, which is exclusive
 * on iOS: the first recognizer to activate consumes the touch, blocking the
 * parent RNGH Pan gesture from ever starting.
 * Fix: use Gesture.Tap() inside a nested GestureDetector. Both the outer Pan
 * and inner Tap live in the RNGH recognizer tree, which uses a cooperative
 * model that lets hold-then-drag work identically on iOS and Android.
 *
 * API MODERNISATION
 * ─────────────────
 * • TouchableOpacity from RNGH → deprecated → Gesture.Tap() + GestureDetector
 * • runOnJS → deprecated in Reanimated v4; JS functions can be called directly
 *   from worklets — the runtime handles thread bridging automatically.
 */

import { useEffect, useCallback } from 'react';
import { View, StyleSheet, Dimensions, Platform } from 'react-native';
import * as Haptics from 'expo-haptics';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';
import { USAR_TABS_NATIVAS } from './tabsNativas';

const useAlturaBarraNativa = USAR_TABS_NATIVAS
  ? require('react-native-bottom-tabs').useBottomTabBarHeight
  : () => 0;
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  withTiming,
  withSequence,
  interpolate,
  Extrapolation,
  Easing,
  runOnJS,
} from 'react-native-reanimated';
import { useTheme } from '../context/ThemeContext';

// Barra flotante: una "pastilla" separada de los bordes de la pantalla.
const { width: SW } = Dimensions.get('window');
const N       = 4;
const PILL_M  = 16;                 // margen a los costados de la pantalla
const PILL_P  = 6;                  // relleno interno de la pastilla
const TAB_W   = (SW - 2 * PILL_M - 2 * PILL_P) / N;
// Pastilla de color detrás de la pestaña activa: separada 4 px de los
// costados de la pestaña y 7 px de arriba y abajo de la barra.
const IND_MARGEN_X = 4;
const IND_MARGEN_Y = 7;
const PILL_H  = 68;
const PAD_TOP = 6;
const padAbajo = (insets) => insets.bottom + (Platform.OS === 'ios' ? 4 : 10);

// Espacio que tienen que dejar al final las pantallas con pestañas, para que
// lo último no quede tapado por la barra (que flota encima del contenido).
export function useEspacioBarra() {
  const insets = useSafeAreaInsets();
  // Barra nativa de iPhone: su altura la da la propia librería.
  // (USAR_TABS_NATIVAS no cambia mientras la app corre, así que el orden de
  // los hooks es siempre el mismo.)
  if (USAR_TABS_NATIVAS) return useAlturaBarraNativa() + 12;
  return PAD_TOP + PILL_H + padAbajo(insets) + 12;
}

const SPRING = {
  damping:           26,
  stiffness:         320,
  mass:              0.55,
  overshootClamping: false,
};

const ICON = {
  Inicio: { filled: 'home',    outline: 'home-outline'    },
  Rutina: { filled: 'barbell', outline: 'barbell-outline' },
  Retos:  { filled: 'trophy',  outline: 'trophy-outline'  },
  Perfil: { filled: 'person',  outline: 'person-outline'  },
};

// ── Single tab button ─────────────────────────────────────────────────────────
function TabItem({ route, index, position, indScale, onPress }) {
  const meta = ICON[route.name] ?? { filled: 'ellipse', outline: 'ellipse-outline' };
  const { theme: { colors } } = useTheme();

  const scaleStyle = useAnimatedStyle(() => ({
    transform: [{
      scale: interpolate(
        Math.abs(position.value - index),
        [0, 1], [1.07, 0.93],
        Extrapolation.CLAMP,
      ),
    }],
  }));

  // Opacity cross-fade between accent and gray icons.
  // Ionicons is a JS/SVG component — animating its `color` prop via
  // useAnimatedProps doesn't work reliably. Opacity animation on a wrapper
  // View is fully native and works identically on iOS and Android.
  const activeOpacity = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(position.value - index), [0, 0.5], [1, 0], Extrapolation.CLAMP),
  }));

  const inactiveOpacity = useAnimatedStyle(() => ({
    opacity: interpolate(Math.abs(position.value - index), [0, 0.5], [0, 1], Extrapolation.CLAMP),
  }));

  // Animations run directly on UI thread — no JS-thread round-trip before visual feedback.
  const tapGesture = Gesture.Tap()
    .onEnd(() => {
      'worklet';
      indScale.value = withSequence(
        withTiming(0.9, { duration: 55,  easing: Easing.out(Easing.quad)  }),
        withTiming(1, { duration: 180, easing: Easing.out(Easing.cubic) }),
      );
      position.value = withSpring(index, SPRING);
      runOnJS(onPress)();
    });

  return (
    <GestureDetector gesture={tapGesture}>
      <Animated.View style={st.tabBtn}>
        <Animated.View style={scaleStyle}>
          <View style={[st.iconBox, st.center]}>
            <Animated.View style={[StyleSheet.absoluteFill, st.center, inactiveOpacity]}>
              <Ionicons name={meta.filled} size={25} color={colors.textSecondary} />
            </Animated.View>
            <Animated.View style={[StyleSheet.absoluteFill, st.center, st.iconGlow, { shadowColor: colors.primary }, activeOpacity]}>
              <Ionicons name={meta.filled} size={25} color={colors.primary} />
            </Animated.View>
          </View>

          <View style={st.labelBox}>
            <Animated.Text style={[st.label, { color: colors.textSecondary }, inactiveOpacity]}>
              {route.name}
            </Animated.Text>
            <Animated.Text style={[st.label, StyleSheet.absoluteFill, st.center, { color: colors.primary }, activeOpacity]}>
              {route.name}
            </Animated.Text>
          </View>
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
}

// ── Premium Tab Bar ───────────────────────────────────────────────────────────
export default function PremiumTabBar({ state, navigation }) {
  const insets = useSafeAreaInsets();
  const { theme: { colors } } = useTheme();

  const position       = useSharedValue(state.index);
  const indScale       = useSharedValue(1);
  const startPos       = useSharedValue(0);
  const lastHapticIdx  = useSharedValue(state.index);
  // Ancho real de cada pestaña (medido): con el calculado desde la pantalla
  // la rayita quedaba corrida unos píxeles del ícono.
  const anchoTab       = useSharedValue(TAB_W);

  // Indicator + container colors as SharedValues so they update with theme
  const primarySV = useSharedValue(colors.primary);
  const bgSV      = useSharedValue(colors.surfaceContainer + 'E6');
  const borderSV  = useSharedValue(colors.border);

  useEffect(() => {
    primarySV.value = colors.primary;
    bgSV.value      = colors.surfaceContainer + 'E6';
    borderSV.value  = colors.border;
  }, [colors.primary, colors.surfaceContainer, colors.border]);

  useEffect(() => {
    position.value = withSpring(state.index, SPRING);
  }, [state.index]);

  const navigateTo = useCallback((name) => {
    navigation.navigate(name);
  }, [navigation]);

  const triggerHaptic = useCallback(() => {
    Haptics.selectionAsync();
  }, []);

  // Animations are started on the UI thread in TabItem's tapGesture worklet.
  // handlePress only dispatches the navigation (JS thread concern).
  // Avisa "tabPress" como la barra de React Navigation: si ya estás en esa
  // pestaña, la pantalla sube arriba de todo (useScrollToTop).
  const handlePress = useCallback((index) => {
    Haptics.selectionAsync();
    const route = state.routes[index];
    const evento = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (state.index !== index && !evento.defaultPrevented) navigateTo(route.name);
  }, [state.routes, state.index, navigation, navigateTo]);

  const panGesture = Gesture.Pan()
    .activeOffsetX([-8, 8])
    .failOffsetY([-14, 14])
    .onBegin(() => {
      'worklet';
      startPos.value     = position.value;
      indScale.value     = 1;
      lastHapticIdx.value = Math.round(position.value);
    })
    .onUpdate((e) => {
      'worklet';
      const next    = startPos.value + e.translationX / anchoTab.value;
      const clamped = Math.max(0, Math.min(N - 1, next));
      position.value = clamped;
      const rounded = Math.round(clamped);
      if (rounded !== lastHapticIdx.value) {
        lastHapticIdx.value = rounded;
        runOnJS(triggerHaptic)();
      }
    })
    .onEnd((e) => {
      const projected = position.value + (e.velocityX / anchoTab.value) * 0.12;
      const target    = Math.max(0, Math.min(N - 1, Math.round(projected)));
      position.value  = withSpring(target, SPRING);
      indScale.value  = withTiming(1, { duration: 100, easing: Easing.out(Easing.cubic) });
      // Reanimated v4: JS functions called directly from worklets are
      // automatically bridged to the JS thread by the runtime.
      if (target !== state.index) {
        runOnJS(triggerHaptic)();
        runOnJS(navigateTo)(state.routes[target].name);
      }
    });

  // Pastilla de la pestaña activa: se desliza con el dedo y late al tocar.
  const indicatorStyle = useAnimatedStyle(() => ({
    width: anchoTab.value - IND_MARGEN_X * 2,
    transform: [
      { translateX: position.value * anchoTab.value + IND_MARGEN_X },
      { scale:      indScale.value },
    ],
    backgroundColor: primarySV.value + '1F',
  }));

  // Pastilla: fondo + borde reactivos al tema
  const pillDynStyle = useAnimatedStyle(() => ({
    backgroundColor: bgSV.value,
    borderColor:     borderSV.value,
  }));

  return (
    <GestureDetector gesture={panGesture}>
      <View style={[st.container, { paddingBottom: padAbajo(insets) }]} pointerEvents="box-none">
        <Animated.View style={[st.pill, pillDynStyle, { height: PILL_H }]}>
        {/* Tab buttons — each has its own nested Gesture.Tap() detector */}
        <View
          style={st.row}
          onLayout={(e) => { anchoTab.value = e.nativeEvent.layout.width / N; }}
        >
          {/* Pastilla de color detrás de la pestaña activa (medida sobre la fila) */}
          <Animated.View pointerEvents="none" style={[st.indicator, indicatorStyle]} />
          {state.routes.map((route, index) => (
            <TabItem
              key={route.key}
              route={route}
              index={index}
              position={position}
              indScale={indScale}
              onPress={() => handlePress(index)}
            />
          ))}
        </View>
        </Animated.View>
      </View>
    </GestureDetector>
  );
}

// ── Layout-only styles — all colors live in SharedValues above ────────────────
const st = StyleSheet.create({
  // Flota encima de la pantalla: sin fondo propio, el contenido se ve detrás.
  container: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingTop: PAD_TOP,
    paddingHorizontal: PILL_M,
  },
  pill: {
    borderRadius: 30,
    borderWidth: 1,
    paddingHorizontal: PILL_P,
    shadowColor: '#000',
    shadowOpacity: 0.35,
    shadowRadius: 18,
    shadowOffset: { width: 0, height: 8 },
    elevation: 12,
  },
  row: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
  },
  tabBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconGlow: {
    shadowOpacity: 0.8,
    shadowRadius: 8,
    shadowOffset: { width: 0, height: 0 },
  },
  iconBox: {
    width: 26,
    height: 26,
  },
  labelBox: {
    marginTop: 3,
    height: 16,
    alignItems: 'center',
    justifyContent: 'center',
    alignSelf: 'center',
  },
  center: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    letterSpacing: 0.2,
    textAlign: 'center',
  },
  indicator: {
    position:     'absolute',
    top:          IND_MARGEN_Y,
    bottom:       IND_MARGEN_Y,
    left:         0,
    borderRadius: 20,
  },
});
