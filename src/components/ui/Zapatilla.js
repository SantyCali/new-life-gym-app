import Svg, { Path } from 'react-native-svg';

// Zapatilla de running en línea (la del diseño de Inicio, calcada a mano):
// punta abajo a la izquierda, talón arriba a la derecha, tres cordones y una
// raya al costado. Se dibuja con trazos, del color que se le pase.
const CONTORNO =
  'M 43 147 C 35 145, 31 137, 34 128 C 38 118, 48 112, 55 106 L 82 75 L 97 52 ' +
  'C 101 46, 107 45, 112 49 L 120 57 C 125 61, 132 61, 138 57 L 145 44 ' +
  'C 147 34, 152 30, 159 29 C 166 29, 171 34, 173 40 L 185 69 ' +
  'C 188 77, 186 83, 180 87 L 105 136 C 92 145, 75 150, 58 151 C 52 151, 47 149, 43 147 Z';
// Los tres cordones salen del borde de arriba hacia adentro.
const CORDONES = 'M 87 69 L 107 82 M 75 85 L 95 97 M 64 101 L 82 112';
const RAYA = 'M 88 125 L 127 80';

export default function Zapatilla({ size = 36, color = '#FF3891', grosor = 10, style }) {
  // El dibujo ocupa ~172 x 140 del lienzo original (con aire para el trazo).
  return (
    <Svg width={size} height={size * (140 / 172)} viewBox="24 20 172 140" style={style}>
      <Path d={CONTORNO} fill="none" stroke={color} strokeWidth={grosor} strokeLinejoin="round" strokeLinecap="round" />
      <Path d={CORDONES} fill="none" stroke={color} strokeWidth={grosor} strokeLinejoin="round" strokeLinecap="round" />
      <Path d={RAYA} fill="none" stroke={color} strokeWidth={grosor} strokeLinecap="round" />
    </Svg>
  );
}
