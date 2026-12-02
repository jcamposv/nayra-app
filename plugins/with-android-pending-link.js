// Enlaces que llegan mientras React Native arranca (NAT-14). Con la app ya
// abierta pero el JS aún cargando, el enlace entra por `onNewIntent` y
// `ReactHostImpl.onNewIntent` lo descarta porque todavía no hay contexto
// («Tried to access onNewIntent while context is not ready»). Después,
// `Linking.getInitialURL()` lee el intent con el que se abrió la actividad,
// no el del enlace, y la app se queda en la bienvenida.
//
// Guardar el intent con `setIntent` hace que `getInitialURL()` devuelva el
// enlace cuando el JS arranca. Con el JS ya corriendo no cambia nada: el
// evento `url` sigue llegando como siempre.
const { withMainActivity } = require("expo/config-plugins");

const OVERRIDE = `
  override fun onNewIntent(intent: Intent) {
    // Ver plugins/with-android-pending-link.js.
    if (intent.data != null) setIntent(intent)
    super.onNewIntent(intent)
  }
`;

module.exports = function withAndroidPendingLink(config) {
  return withMainActivity(config, (mod) => {
    if (mod.modResults.language !== "kt") {
      throw new Error("with-android-pending-link solo admite un MainActivity en Kotlin.");
    }
    let contents = mod.modResults.contents;
    if (!contents.includes("import android.content.Intent")) {
      contents = contents.replace("import android.os.Bundle", "import android.content.Intent\nimport android.os.Bundle");
    }
    if (!contents.includes("with-android-pending-link")) {
      const anchor = "class MainActivity : ReactActivity() {";
      if (!contents.includes(anchor)) {
        throw new Error("with-android-pending-link: MainActivity no tiene la forma esperada.");
      }
      contents = contents.replace(anchor, anchor + OVERRIDE);
    }
    mod.modResults.contents = contents;
    return mod;
  });
};
