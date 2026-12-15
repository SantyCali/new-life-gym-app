// Zoom con dos dedos, como las fotos en Instagram: mientras pellizcás se
// agranda (hasta 4x) siguiendo los dedos, y al soltar vuelve derecho a su
// lugar (sin rebote: con resorte rebotaba y quedaba raro).
// Se usa en el GIF y en el video de "Ver Técnica". Tiene que estar dentro de
// un GestureHandlerRootView (VentanaExpandible ya lo pone).
import { useMemo } from 'react';
import { View } from 'react-native';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, Easing } from 'react-native-reanimated';

const VOLVER = { duration: 220, easing: Easing.out(Easing.cubic) };

export default function ZoomPellizco({ style, children }) {
  const escala = useSharedValue(1);
  const tx = useSharedValue(0);
  const ty = useSharedValue(0);
  const ancho = useSharedValue(0);
  const alto = useSharedValue(0);
  // Punto donde empezaron los dedos (relativo al centro) y cómo se movió.
  const fx0 = useSharedValue(0);
  const fy0 = useSharedValue(0);

  const pellizco = useMemo(() => Gesture.Pinch()
    .onStart((e) => {
      fx0.value = e.focalX - ancho.value / 2;
      fy0.value = e.focalY - alto.value / 2;
    })
    .onUpdate((e) => {
      const s = Math.min(Math.max(e.scale, 1), 4);
      escala.value = s;
      // Que el punto entre los dedos quede quieto bajo los dedos (y siga si se mueven).
      const fx = e.focalX - ancho.value / 2;
      const fy = e.focalY - alto.value / 2;
      tx.value = fx - fx0.value * s;
      ty.value = fy - fy0.value * s;
    })
    .onFinalize(() => {
      escala.value = withTiming(1, VOLVER);
      tx.value = withTiming(0, VOLVER);
      ty.value = withTiming(0, VOLVER);
    }), []);

  const estilo = useAnimatedStyle(() => ({
    transform: [{ translateX: tx.value }, { translateY: ty.value }, { scale: escala.value }],
    zIndex: escala.value > 1.01 ? 10 : 0,
  }));

  return (
    <GestureDetector gesture={pellizco}>
      <View
        style={style}
        collapsable={false}
        onLayout={(e) => { ancho.value = e.nativeEvent.layout.width; alto.value = e.nativeEvent.layout.height; }}
      >
        <Animated.View style={[{ flex: 1 }, estilo]}>
          {children}
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
