/**
 * Nayra · «Sala blanca». Espejo de `src/app/globals.css` en la app web:
 * paredes blancas, la obra enmarcada, cartelas pequeñas. Sin verde, sin
 * sombras, sin degradados y con radio de 2px.
 *
 * Vino: solo el corazón de favoritas. Ámbar: solo el punto de estado de 7px
 * y el logo; nunca como color de texto.
 */
export const colors = {
  /** Lienzo. */
  canvas: "#FFFFFF",
  /** Bandas, paneles y campos. */
  surface: "#F5F5F4",
  /** Líneas de 1px. */
  border: "#E2E2E0",
  /** Borde de campos: con #E2E2E0 el campo no llega a 3:1 sobre blanco. */
  input: "#5E5E5C",
  /** Titulares, cuerpo y botón principal. */
  foreground: "#131313",
  /** Texto secundario; es el gris más claro permitido para texto. */
  muted: "#5E5E5C",
  primary: "#131313",
  onPrimary: "#FFFFFF",
  wine: "#7A1F33",
  amber: "#F5A524",
  warning: "#8A5A00",
  destructive: "#B3261E",
  scrim: "rgba(15, 15, 15, 0.45)",
} as const;

/** Set oscuro: el visor de fotos y los bloques oscuros. */
export const dark = {
  canvas: "#0F0F0F",
  surface: "#1A1A1A",
  border: "#2E2E2E",
  foreground: "#F5F5F3",
  muted: "#A8A8A5",
} as const;

/** Radio único de la marca; los círculos (punto, corazón) son la excepción. */
export const radius = { sm: 2, pill: 999 } as const;

export const spacing = { xs: 4, sm: 8, md: 16, lg: 24, xl: 32 } as const;

/**
 * Instrument Serif para titulares, Instrument Sans para el texto y Geist
 * 600 solo para la palabra «nayra» del logo.
 *
 * Se cargan en tiempo de ejecución con `useFonts` (ver `app/_layout.tsx`) y
 * no con el config plugin de expo-font: así el cambio viaja por OTA al
 * runtime ya publicado. Los nombres coinciden con el PostScript de cada TTF
 * para que, si más adelante se embeben en el binario, no haya que tocar
 * nada aquí.
 */
export const fonts = {
  serif: "InstrumentSerif-Regular",
  sans: "InstrumentSans-Regular",
  sansMedium: "InstrumentSans-Medium",
  sansSemibold: "InstrumentSans-SemiBold",
  wordmark: "Geist-SemiBold",
} as const;

export const FONT_SOURCES = {
  [fonts.serif]: require("../../assets/fonts/InstrumentSerif-Regular.ttf"),
  [fonts.sans]: require("../../assets/fonts/InstrumentSans-Regular.ttf"),
  [fonts.sansMedium]: require("../../assets/fonts/InstrumentSans-Medium.ttf"),
  [fonts.sansSemibold]: require("../../assets/fonts/InstrumentSans-SemiBold.ttf"),
  [fonts.wordmark]: require("../../assets/fonts/Geist-SemiBold.ttf"),
} as const;

export const fontSize = {
  xs: 13,
  sm: 15,
  md: 17,
  lg: 20,
  xl: 32,
} as const;

/** Titulares de serif: -0.01em del diseño, en puntos. */
export const serifTracking = (size: number) => -0.01 * size;
