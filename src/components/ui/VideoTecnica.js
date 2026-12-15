// "Ver Técnica" con video: una ventana grande (casi toda la pantalla) con la
// app atrás, oscurecida. Sale del botón expandiéndose (VentanaExpandible).
// Los controles son propios (no los del celular), para que anden igual en
// iPhone y Android y se porten como en Instagram:
//  - Tocar en cualquier parte del video muestra/oculta los controles.
//  - Mantener apretado en los bordes (izquierda o derecha) lo pone en 2x
//    mientras se mantiene, y oculta los controles. Al soltar vuelve a 1x.
//  - Controles: atrasar/adelantar 5 s, play/pausa, barra para moverse y
//    pantalla completa (propia: la del celular no abría en iPhone).
//  - Zoom con dos dedos, como las fotos de Instagram (vuelve solo al soltar).
// Los videos son los que compró el gym (ver constants/exerciseMedia.js).
import { useEffect, useRef, useState } from 'react';
import {
  View, Text, StyleSheet, TouchableOpacity, Pressable, ActivityIndicator, useWindowDimensions, StatusBar,
} from 'react-native';
import { Video, ResizeMode } from 'expo-av';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import VentanaExpandible from './VentanaExpandible';
import ZoomPellizco from './ZoomPellizco';

const CABECERA = 52;
const BORDE_2X = 0.22;      // qué parte de cada costado acelera a 2x al mantener
const OCULTAR_EN = 3000;    // los controles se ocultan solos a los 3 s (si está andando)
const SALTO = 5000;         // atrasar/adelantar 5 s

const mmss = (ms) => {
  const s = Math.max(0, Math.floor((ms || 0) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// Si el video no carga (sin internet, etc.), avisa con onError para que se
// muestre el GIF en su lugar.
export default function VideoTecnica({ uri, titulo, onClose, onError, origen, colorBoton }) {
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const [cargando, setCargando] = useState(true);
  const [rapido, setRapido] = useState(false);
  const [completa, setCompleta] = useState(false);
  const [controles, setControles] = useState(true);
  const [estado, setEstado] = useState({ pos: 0, dur: 0, andando: false });
  const [arrastre, setArrastre] = useState(null); // posición (ms) mientras se arrastra la barra
  const [anchoBarra, setAnchoBarra] = useState(1);
  const [anchoVideoReal, setAnchoVideoReal] = useState(1);
  const [altoVideoReal, setAltoVideoReal] = useState(1);
  const videoRef = useRef(null);
  const timer = useRef(null);

  // Los videos son verticales (9:16). La ventana ocupa lo más posible sin
  // tapar todo: deja ver un margen de la app alrededor.
  const altoLibre = height - insets.top - insets.bottom - 48;
  const altoVideo = Math.min(altoLibre - CABECERA, ((width * 0.92) * 16) / 9);
  const anchoVideo = (altoVideo * 9) / 16;

  // Ocultar los controles solos después de un rato, si el video está andando.
  const programarOcultar = () => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setControles(false), OCULTAR_EN);
  };
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (controles && estado.andando && arrastre == null) programarOcultar();
    else clearTimeout(timer.current);
  }, [controles, estado.andando, arrastre]);

  const v = () => videoRef.current;
  const tocar = () => setControles((c) => !c);
  const playPausa = () => {
    if (estado.andando) v()?.pauseAsync().catch(() => {});
    else v()?.playAsync().catch(() => {});
    setControles(true);
  };
  const saltar = (ms) => {
    const destino = Math.min(Math.max(0, estado.pos + ms), estado.dur || 0);
    v()?.setPositionAsync(destino).catch(() => {});
    setEstado((e) => ({ ...e, pos: destino }));
    setControles(true);
    if (estado.andando) programarOcultar();
  };

  // Mantener apretado: solo en los bordes acelera.
  const mantener = (e) => {
    const x = e.nativeEvent.locationX;
    if (x > anchoVideoReal * BORDE_2X && x < anchoVideoReal * (1 - BORDE_2X)) return;
    setRapido(true);
    setControles(false);
    v()?.setRateAsync(2, true).catch(() => {});
  };
  const soltar = () => {
    if (!rapido) return;
    setRapido(false);
    v()?.setRateAsync(1, true).catch(() => {});
  };

  // Barra para moverse: se toca o se arrastra; al soltar salta ahí.
  const posDesdeX = (x) => Math.min(Math.max(0, x / anchoBarra), 1) * (estado.dur || 0);
  const barra = {
    onStartShouldSetResponder: () => true,
    onMoveShouldSetResponder: () => true,
    onResponderTerminationRequest: () => false,
    onResponderGrant: (e) => setArrastre(posDesdeX(e.nativeEvent.locationX)),
    onResponderMove: (e) => setArrastre(posDesdeX(e.nativeEvent.locationX)),
    onResponderRelease: () => {
      if (arrastre != null) {
        v()?.setPositionAsync(arrastre).catch(() => {});
        setEstado((s) => ({ ...s, pos: arrastre }));
      }
      setArrastre(null);
    },
  };

  // El cartel "2x" va arriba, pero adentro de la imagen del video: en pantalla
  // completa el video (9:16) deja franjas negras arriba y abajo, y la parte de
  // arriba la tapa la barra de estado / la isla del iPhone.
  const altoImagen = Math.min(altoVideoReal, (anchoVideoReal * 16) / 9);
  const franja = Math.max(0, (altoVideoReal - altoImagen) / 2);
  const topCartel = completa ? Math.max(franja, insets.top) + 18 : 14;

  const posMostrada = arrastre ?? estado.pos;
  const progreso = estado.dur ? posMostrada / estado.dur : 0;

  return (
    <VentanaExpandible
      origen={origen}
      ancho={anchoVideo}
      altoFijo={CABECERA + altoVideo}
      colorBoton={colorBoton}
      radio={22}
      completa={completa}
      onCerrada={onClose}
    >
      {(cerrar, abierta) => (
        <View style={st.ventana}>
          {completa && <StatusBar hidden />}
          {!completa && (
            <View style={st.cabecera}>
              <Text style={st.titulo} numberOfLines={1}>{titulo}</Text>
              <TouchableOpacity onPress={cerrar} hitSlop={14} style={st.cerrar}>
                <Ionicons name="close" size={22} color="#fff" />
              </TouchableOpacity>
            </View>
          )}
          <View style={st.zonaVideo} onLayout={(e) => { setAnchoVideoReal(e.nativeEvent.layout.width); setAltoVideoReal(e.nativeEvent.layout.height); }}>
            {/* El video se monta cuando la ventana terminó de abrirse: montarlo
                antes traba la animación (sobre todo en Android). */}
            {/* Zoom con dos dedos sobre el video (vuelve solo al soltar). */}
            <ZoomPellizco style={StyleSheet.absoluteFill}>
            {abierta && (
              <Video
                ref={videoRef}
                source={{ uri }}
                style={StyleSheet.absoluteFill}
                resizeMode={ResizeMode.CONTAIN}
                shouldPlay
                isLooping
                progressUpdateIntervalMillis={250}
                onPlaybackStatusUpdate={(s) => {
                  if (!s.isLoaded) return;
                  setEstado({ pos: s.positionMillis ?? 0, dur: s.durationMillis ?? 0, andando: !!s.isPlaying });
                }}
                onReadyForDisplay={() => setCargando(false)}
                onLoad={() => setCargando(false)}
                onError={() => onError?.()}
              />
            )}

            {/* Toque en cualquier parte = mostrar/ocultar controles.
                Mantener en los bordes = 2x. */}
            <Pressable
              style={StyleSheet.absoluteFill}
              onPress={tocar}
              onLongPress={mantener}
              delayLongPress={250}
              onPressOut={soltar}
            />
            </ZoomPellizco>

            {rapido && (
              <View style={[st.rapido, { top: topCartel }]} pointerEvents="none">
                <Text style={st.rapidoTexto}>2x</Text>
                <Ionicons name="play-forward" size={14} color="#fff" />
              </View>
            )}

            {cargando && (
              <View style={st.cargando} pointerEvents="none">
                <ActivityIndicator size="large" color="#fff" />
                <Text style={st.cargandoTexto}>Cargando video…</Text>
              </View>
            )}

            {controles && !cargando && !rapido && (
              <View style={st.capaControles} pointerEvents="box-none">
                {/* Salir de pantalla completa, arriba a la derecha */}
                {completa && (
                  <TouchableOpacity onPress={() => setCompleta(false)} hitSlop={14}
                    style={[st.cerrar, st.salirCompleta, { top: insets.top + 12 }]}>
                    <Ionicons name="close" size={22} color="#fff" />
                  </TouchableOpacity>
                )}

                <View style={st.filaCentro} pointerEvents="box-none">
                  <TouchableOpacity onPress={() => saltar(-SALTO)} style={st.botonChico} hitSlop={10}>
                    <Ionicons name="play-back" size={24} color="#fff" />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={playPausa} style={st.botonGrande} hitSlop={10}>
                    <Ionicons name={estado.andando ? 'pause' : 'play'} size={34} color="#fff" style={!estado.andando && { marginLeft: 4 }} />
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => saltar(SALTO)} style={st.botonChico} hitSlop={10}>
                    <Ionicons name="play-forward" size={24} color="#fff" />
                  </TouchableOpacity>
                </View>

                <View style={[st.filaAbajo, completa && { paddingBottom: insets.bottom + 14 }]}>
                  <Text style={st.tiempo}>{mmss(posMostrada)}</Text>
                  <View style={st.barraToque} onLayout={(e) => setAnchoBarra(e.nativeEvent.layout.width)} {...barra}>
                    <View style={st.barraFondo} pointerEvents="none">
                      <View style={[st.barraLlena, { width: `${progreso * 100}%` }]} />
                    </View>
                    <View style={[st.bolita, { left: progreso * anchoBarra - 8 }]} pointerEvents="none" />
                  </View>
                  <Text style={st.tiempo}>{mmss(estado.dur)}</Text>
                  <TouchableOpacity onPress={() => setCompleta((c) => !c)} hitSlop={10} style={{ marginLeft: 4 }}>
                    <Ionicons name={completa ? 'contract' : 'expand'} size={22} color="#fff" />
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </View>
        </View>
      )}
    </VentanaExpandible>
  );
}

const st = StyleSheet.create({
  ventana: { flex: 1, backgroundColor: '#15121a' },
  cabecera: {
    height: CABECERA, flexDirection: 'row', alignItems: 'center',
    paddingLeft: 16, paddingRight: 8, gap: 10,
  },
  titulo: { flex: 1, color: '#fff', fontSize: 16, fontWeight: '800' },
  cerrar: {
    width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
  zonaVideo: { flex: 1, backgroundColor: '#000' },
  rapido: {
    position: 'absolute', top: 14, alignSelf: 'center', flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: 'rgba(0,0,0,0.55)',
  },
  rapidoTexto: { color: '#fff', fontSize: 14, fontWeight: '800' },
  cargando: { ...StyleSheet.absoluteFillObject, alignItems: 'center', justifyContent: 'center', gap: 12 },
  cargandoTexto: { color: 'rgba(255,255,255,0.8)', fontSize: 13, fontWeight: '600' },
  capaControles: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.28)' },
  salirCompleta: { position: 'absolute', right: 14, backgroundColor: 'rgba(0,0,0,0.5)', zIndex: 2 },
  filaCentro: {
    ...StyleSheet.absoluteFillObject, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 34,
  },
  botonChico: {
    width: 50, height: 50, borderRadius: 25, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  botonGrande: {
    width: 70, height: 70, borderRadius: 35, alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
  filaAbajo: {
    position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', alignItems: 'center', gap: 10,
    paddingHorizontal: 14, paddingTop: 10, paddingBottom: 14,
  },
  tiempo: { color: '#fff', fontSize: 12, fontWeight: '700', fontVariant: ['tabular-nums'] },
  barraToque: { flex: 1, height: 30, justifyContent: 'center' },
  barraFondo: { height: 4, borderRadius: 2, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  barraLlena: { height: 4, backgroundColor: '#fff' },
  bolita: {
    position: 'absolute', width: 16, height: 16, borderRadius: 8, backgroundColor: '#fff',
    top: 7,
  },
});
