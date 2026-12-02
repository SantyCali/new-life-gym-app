import { useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import Animated, {
  useSharedValue, useAnimatedStyle, withTiming, withDelay, withSequence, withRepeat,
  cancelAnimation, Easing,
} from 'react-native-reanimated';

// Festejo de la meta diaria, en el mismo círculo de pasos de Inicio:
//  1. Una luz dorada (cometa con estela) da una vuelta completa al anillo.
//  2. Al cerrar la vuelta: un "bloom" suave, dos ondas finas que se abren y
//     destellos dorados (puntos y ✦) que salen hacia afuera y se apagan.
// Va encima del ProgressRing, del mismo tamaño, y no toca los toques. Se
// dispara cambiando `disparo` (sube de a uno cada vez que hay que festejar).
// Corre en el hilo de la interfaz (Reanimated) y solo anima opacity y transform.

export const ORO = {
  claro:   '#FFF1B8',
  medio:   '#F5C542',
  fuerte:  '#D4A017',
  viejo:   '#A87A06',
};
// Degradé del arco cuando la meta está cumplida.
export const DEGRADE_ORO = [ORO.claro, ORO.medio, ORO.fuerte, ORO.viejo];

export const VUELTA = 1000; // lo que tarda la luz en dar la vuelta
const ESTELA = 14;
const DESTELLOS = 16;

function Cometa({ disparo, radio, tam }) {
  const giro = useSharedValue(0);
  const vis = useSharedValue(0);
  useEffect(() => {
    if (!disparo) return;
    giro.value = 0;
    vis.value = withSequence(
      withTiming(1, { duration: 120 }),
      withDelay(VUELTA - 240, withTiming(0, { duration: 260 })),
    );
    giro.value = withTiming(360, { duration: VUELTA, easing: Easing.inOut(Easing.cubic) });
  }, [disparo, giro, vis]);

  const estilo = useAnimatedStyle(() => ({
    opacity: vis.value,
    transform: [{ rotate: `${giro.value}deg` }],
  }));

  // Cabeza arriba (12 en punto) y la estela hacia atrás, siguiendo el arco.
  const puntos = useMemo(() => Array.from({ length: ESTELA }, (_, k) => {
    const a = (-k * 3.2 * Math.PI) / 180;
    const d = k === 0 ? 12 : Math.max(3, 9 - k * 0.45);
    return {
      left: tam / 2 + Math.sin(a) * radio - d / 2,
      top: tam / 2 - Math.cos(a) * radio - d / 2,
      d,
      opacity: k === 0 ? 1 : 0.85 * (1 - k / ESTELA),
      color: k === 0 ? '#FFFFFF' : k < 4 ? ORO.claro : ORO.medio,
    };
  }), [radio, tam]);

  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, estilo]}>
      {puntos.map((p, k) => (
        <View
          key={k}
          style={{
            position: 'absolute', left: p.left, top: p.top,
            width: p.d, height: p.d, borderRadius: p.d / 2,
            backgroundColor: p.color, opacity: p.opacity,
            ...(k === 0 ? st.cabeza : null),
          }}
        />
      ))}
    </Animated.View>
  );
}

function Onda({ disparo, espera, tam, grosor }) {
  const t = useSharedValue(0);
  useEffect(() => {
    if (!disparo) return;
    t.value = 0;
    t.value = withDelay(espera, withTiming(1, { duration: 1000, easing: Easing.out(Easing.cubic) }));
  }, [disparo, espera, t]);
  const estilo = useAnimatedStyle(() => ({
    opacity: t.value === 0 ? 0 : 0.8 * (1 - t.value),
    transform: [{ scale: 1 + t.value * 0.32 }],
  }));
  return (
    <Animated.View
      pointerEvents="none"
      style={[st.onda, { width: tam, height: tam, borderRadius: tam / 2, borderWidth: grosor }, estilo]}
    />
  );
}

function Destello({ disparo, i, radio }) {
  const t = useSharedValue(0);
  const d = useMemo(() => {
    const angulo = (i / DESTELLOS) * Math.PI * 2 + (i % 2 ? 0.12 : -0.08);
    const estrella = i % 3 === 0;
    return {
      cos: Math.cos(angulo),
      sin: Math.sin(angulo),
      desde: radio + 6,
      hasta: radio + 26 + (i % 4) * 9,
      estrella,
      tam: estrella ? 13 + (i % 2) * 4 : 3 + (i % 3),
      color: i % 2 ? ORO.medio : ORO.claro,
      espera: (i % 4) * 40,
    };
  }, [i, radio]);

  useEffect(() => {
    if (!disparo) return;
    t.value = 0;
    t.value = withDelay(d.espera, withTiming(1, { duration: 1100, easing: Easing.out(Easing.quad) }));
  }, [disparo, d, t]);

  const estilo = useAnimatedStyle(() => {
    const v = t.value;
    const r = d.desde + (d.hasta - d.desde) * v;
    const opacity = v === 0 ? 0 : v < 0.12 ? v / 0.12 : Math.max(0, 1 - (v - 0.12) / 0.88);
    return {
      opacity,
      transform: [
        { translateX: d.cos * r },
        { translateY: d.sin * r },
        { scale: d.estrella ? 0.6 + Math.sin(v * Math.PI) * 0.6 : 1 },
        { rotate: d.estrella ? `${v * 90}deg` : '0deg' },
      ],
    };
  });

  return (
    <Animated.View pointerEvents="none" style={[st.destello, estilo]}>
      {d.estrella
        ? <Text style={[st.estrella, { fontSize: d.tam, color: d.color }]}>✦</Text>
        : <View style={{ width: d.tam, height: d.tam, borderRadius: d.tam / 2, backgroundColor: d.color }} />}
    </Animated.View>
  );
}

// ── Oro vivo ──────────────────────────────────────────────────────────────────
// Mientras la meta de hoy está cumplida, el anillo dorado no queda quieto: un
// reflejo de luz lo recorre despacio, sin parar, y un resplandor respira
// alrededor. Con `activa` en false se apaga y deja de animar (por ejemplo,
// cuando Inicio no está a la vista).
const VUELTA_REFLEJO = 4200;
const ESTELA_REFLEJO = 16;

export function OroVivo({ activa, tam, radio, grosor }) {
  const giro = useSharedValue(0);
  const respiro = useSharedValue(0);
  const encendido = useSharedValue(0);

  useEffect(() => {
    if (activa) {
      giro.value = 0;
      giro.value = withRepeat(withTiming(360, { duration: VUELTA_REFLEJO, easing: Easing.linear }), -1, false);
      respiro.value = withRepeat(withTiming(1, { duration: 1800, easing: Easing.inOut(Easing.sin) }), -1, true);
      encendido.value = withTiming(1, { duration: 700 });
    } else {
      encendido.value = withTiming(0, { duration: 200 });
      cancelAnimation(giro);
      cancelAnimation(respiro);
    }
  }, [activa, giro, respiro, encendido]);

  const estiloReflejo = useAnimatedStyle(() => ({
    opacity: encendido.value * 0.9,
    transform: [{ rotate: `${giro.value}deg` }],
  }));
  const estiloHalo = useAnimatedStyle(() => ({
    opacity: encendido.value * (0.1 + 0.16 * respiro.value),
    transform: [{ scale: 1 + 0.025 * respiro.value }],
  }));

  // Reflejo: punto de luz blanca y estela dorada que se desvanece, sobre el arco.
  const puntos = useMemo(() => Array.from({ length: ESTELA_REFLEJO }, (_, k) => {
    const a = (-k * 2.6 * Math.PI) / 180;
    const d = k === 0 ? 7 : Math.max(2.5, 6 - k * 0.25);
    return {
      left: tam / 2 + Math.sin(a) * radio - d / 2,
      top: tam / 2 - Math.cos(a) * radio - d / 2,
      d,
      opacity: k === 0 ? 0.95 : 0.7 * (1 - k / ESTELA_REFLEJO),
      color: k < 3 ? '#FFFFFF' : ORO.claro,
    };
  }), [radio, tam]);

  const anchoHalo = 22;
  const halo = (radio + grosor / 2 + anchoHalo / 2) * 2;

  return (
    <View pointerEvents="none" style={[st.capa, { width: tam, height: tam }]}>
      <Animated.View
        style={[st.halo, { width: halo, height: halo, borderRadius: halo / 2, borderWidth: anchoHalo }, estiloHalo]}
      />
      <Animated.View style={[StyleSheet.absoluteFill, estiloReflejo]}>
        {puntos.map((p, k) => (
          <View
            key={k}
            style={{
              position: 'absolute', left: p.left, top: p.top,
              width: p.d, height: p.d, borderRadius: p.d / 2,
              backgroundColor: p.color, opacity: p.opacity,
              ...(k === 0 ? st.cabeza : null),
            }}
          />
        ))}
      </Animated.View>
    </View>
  );
}

export default function BrilloMeta({ disparo, tam, radio }) {
  // El estallido arranca cuando la luz cierra la vuelta.
  const [estallido, setEstallido] = useState(0);
  useEffect(() => {
    if (!disparo) return;
    const t = setTimeout(() => setEstallido(disparo), VUELTA - 60);
    return () => clearTimeout(t);
  }, [disparo]);

  const bloom = useSharedValue(0);
  useEffect(() => {
    if (!estallido) return;
    bloom.value = 0;
    bloom.value = withSequence(
      withTiming(1, { duration: 220, easing: Easing.out(Easing.quad) }),
      withTiming(0, { duration: 900, easing: Easing.in(Easing.quad) }),
    );
  }, [estallido, bloom]);
  const estiloBloom = useAnimatedStyle(() => ({
    opacity: bloom.value * 0.22,
    transform: [{ scale: 0.95 + bloom.value * 0.12 }],
  }));

  return (
    <View pointerEvents="none" style={[st.capa, { width: tam, height: tam }]}>
      <Animated.View
        style={[st.bloom, { width: radio * 2.25, height: radio * 2.25, borderRadius: radio * 1.125 }, estiloBloom]}
      />
      <Cometa disparo={disparo} radio={radio} tam={tam} />
      <Onda disparo={estallido} espera={0}   tam={radio * 2} grosor={2.5} />
      <Onda disparo={estallido} espera={140} tam={radio * 2} grosor={1.2} />
      {Array.from({ length: DESTELLOS }, (_, i) => (
        <Destello key={i} i={i} disparo={estallido} radio={radio} />
      ))}
    </View>
  );
}

const st = StyleSheet.create({
  capa: {
    position: 'absolute',
    top: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cabeza: {
    shadowColor: ORO.medio,
    shadowOpacity: 1,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 0 },
    elevation: 6,
  },
  bloom: {
    position: 'absolute',
    backgroundColor: ORO.medio,
  },
  halo: {
    position: 'absolute',
    borderColor: ORO.medio,
  },
  onda: {
    position: 'absolute',
    borderColor: ORO.medio,
  },
  destello: {
    position: 'absolute',
    alignItems: 'center',
    justifyContent: 'center',
  },
  estrella: {
    fontWeight: '900',
    textShadowColor: ORO.medio,
    textShadowRadius: 6,
    textShadowOffset: { width: 0, height: 0 },
  },
});
