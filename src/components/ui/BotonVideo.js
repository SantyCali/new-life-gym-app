// Botón "Ver video" para los ejercicios que tienen video de técnica (en lugar
// de "Ver Técnica"). Se distingue con un fondo violeta→rosa, una camarita que
// se mueve suave, un puntito rojo de "grabando" que titila y un brillo que
// cruza el botón cada tanto.
import { useEffect } from 'react';
import { TouchableOpacity, Text, View, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withRepeat, withSequence, withTiming, withDelay, Easing,
} from 'react-native-reanimated';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';

const ROSA = '#e0409a';

export default function BotonVideo({ onPress, color, style }) {
  const ancho = useSharedValue(0);
  const cam = useSharedValue(0);
  const rec = useSharedValue(1);
  const brillo = useSharedValue(0);

  useEffect(() => {
    // Camarita: se inclina y agranda un poquito, ida y vuelta.
    cam.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.quad) }), -1, true);
    // Puntito rojo: prendido/apagado.
    rec.value = withRepeat(withSequence(
      withTiming(1, { duration: 500 }), withTiming(0.15, { duration: 500 }),
    ), -1);
    // Brillo: cruza de izquierda a derecha y espera.
    brillo.value = withRepeat(withSequence(
      withTiming(0, { duration: 0 }),
      withTiming(1, { duration: 900, easing: Easing.out(Easing.quad) }),
      withDelay(1600, withTiming(1, { duration: 0 })),
    ), -1);
  }, []);

  const estiloCam = useAnimatedStyle(() => ({
    transform: [
      { rotate: `${-8 + cam.value * 16}deg` },
      { scale: 1 + cam.value * 0.12 },
    ],
  }));
  const estiloRec = useAnimatedStyle(() => ({ opacity: rec.value }));
  const estiloBrillo = useAnimatedStyle(() => ({
    transform: [{ translateX: -60 + brillo.value * (ancho.value + 120) }, { rotate: '20deg' }],
  }));

  return (
    <TouchableOpacity onPress={onPress} activeOpacity={0.85} style={[st.toque, style]}>
      <LinearGradient
        colors={[color, ROSA]}
        start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }}
        style={st.fondo}
        onLayout={(e) => { ancho.value = e.nativeEvent.layout.width; }}
      >
        <Animated.View style={[st.brillo, estiloBrillo]} pointerEvents="none" />
        <View>
          <Animated.View style={estiloCam}>
            <Ionicons name="videocam" size={18} color="#fff" />
          </Animated.View>
          <Animated.View style={[st.rec, estiloRec]} />
        </View>
        <Text style={st.texto}>Ver video</Text>
      </LinearGradient>
    </TouchableOpacity>
  );
}

const st = StyleSheet.create({
  toque: { borderRadius: 13, overflow: 'hidden' },
  fondo: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 9,
    paddingVertical: 11, borderRadius: 13, overflow: 'hidden',
  },
  brillo: {
    position: 'absolute', top: -20, bottom: -20, left: 0, width: 26,
    backgroundColor: 'rgba(255,255,255,0.28)',
  },
  rec: {
    position: 'absolute', top: -3, right: -5, width: 7, height: 7, borderRadius: 4,
    backgroundColor: '#ff3b3b', borderWidth: 1, borderColor: '#fff',
  },
  texto: { color: '#fff', fontSize: 13, fontWeight: '800', letterSpacing: 0.3 },
});
