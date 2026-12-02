import { useEffect, useLayoutEffect, useState } from 'react';
import { View, Image, Text, StyleSheet, useColorScheme } from 'react-native';
import * as SplashScreen from 'expo-splash-screen';
import Svg, { Rect, Line, Circle, G } from 'react-native-svg';
import Animated, {
  useSharedValue, useAnimatedStyle, useAnimatedProps, useAnimatedReaction,
  withTiming, withRepeat, withSequence, withDelay, cancelAnimation, runOnJS, Easing,
} from 'react-native-reanimated';
import { setPantallaCargaVisible } from '../../utils/pantallaCarga';

// Pantalla de carga: arranca igual que el splash nativo (el logo en el centro),
// el logo sube y queda latiendo, abajo aparece un muñequito haciendo press de
// banca y una barra de carga del 0 al 100 %.
// Dura como mínimo ~2 s para que la animación se vea entera; si la app tarda
// más, la barra espera cerca del final hasta que esté lista (`listo`). Al
// terminar se desvanece encima de la app y avisa con `onTerminado`.
// Todo con Reanimated (hilo de la interfaz); solo se animan transform, opacity
// y las coordenadas del dibujo.

const ORO = '#F5C542';
const ORO_FUERTE = '#C8930A';
const VIOLETA = '#c84dff';

const SUBIDA = -120;        // cuánto sube el logo
const REP = 1000;           // una repetición de press (baja y sube)
const CARGA_MINIMA = 1400;  // de 0 a 90 % como mínimo

// Dibujo (viewBox 200 x 110): banco, muñequito acostado y la barra vista de
// costado (el disco es el círculo). La mano va del pecho (abajo) a brazos
// estirados (arriba).
const HOMBRO = { x: 66, y: 56 };
const MANO_X = 70;
const BARRA_ABAJO = 36;
const BARRA_ARRIBA = 10;

const LineaAnimada = Animated.createAnimatedComponent(Line);
const CirculoAnimado = Animated.createAnimatedComponent(Circle);
const GrupoAnimado = Animated.createAnimatedComponent(G);

function PressBanca({ color, rep }) {
  // rep: 0 = barra abajo (pecho), 1 = arriba (brazos estirados).
  const brazo = useAnimatedProps(() => {
    const y = BARRA_ABAJO + (BARRA_ARRIBA - BARRA_ABAJO) * rep.value;
    // El codo se dobla hacia afuera cuando la barra está abajo.
    const dobla = 11 * (1 - rep.value);
    const codoX = (HOMBRO.x + MANO_X) / 2 - dobla;
    const codoY = (HOMBRO.y + y) / 2 + 3 * (1 - rep.value);
    return { x1: HOMBRO.x, y1: HOMBRO.y, x2: codoX, y2: codoY };
  });
  const antebrazo = useAnimatedProps(() => {
    const y = BARRA_ABAJO + (BARRA_ARRIBA - BARRA_ABAJO) * rep.value;
    const dobla = 11 * (1 - rep.value);
    const codoX = (HOMBRO.x + MANO_X) / 2 - dobla;
    const codoY = (HOMBRO.y + y) / 2 + 3 * (1 - rep.value);
    return { x1: codoX, y1: codoY, x2: MANO_X, y2: y };
  });
  const disco = useAnimatedProps(() => ({ cy: BARRA_ABAJO + (BARRA_ARRIBA - BARRA_ABAJO) * rep.value }));
  const centro = useAnimatedProps(() => ({ cy: BARRA_ABAJO + (BARRA_ARRIBA - BARRA_ABAJO) * rep.value }));
  // Rayitas de esfuerzo al lado de la cabeza: se ven mientras empuja.
  const esfuerzo = useAnimatedProps(() => ({ opacity: Math.max(0, Math.sin(rep.value * Math.PI)) }));

  return (
    // Arriba hay aire (viewBox desde -10) para que el disco no se corte con los brazos estirados.
    <Svg width={220} height={132} viewBox="0 -10 200 120">
      {/* Piso y banco */}
      <Line x1={14} y1={100} x2={186} y2={100} stroke={color} strokeOpacity={0.18} strokeWidth={2} strokeLinecap="round" />
      <Rect x={44} y={63} width={106} height={8} rx={4} fill={VIOLETA} />
      <Rect x={54} y={71} width={6} height={29} rx={2} fill={VIOLETA} opacity={0.75} />
      <Rect x={134} y={71} width={6} height={29} rx={2} fill={VIOLETA} opacity={0.75} />

      {/* Muñequito acostado */}
      <Circle cx={42} cy={54} r={8.5} fill={color} />
      <Line x1={56} y1={57} x2={116} y2={59} stroke={color} strokeWidth={13} strokeLinecap="round" />
      <Line x1={116} y1={59} x2={138} y2={44} stroke={color} strokeWidth={9} strokeLinecap="round" />
      <Line x1={138} y1={44} x2={146} y2={97} stroke={color} strokeWidth={8} strokeLinecap="round" />
      <Line x1={146} y1={97} x2={156} y2={97} stroke={color} strokeWidth={6} strokeLinecap="round" />

      {/* Esfuerzo */}
      <GrupoAnimado animatedProps={esfuerzo}>
        <Line x1={28} y1={40} x2={23} y2={35} stroke={ORO} strokeWidth={2.5} strokeLinecap="round" />
        <Line x1={33} y1={36} x2={31} y2={29} stroke={ORO} strokeWidth={2.5} strokeLinecap="round" />
        <Line x1={24} y1={47} x2={17} y2={45} stroke={ORO} strokeWidth={2.5} strokeLinecap="round" />
      </GrupoAnimado>

      {/* Brazo (hombro → codo → mano) */}
      <LineaAnimada animatedProps={brazo} stroke={color} strokeWidth={7} strokeLinecap="round" />
      <LineaAnimada animatedProps={antebrazo} stroke={color} strokeWidth={6} strokeLinecap="round" />

      {/* Barra vista de costado: el disco dorado */}
      <CirculoAnimado animatedProps={disco} cx={MANO_X} r={15} fill={ORO} stroke={ORO_FUERTE} strokeWidth={2.5} />
      <CirculoAnimado animatedProps={centro} cx={MANO_X} r={4} fill={ORO_FUERTE} />
    </Svg>
  );
}

export default function SplashLoader({ listo = false, onTerminado }) {
  // Usar el esquema del SISTEMA directamente, sin depender del estado de carga
  // de ThemeContext. Así el ícono siempre coincide con el splash nativo.
  const systemIsDark = useColorScheme() === 'dark';
  const bgColor = systemIsDark ? '#0A0A0A' : '#FFFFFF';
  const colorFigura = systemIsDark ? '#ECE6F3' : '#2A2433';

  const subida  = useSharedValue(0);   // 0 → 1: el logo sube
  const latido  = useSharedValue(1);
  const escena  = useSharedValue(0);   // muñequito y barra aparecen
  const rep     = useSharedValue(0);
  const carga   = useSharedValue(0);   // 0 → 1
  const salida  = useSharedValue(1);   // opacidad de toda la pantalla
  const [porcentaje, setPorcentaje] = useState(0);
  const [minimaCumplida, setMinimaCumplida] = useState(false);

  useLayoutEffect(() => {
    setPantallaCargaVisible(true);
    return () => setPantallaCargaVisible(false);
  }, []);

  useEffect(() => {
    SplashScreen.hideAsync().catch(() => {});

    subida.value = withDelay(250, withTiming(1, { duration: 650, easing: Easing.out(Easing.cubic) }));
    latido.value = withDelay(900, withRepeat(withSequence(
      withTiming(1.07, { duration: 650, easing: Easing.inOut(Easing.sin) }),
      withTiming(0.97, { duration: 650, easing: Easing.inOut(Easing.sin) }),
    ), -1, true));
    escena.value = withDelay(450, withTiming(1, { duration: 450, easing: Easing.out(Easing.cubic) }));
    // Press: arranca con los brazos estirados; baja, sube con esfuerzo (más
    // lento) y una pausa arriba.
    rep.value = 1;
    rep.value = withDelay(500, withRepeat(withSequence(
      withTiming(0, { duration: REP * 0.35, easing: Easing.inOut(Easing.quad) }),
      withTiming(1, { duration: REP * 0.5, easing: Easing.inOut(Easing.cubic) }),
      withTiming(1, { duration: REP * 0.15 }),
    ), -1, false));
    carga.value = withDelay(500, withTiming(0.9, { duration: CARGA_MINIMA, easing: Easing.out(Easing.quad) }, (ok) => {
      if (ok) runOnJS(setMinimaCumplida)(true);
    }));

    return () => {
      cancelAnimation(latido);
      cancelAnimation(rep);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Si la app tarda más, la barra sigue avanzando despacito sin llegar al final.
  useEffect(() => {
    if (!minimaCumplida || listo) return;
    carga.value = withTiming(0.97, { duration: 6000, easing: Easing.out(Easing.quad) });
  }, [minimaCumplida, listo, carga]);

  // Lista la app y cumplido el mínimo: 100 %, se desvanece y avisa.
  useEffect(() => {
    if (!minimaCumplida || !listo) return;
    carga.value = withTiming(1, { duration: 300, easing: Easing.out(Easing.quad) }, (ok) => {
      if (!ok) return;
      salida.value = withDelay(150, withTiming(0, { duration: 300 }, (fin) => {
        if (fin && onTerminado) runOnJS(onTerminado)();
      }));
    });
  }, [minimaCumplida, listo, carga, salida, onTerminado]);

  useAnimatedReaction(
    () => Math.round(carga.value * 100),
    (ahora, antes) => { if (ahora !== antes) runOnJS(setPorcentaje)(ahora); },
  );

  const estiloPantalla = useAnimatedStyle(() => ({ opacity: salida.value }));
  const estiloLogo = useAnimatedStyle(() => ({
    transform: [
      { translateY: SUBIDA * subida.value },
      { scale: (1 - 0.15 * subida.value) * latido.value },
    ],
  }));
  const estiloEscena = useAnimatedStyle(() => ({
    opacity: escena.value,
    transform: [{ translateY: 24 * (1 - escena.value) }],
  }));
  const estiloBarra = useAnimatedStyle(() => ({ transform: [{ scaleX: carga.value }] }));

  return (
    <Animated.View style={[styles.container, { backgroundColor: bgColor }, estiloPantalla]}>
      <Animated.View style={estiloLogo}>
        <Image source={require('../../../assets/splash-icon.png')} style={styles.logo} resizeMode="contain" />
      </Animated.View>

      <Animated.View style={[styles.escena, estiloEscena]}>
        <PressBanca color={colorFigura} rep={rep} />
        <View style={[styles.barraFondo, { backgroundColor: systemIsDark ? '#ffffff1a' : '#0000000f' }]}>
          <Animated.View style={[styles.barra, estiloBarra]} />
        </View>
        <Text style={[styles.porcentaje, { color: systemIsDark ? '#ECE6F3' : '#2A2433' }]}>{porcentaje}%</Text>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  logo: {
    width:  140,
    height: 140,
  },
  escena: {
    position: 'absolute',
    top: '50%',
    marginTop: -20,
    alignItems: 'center',
  },
  barraFondo: {
    width: 200,
    height: 6,
    borderRadius: 3,
    overflow: 'hidden',
    marginTop: 14,
  },
  barra: {
    height: 6,
    width: 200,
    borderRadius: 3,
    backgroundColor: ORO,
    transformOrigin: 'left',
  },
  porcentaje: {
    marginTop: 8,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1,
    fontVariant: ['tabular-nums'],
  },
});
