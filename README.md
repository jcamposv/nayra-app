# Nayra App

Una sola app con dos entradas:

- **«Tengo un código»** — visor nativo de galerías para el cliente final de
  [Nayra](../nayra), sin cuenta y con bloqueo de captura de pantalla a nivel
  de sistema operativo.
- **«Soy fotógrafo»** — la cuenta de la web en el bolsillo: galerías con su
  actividad, compartir, códigos de descarga, agenda y avisos push. Ver
  [Modo fotógrafo](#modo-fotógrafo).

El cliente abre su galería con un **código de 10 caracteres** que le da su
fotógrafo — sin cuenta, sin correo, sin contraseña. Ve sus fotos, marca
favoritas, envía la selección y, cuando el fotógrafo libera las compradas,
las descarga.

## Por qué existe

El navegador no puede pedirle nada al sistema operativo. Una app nativa sí:
en Android `FLAG_SECURE` bloquea de verdad la captura y la grabación, y en
iOS 13+ `expo-screen-capture` bloquea ambas. Sin eso, cualquiera captura las
previews y les quita la marca de agua con IA en segundos.

Lo que **no** resuelve: fotografiar la pantalla con otro teléfono. Ningún
producto lo resuelve. Lo que lo mitiga es que las previews van a baja
resolución y con marca, así que la captura no sirve para imprimir.

## Navegación

```
/            arranque: vuelve a la última entrada usada
/welcome     las dos entradas (cliente y fotógrafo)
/access      pedir código (hero + formulario)
/galleries   tus galerías guardadas
/gallery     la galería activa (aquí vive la protección)
  /gallery/[photoId]   visor a pantalla completa
  /gallery/submit      confirmar y enviar selección
  /gallery/download    canjear código y descargar
```

El dispositivo guarda **varias galerías**, no una: un cliente puede tener la
de su boda y la de la sesión familiar, o de dos fotógrafos distintos. Sin eso,
ver la otra obligaba a salir y volver a teclear el código — y no había ni
forma de salir.

El arranque no añade pasos de más: sin galerías pide el código, con una entra
directo, con varias muestra la lista. Desde el menú de la galería se llega a
"Tus galerías" (cambiar o añadir otra) y a "Salir de la galería", que quita
solo esa y deja el resto.

Cada sesión vive en su propia clave de `expo-secure-store`, con un índice
aparte que solo lleva ids: SecureStore no promete funcionar con valores
grandes en Android, y un único blob con todas crecería sin techo.

## Modo fotógrafo

```
/studio/login                     inicio de sesión (cuenta de la web)
/studio                           pestañas: Galerías · Agenda · Ajustes
/studio/gallery/[id]              actividad, selección y atajos para entregar
/studio/gallery/[id]/selection    favoritas con miniaturas, código y nota
/studio/gallery/[id]/share        WhatsApp, hoja nativa y QR
/studio/gallery/[id]/codes        códigos de descarga: usos, vencimiento, revocar
/studio/gallery/[id]/new-code     crear código (el código en claro se ve una vez)
/studio/appointment/[id]          crear (`new`) o editar una cita
/studio/types                     tipos de cita con color
```

- **API:** `/api/studio/v1` de la web (contrato en `src/app/api/studio/v1/CONTRACT.md`
  del repo `nayra`). Cliente en `src/api/studio.ts`: manda el `access_token` de
  Supabase, refresca y reintenta una vez ante un `401`, bloquea la app con una
  explicación ante `403 no_studio` / `email_unverified`, y reintenta las
  lecturas tras un `429`.
- **Sesión:** `@supabase/supabase-js` con SecureStore como almacenamiento
  (`src/lib/studio/chunked-storage.ts` parte la sesión en trozos: pasa de los
  2 KB que SecureStore admite en Android). Al cerrar sesión se usa
  `scope: "local"`, que no cierra la sesión de la web.
- **Biometría:** opcional desde Ajustes (`expo-local-authentication`); se pide
  al abrir y al volver tras un minuto en segundo plano. En iOS, una ventana
  opaca cubre la escena. Las citas, «Nuevo código» y los selectores viven
  dentro del navegador protegido. Tras desbloquear se conserva el borrador.
  El estudio oculta sus avisos informativos y descarta sus confirmaciones.
- **Avisos push:** `expo-notifications`. El permiso se pide desde la
  invitación de la lista de galerías o desde Ajustes, nunca al arrancar. El
  token se registra en `POST /devices` (con un `installationId` propio) al
  iniciar sesión y en cada arranque, y se borra con `DELETE /devices` al
  cerrar sesión. Tocar un aviso abre su pantalla
  (`src/lib/studio/notification-route.ts`).
- **Métricas:** el backend cuenta la instalación con el primer `POST /devices`
  y la actividad semanal con cualquier request con sesión; la app no llama a
  nada aparte.
- **Agenda:** se pinta en la zona horaria del estudio (`/me`), no en la del
  teléfono (`src/lib/studio/tz.ts`).
- **Captura de pantalla:** el bloqueo sigue solo en `gallery/` (modo
  cliente). El modo fotógrafo no lo necesita.

Variables (`.env.example`): `EXPO_PUBLIC_SUPABASE_URL` y
`EXPO_PUBLIC_SUPABASE_ANON_KEY`, los mismos valores públicos que usa la web.
Sin ellas el modo cliente funciona igual y el login del fotógrafo lo explica.
Para builds y OTA tienen que estar en las variables de EAS de cada entorno.

**Push en Android** necesita FCM. `app.config.js` pone
`android.googleServicesFile` solo si el archivo existe: en EAS sale de la
variable de archivo `GOOGLE_SERVICES_JSON` y en local de
`./google-services.json` (ignorado por git: trae la API key de Firebase y los
escáneres de secretos la marcan, aunque esté restringida al paquete). Además
hay que subir la clave de cuenta de servicio FCM V1 en `eas credentials`.
Sin el archivo el build funciona y Ajustes dice que los avisos de Android aún
no están disponibles. **En iOS** EAS configura la clave de APNs al hacer el
build.

```bash
eas env:create --name GOOGLE_SERVICES_JSON --type file --value ./google-services.json \
  --visibility sensitive --environment preview --environment production
```

## Pruebas

```bash
pnpm test        # node --test: zonas horarias, rutas de avisos, almacenamiento, errores, montos
pnpm typecheck
pnpm lint
```

## Marca

Todo sale del proyecto web (`../nayra`), no de valores inventados:

Dirección «Sala blanca»: tinta `#131313` sobre blanco, sin verde, sombras ni
degradados, radio de 2px. Vino `#7A1F33` solo en el corazón de favoritas; ámbar
`#F5A524` solo en el punto de estado de 7px y en el logo.

| Pieza | Origen |
|---|---|
| Paleta clara y oscura (`src/lib/theme.ts`) | `src/app/globals.css` |
| Logo en pantalla (`src/components/logo.tsx`) | el colibrí de `src/components/shared/logo.tsx`, en SVG, con «nayra» en Geist 600 como texto |
| Icono, splash y adaptive icon | el ícono del colibrí sobre `#131313` con el punto ámbar; splash blanco |
| Tipografías | Instrument Serif (títulos), Instrument Sans (texto) y Geist 600 (palabra del logo) |

Las tipografías van **embebidas por el config plugin de `expo-font`** y además
se cargan con `useFonts` (`src/app/_layout.tsx`): lo segundo es lo que hizo
llegar la marca por OTA a binarios que aún no las traían. Los archivos de
`assets/fonts/` se llaman como el nombre PostScript de cada TTF: iOS resuelve
la familia por el nombre PostScript y Android por el del archivo, así que si
no coinciden una de las dos plataformas cae al tipo del sistema sin avisar.
Las licencias OFL están junto a los archivos.

La galería muestra el logo del estudio cuando tiene `custom_branding`
(Esencial+) y el de Nayra con "Hecho con Nayra" cuando no — misma regla que la
galería web.

## Stack

- Expo SDK 57 · React Native 0.86 · expo-router · TypeScript estricto
- `expo-screen-capture` (protección) · `expo-secure-store` (sesión)
- `expo-image` con `cacheKey` estable · `@shopify/flash-list`
- react-i18next — español (fuente de verdad), portugués de Brasil e inglés;
  `es-ES` es una capa con solo lo que cambia en España
- Modo fotógrafo: `@supabase/supabase-js`, `expo-notifications`,
  `expo-local-authentication`, `qrcode` (QR dibujado en SVG)

## Arranque

```bash
pnpm install
cp .env.example .env      # apunta EXPO_PUBLIC_API_URL a tu Nayra
npx expo run:ios          # o run:android
```

**No funciona con Expo Go**: `expo-screen-capture` es un módulo nativo, así
que hace falta un development build.

### Parche de `expo-modules-jsi`

`patches/expo-modules-jsi@57.0.6.patch` quita `SWIFT_RETURNS_RETAINED` de dos
constructores de `RuntimeScheduler.h`. Sin él, **el build de iOS falla con
Xcode 26.2**: el Swift nuevo procesa esas anotaciones antes de ver el
`SWIFT_SHARED_REFERENCE` que la clase declara al final, y las rechaza. La
clase sigue siendo un tipo de referencia compartida con su propio
retain/release, así que Swift le aplica igual la convención `+1` — quitar la
anotación explícita no cambia la semántica.

Es un bug upstream de Expo (57.0.6 es la última estable de SDK 57). Cuando lo
arreglen, borrar el parche y la entrada de `pnpm-workspace.yaml`.

En un dispositivo físico, `localhost` es el propio teléfono: hay que poner la
IP LAN de la máquina en `EXPO_PUBLIC_API_URL`.

## Enlaces que abren la app

El cliente no debería teclear diez caracteres si puede tocar un enlace.

```
https://app.nayraphoto.com/a/<código>   ← enlace universal (no pregunta)
nayra://a/<código>                      ← esquema propio (iOS pide confirmar)
```

Ambos entran por `src/app/a/[code].tsx`, que canjea el código y va derecho a
la galería. Si falla, manda a `/access` con el código ya escrito y el motivo,
para que el cliente no tenga que reescribirlo.

El esquema propio funciona desde el primer build y sirve para probar:

```bash
xcrun simctl openurl booted "nayra://a/XXXXXXXXXX"
```

Los enlaces `https://` requieren, además de `associatedDomains` e
`intentFilters` (ya en `app.json`), que el servidor publique los ficheros de
asociación — ver el README de `../nayra`. Sin ellos el enlace abre el
navegador y muestra la página con el código, que es una degradación aceptable.

## API

El modo cliente consume `/api/client/v1/*` de la app web de Nayra. Nunca habla
con Supabase ni con R2 directamente: no usa la llave anónima ni credenciales
de almacenamiento, solo baja bytes de URLs que el servidor ya firmó. (El modo
fotógrafo sí usa Supabase, solo para iniciar sesión.)

La sesión es un token HMAC que guarda el propio dispositivo; el servidor no
guarda ninguna fila por sesión. Cuando el fotógrafo regenera el enlace en su
panel, la sesión muere sola en el siguiente request.

## Releases & OTA

Los cambios **solo de JS/assets** se publican con EAS Update, sin pasar por la
revisión de las tiendas. La app busca la actualización al arrancar, la baja en
segundo plano (`checkAutomatically: ON_LOAD`, `fallbackToCacheTimeout: 0`) y la
aplica en el **siguiente** arranque: nunca bloquea el splash.

- **Canales:** el perfil `preview` de `eas.json` escucha el canal `preview`;
  `production`, el canal `production`. Cada canal lee la rama del mismo nombre.
- **`runtimeVersion: fingerprint`:** una actualización solo llega a binarios
  con el mismo código nativo. Si cambian dependencias nativas, plugins,
  `app.json` o `eas.json`, cambia el fingerprint y **hace falta un build nuevo**
  (y subirlo a las tiendas); las OTA viejas no le llegan.
- **`EXPO_PUBLIC_API_URL`** se incrusta al empaquetar. Para las OTA sale de las
  variables de EAS del entorno que pasas con `--environment`
  (`eas env:list preview|production`). En SDK 57 `eas update` exige
  `--environment` y falla sin él; el caso de usar el `.env` local cuando falta
  solo aplica a SDK 54 y anteriores.

Nada llega a clientes sin el visto bueno del dueño: primero `preview`, se
prueba en un build de preview, y solo entonces se promueve a `production`.

```bash
# 1. Publicar en preview (build interno)
npx eas-cli update --channel preview --environment preview -m "qué cambia"

# 2. Probar en un build de preview: abrir (baja), cerrar y volver a abrir (aplica).
#    Android e iOS tienen fingerprints distintos, así que el paso 1 imprime
#    DOS "Update group ID" (uno por plataforma). Si no los anotaste:
npx eas-cli update:list --branch preview

# 3. Con el OK del dueño, promover ESOS grupos a producción (mismo bundle).
#    Una vez por plataforma:
npx eas-cli update:republish --group <GROUP_ID_ANDROID> --destination-branch production -m "qué cambia"
npx eas-cli update:republish --group <GROUP_ID_IOS> --destination-branch production -m "qué cambia"

# Rollback en producción: republica el grupo anterior de la rama
# (si no hay anterior, vuelve al bundle embebido en el binario).
# También una vez por plataforma, con el último grupo de cada una:
npx eas-cli update:list --branch production
npx eas-cli update:rollback <GROUP_ID_ANDROID>
npx eas-cli update:rollback <GROUP_ID_IOS>

# Rollback directo al bundle que trae el binario de la tienda.
# Va por runtime, así que una vez por plataforma con SU "Runtime Version"
# (sale en `update:list --branch production`):
npx eas-cli update:roll-back-to-embedded --channel production --platform android --runtime-version <RUNTIME_ANDROID>
npx eas-cli update:roll-back-to-embedded --channel production --platform ios --runtime-version <RUNTIME_IOS>
```

Los rollbacks también se aplican en el siguiente arranque, igual que las
actualizaciones.

Los cambios nativos siguen el camino de siempre: subir `version` en
`app.json` y `package.json`, `eas build --profile production` y `eas submit`.

**OTA para la 1.0.2 de las tiendas:** desde el merge del ícono, splash y
tipografías embebidas, `main` tiene otro fingerprint y sus OTA ya no llegan a
la 1.0.2 (runtimes iOS `27828b3f83f199bb003498ff08311a86f27dd359`, Android
`743394974e7ff89515dee0aa99a5112fe0601f0b`). Mientras haya usuarios en 1.0.2,
una OTA para ellos se publica desde una rama creada en `536158e` (último
commit de `main` con ese runtime), con el arreglo aplicado encima; antes de
publicar, comprobar que `npx expo-updates fingerprint:generate --platform ios|android`
da esos dos hashes.

**16 KB (Google Play):** las `.so` de 64 bits de los AAB de SDK 57 ya están
alineadas a 16 KB (`p_align 0x4000`) y el bundle se genera con
`PAGE_ALIGNMENT_16K`; no hace falta configuración extra.

## Capturas para las tiendas

```bash
xcrun simctl io booted screenshot store/raw/01-acceso.png
node scripts/store-screenshots.mjs      # necesita sharp (devDependency)
```

Las crudas se toman en un **iPhone 17 Pro Max**: da 1320x2868, que es justo
el tamaño de 6.9" que pide App Store, así que no se reescalan. Google Play no
admite proporciones mayores de 1:2 y esa es 1:2.17, por eso sus imágenes se
componen sobre un lienzo 1080x1920.

El script produce también el icono de 512 y el gráfico destacado de 1024x500
que pide Play.

**Los titulares van en Manrope Bold, no en Newsreader.** librsvg en macOS no
resuelve las fuentes del repo por fontconfig — Manrope funciona solo porque
además está instalada en el sistema. En una ficha de tienda un titular en sans
pesada se lee mejor de todas formas.

**El simulador sí deja capturar** aunque la app bloquee las capturas: la
protección de iOS no se aplica ahí. En un dispositivo real hay que usar el
simulador para esto.

## Pruebas que importan

El simulador **no** reproduce el bloqueo de captura. Hay que probar en
dispositivo físico:

- Android: captura → negra. Grabación → negra. Conmutador → blanco.
- iOS 13+: captura → bloqueada. Conmutador → desenfocado.
- Aparato sin soporte → la galería no se muestra y lo explica.
- Galería de 300+ fotos: scroll fluido y las URLs se re-firman solas.

### Regresión del bloqueo del estudio en Android

Con la huella activa y datos de prueba, repetir por separado con un borrador
en «Editar tipo», con «Eliminar tipo» sin confirmar y con el selector de fecha
de una cita. Ir a Inicio, esperar 66 s, abrir desde el lanzador y cancelar la
huella. Sólo debe quedar el bloqueo. Desbloquear y comprobar que la hoja
responde, conserva el borrador y exige confirmar de nuevo para eliminar.
Repetir con 10 s fuera y comprobar que se vuelve sin pedir la huella.

Grabar también varios retornos a Galerías tras 66 s y revisar la animación
fotograma a fotograma. La miniatura de Recientes por sí sola no descarta
que se vean nombres durante la apertura.

### Regresión del bloqueo del estudio en iOS

Con Face ID habilitado y datos ficticios, abrir una cita desde Agenda y
repetir con «Nuevo código». Ir a Ajustes de iOS durante 66 s y grabar el
regreso. Revisar todos los fotogramas, incluso si el aviso biométrico tarda
en aparecer. Sólo deben verse la cubierta, el bloqueo y el aviso. Cancelar,
comprobar que no se puede tocar la hoja, reintentar y verificar que vuelve
el borrador. Repetir con un selector y con un aviso informativo. Comprobar
también que «Cerrar sesión» funciona tras cancelar la biometría. Repetir
con 10 s fuera y comprobar que la hoja sigue abierta sin pedir Face ID.
