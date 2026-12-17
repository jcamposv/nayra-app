# Capturas de App Store por idioma

Las capturas de `store/apple/screenshot/<locale>/` (iPhone 6.5" = 1242×2688 e
iPad 13" = 2064×2752, 5 por tamaño) las toma `eas metadata` desde
`store.config.json`. es-MX y es-ES vienen de un diseño externo; **en-US y
pt-BR** se generan con estos scripts: capturas crudas del simulador con la app
en ese idioma, compuestas con el mismo estilo (fondo oscuro, titular en
mayúsculas, marco de aparato, adornos recortados de las capturas es-MX).

1. Datos de demostración (sin producción, sin fotos de clientes):
   `LANG_DEMO=en node scripts/store-apple/mock-api.mjs` (o `pt-BR`), y Metro con
   `EXPO_PUBLIC_API_URL=http://localhost:3999 npx expo start --dev-client`.
2. Simulador en el idioma (iPhone 18 Pro Max → 1320×2868; iPad Pro 13" → 2064×2752),
   barra de estado con `xcrun simctl status_bar <udid> override --time 9:41 ...`.
   Con la app abierta, `xcrun simctl openurl <udid>` y `simctl io <udid> screenshot`:
   - `nayra://access` → `01-acceso.png`
   - `nayra://a/ABCDE-FGHIJ` → `02-galeria.png`
   - `nayra://gallery/f1` (tras abrir la galería) → `03-visor.png`
   - `nayra://gallery/download` con el canje ya hecho → `04-descarga.png`

   Dejarlas en `$RAW_ROOT/<locale>/iphone` y `$RAW_ROOT/<locale>/ipad`
   (por defecto `/tmp/nayra-store-raw`).
   Para la de descarga se usó un parche local temporal en
   `src/app/gallery/download.tsx` (canjear el código al abrir, sin teclear);
   no se versiona. La protección anti-captura del simulador no estorbó.
3. `node scripts/store-apple/compose.mjs en-US` (o `pt-BR`). Requiere `sharp`
   y Python 3 con Pillow (el texto usa las fuentes de `assets/fonts`).

Salen JPEG (calidad 88) para mantener el repo ligero.
