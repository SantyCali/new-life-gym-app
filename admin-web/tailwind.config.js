/** @type {import('tailwindcss').Config} */
export default {
  darkMode: 'class',
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans:    ['Inter', 'ui-sans-serif', 'system-ui', 'sans-serif'],
        display: ['"Plus Jakarta Sans"', 'Inter', 'ui-sans-serif', 'sans-serif'],
        mono:    ['"JetBrains Mono"', 'ui-monospace', 'monospace'],
      },
      colors: {
        // Paleta de The House of Fitness: fondo negro violáceo, violeta neón
        // del logo como color de acción y cian como secundario. El violeta es
        // claro, así que todo lo que va encima suyo usa `onAccent` (casi negro).
        bg:               '#110d1a',
        surface:          '#110d1a',
        surfaceLowest:    '#0b0812',
        surfaceLow:       '#1a1525',
        surfaceContainer: '#1f1a2b',
        surfaceHigh:      '#2a2437',
        surfaceHighest:   '#352e43',
        border:           '#2e2840',
        text:             '#e6e0f0',
        textSecondary:    '#a79fb8',
        textTertiary:     '#81798f',
        accent:           '#c84dff',
        accentDim:        '#a632e6',
        onAccent:         '#1b0029',
        cyan:             '#00dbe9',
        cyanSoft:         '#7df4ff',
        // Semánticos de estado de cuota: al día = violeta, por vencer = cian,
        // vencido = rojo.
        success:          '#c84dff',
        warning:          '#00dbe9',
        danger:           '#ffb4ab',
        dangerStrong:     '#93000a',
      },
      letterSpacing: {
        caps: '0.08em',
      },
      boxShadow: {
        glow:      '0 0 12px rgba(200, 77, 255, 0.4)',
        glowSoft:  '0 0 8px rgba(200, 77, 255, 0.3)',
        glowCyan:  '0 0 8px rgba(0, 219, 233, 0.35)',
      },
    },
  },
  plugins: [],
};
