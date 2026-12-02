// Tarjeta "En sala" en vivo: haz de luz que recorre la línea superior (en el
// color de la app), punto de estado que respira y el número de personas en el
// color del aforo. Fondo que pasa de claro a rosado y una mancuerna de adorno.
import { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Platform, Image } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withRepeat, withTiming, interpolate, Easing,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import Svg, { Defs, RadialGradient, LinearGradient as DegradeSvg, Stop, Rect, Polygon } from 'react-native-svg';
import { useTheme } from '../../context/ThemeContext';
import { typography, spacing, radius } from '../../theme';

// Mismos cortes y colores que estadoAforo() del panel y statusFor() de GymScreen.
export function estadoAforo(cantidad) {
  if (cantidad === 0) return { label: 'Vacío',     color: '#6B7280' };
  if (cantidad <= 14) return { label: 'Tranquilo', color: '#22C55E' };
  if (cantidad <= 21) return { label: 'Moderado',  color: '#EAB308' };
  return                     { label: 'Lleno',     color: '#EF4444' };
}

const MANCUERNA = require('../../../assets/mancuerna-clara.png');

export default function EnSalaCard({ cantidad = 0, ingresosHoy = null, onPress }) {
  const { theme: { colors, isDark } } = useTheme();
  const styles = useMemo(() => makeStyles(colors, isDark), [colors, isDark]);
  const acento = colors.primary;
  const { label, color } = estadoAforo(cantidad);

  // Haz de luz: recorre la línea de izquierda a derecha cada 2 s.
  const [ancho, setAncho] = useState(0);
  const [alto, setAlto] = useState(0);
  const haz = useSharedValue(0);
  useEffect(() => {
    haz.value = withRepeat(withTiming(1, { duration: 2000, easing: Easing.bezier(0.4, 0, 0.2, 1) }), -1, false);
  }, []);
  const anchoHaz = ancho * 0.66;
  const hazStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: interpolate(haz.value, [0, 0.5, 1], [-anchoHaz, anchoHaz * 0.1, anchoHaz * 1.6]) }],
  }), [anchoHaz]);

  // Punto que respira (solo opacidad, igual que en la web).
  const respira = useSharedValue(1);
  useEffect(() => {
    respira.value = withRepeat(withTiming(0.4, { duration: 800, easing: Easing.inOut(Easing.ease) }), -1, true);
  }, []);
  const puntoStyle = useAnimatedStyle(() => ({ opacity: respira.value }));

  return (
    <TouchableOpacity
      activeOpacity={0.85}
      onPress={onPress}
      onLayout={(e) => { setAncho(e.nativeEvent.layout.width); setAlto(e.nativeEvent.layout.height); }}
      style={[styles.card, { shadowColor: acento }]}
    >
      {/* Fondo: de claro (izquierda) a rosado (derecha) */}
      <LinearGradient
        colors={[colors.surface, colors.surface, acento + (isDark ? '1F' : '29')]}
        locations={[0, 0.35, 1]}
        start={{ x: 0, y: 0.3 }} end={{ x: 1, y: 0.7 }}
        style={StyleSheet.absoluteFill}
      />

      {ancho > 0 && alto > 0 && (
        <Svg pointerEvents="none" width={ancho} height={alto} style={StyleSheet.absoluteFill}>
          <Defs>
            {/* Destello en la esquina de arriba a la derecha (detrás del botón) */}
            <RadialGradient id="destelloEsquina" cx="100%" cy="0%" r="55%" gradientUnits="objectBoundingBox">
              <Stop offset="0" stopColor={acento} stopOpacity={isDark ? 0.30 : 0.38} />
              <Stop offset="1" stopColor={acento} stopOpacity={0} />
            </RadialGradient>
            {/* Resplandor que entra por el borde derecho */}
            <DegradeSvg id="bordeDerecho" x1="0" y1="0" x2="1" y2="0">
              <Stop offset="0" stopColor={acento} stopOpacity={0} />
              <Stop offset="1" stopColor={acento} stopOpacity={isDark ? 0.22 : 0.30} />
            </DegradeSvg>
            {/* El "piso" claro en diagonal donde apoya la mancuerna */}
            <DegradeSvg id="piso" x1="0" y1="1" x2="1" y2="0">
              <Stop offset="0" stopColor="#ffffff" stopOpacity={isDark ? 0.06 : 0.75} />
              <Stop offset="1" stopColor="#ffffff" stopOpacity={0} />
            </DegradeSvg>
          </Defs>
          <Rect x={0} y={0} width={ancho} height={alto} fill="url(#destelloEsquina)" />
          <Rect x={ancho - 36} y={0} width={36} height={alto} fill="url(#bordeDerecho)" />
          <Polygon
            points={`${ancho * 0.5},${alto} ${ancho * 0.7},${alto * 0.5} ${ancho},${alto * 0.5} ${ancho},${alto}`}
            fill="url(#piso)"
          />
        </Svg>
      )}

      {/* Mancuerna abajo a la derecha, apoyada en el piso. Foto en gris y,
          encima, la misma teñida con el color de la app: queda del color
          elegido sin perder las luces y sombras. */}
      <View pointerEvents="none" style={styles.adorno}>
        <Image source={MANCUERNA} style={styles.mancuerna} resizeMode="contain" />
        <Image source={MANCUERNA} style={[styles.mancuerna, styles.mancuernaTinte, { tintColor: acento }]} resizeMode="contain" />
      </View>

      {/* Línea superior con el haz de luz, y un brillo suave que baja de ella */}
      <LinearGradient
        pointerEvents="none"
        colors={[acento + (isDark ? '26' : '2E'), acento + '00']}
        style={styles.brilloLinea}
      />
      <View style={styles.linea}>
        <LinearGradient
          colors={[acento + 'E6', acento + 'B3', acento + '40']}
          start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
          style={StyleSheet.absoluteFill}
        />
        {ancho > 0 && (
          <Animated.View style={[styles.haz, { width: anchoHaz }, hazStyle]}>
            <LinearGradient
              colors={['transparent', '#ffffff', 'transparent']}
              start={{ x: 0, y: 0 }} end={{ x: 1, y: 0 }}
              style={StyleSheet.absoluteFill}
            />
          </Animated.View>
        )}
      </View>

      <View style={styles.cabecera}>
        <View style={styles.titulo}>
          <Animated.View style={[styles.punto, { backgroundColor: color, shadowColor: color }, puntoStyle]} />
          <Text style={styles.label}>{`EN SALA · ${label.toUpperCase()}`}</Text>
        </View>
        <View style={styles.icono}>
          <Ionicons name="barbell" size={18} color={acento} />
        </View>
      </View>

      <View style={styles.valorFila}>
        <Ionicons name="people" size={22} color={acento} style={styles.valorIcono} />
        <Text style={[styles.valor, { color: cantidad === 0 ? colors.text : color }]}>{cantidad}</Text>
        <Text style={styles.unidad}>{cantidad === 1 ? 'persona' : 'personas'}</Text>
      </View>

      {ingresosHoy != null && (
        <Text style={styles.pie}>
          {`${ingresosHoy} ${ingresosHoy === 1 ? 'ingreso' : 'ingresos'} en el día`}
        </Text>
      )}
    </TouchableOpacity>
  );
}

function makeStyles(colors, isDark) {
  return StyleSheet.create({
    card: {
      backgroundColor: colors.surface,
      borderWidth: 1,
      borderColor: colors.primary + '40',
      // Arriba y a la derecha el borde brilla más (como el destello del diseño).
      borderTopColor: colors.primary + '99',
      borderRightColor: colors.primary + '99',
      borderRadius: radius.xl,
      padding: spacing.lg,
      paddingRight: spacing.lg,
      minHeight: 128,
      overflow: 'hidden',
      // Resplandor del color de la app (en iOS; Android no colorea sombras).
      ...Platform.select({ ios: { shadowOpacity: isDark ? 0.25 : 0.18, shadowRadius: 16, shadowOffset: { width: 0, height: 4 } } }),
    },
    // Mancuerna chica, pegada abajo a la derecha (como en el diseño: ~100 x 70).
    adorno: {
      position: 'absolute', right: 2, bottom: 4, width: 104, height: 72,
    },
    mancuerna: {
      position: 'absolute', top: 0, left: 0, width: 104, height: 72,
    },
    mancuernaTinte: {
      opacity: isDark ? 0.5 : 0.55,
    },
    linea: {
      position: 'absolute', top: 0, left: 0, right: 0, height: 2.5, overflow: 'hidden',
    },
    brilloLinea: {
      position: 'absolute', top: 0, left: 0, right: 0, height: 22,
    },
    lineaBase: { position: 'absolute', top: 0, bottom: 0, left: 0, width: '40%' },
    haz: { position: 'absolute', top: 0, bottom: 0, left: 0 },
    cabecera: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
    titulo: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    punto: {
      width: 10, height: 10, borderRadius: 5,
      shadowOpacity: 0.9, shadowRadius: 6, shadowOffset: { width: 0, height: 0 },
    },
    label: {
      fontSize: 11, fontWeight: typography.weights.bold, letterSpacing: 1.2,
      color: colors.textSecondary,
    },
    icono: {
      width: 40, height: 40, borderRadius: radius.md, alignItems: 'center', justifyContent: 'center',
      backgroundColor: colors.surface,
      borderWidth: 1, borderColor: colors.primary + '1F',
      shadowColor: '#000', shadowOpacity: isDark ? 0 : 0.06, shadowRadius: 6, shadowOffset: { width: 0, height: 2 },
      elevation: 1,
    },
    valorFila: { flexDirection: 'row', alignItems: 'baseline', gap: spacing.sm, marginTop: spacing.sm, marginBottom: spacing.xs },
    valorIcono: { alignSelf: 'center', marginTop: 4 },
    valor: { fontSize: 40, fontWeight: typography.weights.black, lineHeight: 46 },
    unidad: { fontSize: 13, color: colors.textSecondary },
    pie: { fontSize: 12, color: colors.textSecondary, marginTop: spacing.xs },
  });
}
