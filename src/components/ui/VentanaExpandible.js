// Ventana que "sale" del botón que la abrió: arranca con el tamaño, la forma y
// el color del botón y se expande hasta su tamaño final en el centro de la
// pantalla (como las apps de iPhone al abrirse). Al cerrar hace lo mismo al
// revés: se achica y vuelve al botón.
//
// Uso: <VentanaExpandible origen={{x,y,w,h}} ancho={...} colorBoton="..." onCerrada={...}>
//        {(cerrar, abierta) => contenido}   (abierta = ya terminó de expandirse)
//      </VentanaExpandible>
// - origen: dónde está el botón en la pantalla (measureInWindow). Si no hay,
//   aparece con un zoom desde el centro.
// - El alto final: altoFijo, o si no se pasa, se mide el contenido antes de arrancar.
// - completa: si es true, la ventana se estira a toda la pantalla (sin bordes) y
//   el contenido pasa a medir lo mismo que la pantalla (usar flex adentro).
import { useCallback, useEffect, useState } from 'react';
import { Modal, View, Pressable, StyleSheet, useWindowDimensions, Platform, StatusBar, Dimensions } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue, useAnimatedStyle, withTiming, interpolate, Extrapolation, runOnJS, Easing,
} from 'react-native-reanimated';

const ABRIR = { duration: 460, easing: Easing.bezier(0.2, 0.9, 0.15, 1) };
const CERRAR = { duration: 340, easing: Easing.bezier(0.4, 0, 0.6, 1) };

export default function VentanaExpandible({
  origen, ancho, altoFijo, colorBoton = '#8b3dff', radioBoton = 13, radio = 24,
  fondoVentana = '#15121a', onCerrada, completa = false, children,
}) {
  const { width: W, height: H } = useWindowDimensions();
  // Pantalla completa: el Modal tapa también las barras, así que se usa la
  // medida de la pantalla entera.
  const pantalla = Dimensions.get('screen');
  const PW = Platform.OS === 'android' ? pantalla.width : W;
  const PH = Platform.OS === 'android' ? pantalla.height : H;
  const q = useSharedValue(0); // 0 = ventana, 1 = pantalla completa
  useEffect(() => {
    q.value = withTiming(completa ? 1 : 0, { duration: 320, easing: Easing.bezier(0.2, 0.9, 0.15, 1) });
  }, [completa]);
  const [alto, setAlto] = useState(altoFijo ?? 0);
  const p = useSharedValue(0); // 0 = botón, 1 = ventana abierta

  // Si no se sabe de dónde sale, un rectángulo chico en el centro.
  // En Android, measureInWindow da la altura sin contar la barra de estado, y el
  // Modal (statusBarTranslucent) arranca desde arriba de todo: hay que sumarla.
  const ajusteY = Platform.OS === 'android' ? (StatusBar.currentHeight ?? 0) : 0;
  const o = origen
    ? { ...origen, y: origen.y + ajusteY }
    : { x: W / 2 - ancho * 0.35, y: H / 2 - 40, w: ancho * 0.7, h: 80 };
  const finalX = (W - ancho) / 2;
  const finalY = (H - alto) / 2;

  // Arranca recién cuando el Modal ya está en pantalla (onShow) y se sabe el
  // alto: si arranca antes, Android tarda en abrir el Modal y la animación se
  // "come" los primeros cuadros (se veía trabada y después un salto).
  const [mostrado, setMostrado] = useState(false);
  // "abierta": terminó de expandirse. El contenido pesado (el video) espera a
  // esto para montarse, así no traba la animación.
  const [abierta, setAbierta] = useState(false);
  useEffect(() => {
    if (alto > 0 && mostrado) {
      p.value = withTiming(1, ABRIR, (fin) => { if (fin) runOnJS(setAbierta)(true); });
    }
  }, [alto > 0, mostrado]);

  const cerrar = useCallback(() => {
    p.value = withTiming(0, CERRAR, (fin) => { if (fin && onCerrada) runOnJS(onCerrada)(); });
  }, [onCerrada]);

  const estiloFondo = useAnimatedStyle(() => ({ opacity: p.value }));

  // La caja: posición, tamaño y bordes van del botón a la ventana.
  // Encima, "q" la lleva de la ventana a la pantalla completa.
  const estiloCaja = useAnimatedStyle(() => {
    const mezcla = (a, b) => a + (b - a) * q.value;
    return {
      left: mezcla(interpolate(p.value, [0, 1], [o.x, finalX]), 0),
      top: mezcla(interpolate(p.value, [0, 1], [o.y, finalY]), 0),
      width: mezcla(interpolate(p.value, [0, 1], [o.w, ancho]), PW),
      height: mezcla(interpolate(p.value, [0, 1], [o.h, alto]), PH),
      borderRadius: mezcla(interpolate(p.value, [0, 1], [radioBoton, radio]), 0),
      borderWidth: 1 - q.value,
    };
  });

  // El contenido queda siempre centrado en la caja y aparece en la segunda mitad.
  const estiloContenido = useAnimatedStyle(() => {
    const mezcla = (a, b) => a + (b - a) * q.value;
    const w = mezcla(interpolate(p.value, [0, 1], [o.w, ancho]), PW);
    const h = mezcla(interpolate(p.value, [0, 1], [o.h, alto]), PH);
    const cw = mezcla(ancho, PW);
    const ch = mezcla(alto, PH);
    return {
      width: cw,
      height: ch,
      left: (w - cw) / 2,
      top: (h - ch) / 2,
      opacity: interpolate(p.value, [0.35, 0.8], [0, 1], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(p.value, [0, 1], [0.9, 1]) }],
    };
  });

  // Capa del color del botón encima, que se va borrando: da la sensación de
  // que el botón mismo se transforma en la ventana.
  const estiloColor = useAnimatedStyle(() => ({
    opacity: interpolate(p.value, [0, 0.6], [1, 0], Extrapolation.CLAMP),
  }));

  return (
    <Modal visible transparent animationType="none" onRequestClose={cerrar} onShow={() => setMostrado(true)} statusBarTranslucent navigationBarTranslucent>
      {/* Los gestos (zoom con dos dedos) dentro de un Modal necesitan su propia raíz. */}
      <GestureHandlerRootView style={{ flex: 1 }}>
      <Animated.View style={[StyleSheet.absoluteFill, st.fondo, estiloFondo]}>
        <Pressable style={StyleSheet.absoluteFill} onPress={cerrar} />
      </Animated.View>

      {/* Medición del contenido (invisible) para saber el alto final. */}
      {alto === 0 && (
        <View style={[st.medir, { width: ancho }]} pointerEvents="none"
          onLayout={(e) => setAlto(Math.ceil(e.nativeEvent.layout.height))}>
          {children(cerrar, abierta)}
        </View>
      )}

      {alto > 0 && (
        <Animated.View style={[st.caja, { backgroundColor: fondoVentana }, estiloCaja]}>
          <Animated.View style={[{ position: 'absolute' }, estiloContenido]}>
            {children(cerrar, abierta)}
          </Animated.View>
          <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: colorBoton }, estiloColor]} pointerEvents="none" />
        </Animated.View>
      )}
      </GestureHandlerRootView>
    </Modal>
  );
}

const st = StyleSheet.create({
  fondo: { backgroundColor: 'rgba(0,0,0,0.65)' },
  caja: {
    position: 'absolute', overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.12)',
  },
  medir: { position: 'absolute', left: 0, top: 0, opacity: 0 },
});
