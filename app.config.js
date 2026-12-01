// Extiende app.json con lo que depende del entorno de build.
const fs = require("node:fs");
const path = require("node:path");

/**
 * FCM (push en Android). El archivo sale de la variable de archivo de EAS
 * `GOOGLE_SERVICES_JSON` en los builds, o de ./google-services.json en local.
 * No se versiona: trae la API key de Firebase y los escáneres de secretos del
 * repo la marcarían. Sin archivo el build sigue funcionando y la app avisa
 * que los avisos de Android no están disponibles.
 */
function googleServicesFile() {
  const candidate = process.env.GOOGLE_SERVICES_JSON ?? "./google-services.json";
  return fs.existsSync(path.resolve(__dirname, candidate)) ? candidate : null;
}

module.exports = ({ config }) => {
  const file = googleServicesFile();
  return {
    ...config,
    android: {
      ...config.android,
      ...(file ? { googleServicesFile: file } : {}),
    },
    extra: {
      ...config.extra,
      androidPushConfigured: file !== null,
    },
  };
};
