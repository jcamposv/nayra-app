// Ciclo de vida UIScene en iOS (NAT-03). Con el SDK de iOS 27 (Xcode 27),
// UIKit aborta al arrancar si la app no declara UIApplicationSceneManifest.
//
// Expo SDK 57 ya trae la pieza nativa (`ExpoAppSceneDelegate` y
// `ExpoReactNativeFactoryProvider` en expo 57.0.34), pero su plantilla de
// prebuild sigue creando la ventana en el AppDelegate. Este plugin deja el
// proyecto como la plantilla de SDK 58 (expo-template-bare-minimum@58):
//
// 1. `SceneDelegate.swift`, subclase de `ExpoAppSceneDelegate`, que crea la
//    ventana y arranca React Native.
// 2. `UIApplicationSceneManifest` en el Info.plist, apuntando a ese delegate.
// 3. El AppDelegate deja de crear la ventana y expone la factory.
//
// Al pasar a SDK 58 este plugin sobra: hay que quitarlo de app.json.
const fs = require("node:fs");
const path = require("node:path");
const {
  IOSConfig,
  withAppDelegate,
  withDangerousMod,
  withInfoPlist,
  withXcodeProject,
} = require("expo/config-plugins");

const FILE = "SceneDelegate.swift";

const SCENE_DELEGATE = `internal import Expo

// Generado por plugins/with-ios-scene-lifecycle.js (ciclo de vida UIScene).
@objc(SceneDelegate)
class SceneDelegate: ExpoAppSceneDelegate {
  // Extension point for config plugins.
}
`;

/** El bloque que crea la ventana en la plantilla de SDK 57. */
const WINDOW_BLOCK =
  /\n#if os\(iOS\) \|\| os\(tvOS\)\n\s*window = UIWindow\(frame: UIScreen\.main\.bounds\)\n\s*factory\.startReactNative\([\s\S]*?\)\n#endif\n/;

function patchAppDelegate(contents) {
  if (contents.includes("ExpoReactNativeFactoryProvider")) return contents;
  let next = contents.replace(
    "class AppDelegate: ExpoAppDelegate {",
    "class AppDelegate: ExpoAppDelegate, ExpoReactNativeFactoryProvider {",
  );
  next = next.replace(
    WINDOW_BLOCK,
    "\n    // La ventana la crea SceneDelegate (ciclo de vida UIScene, iOS 27).\n",
  );
  if (next === contents || next.includes("UIWindow(frame:")) {
    throw new Error(
      "with-ios-scene-lifecycle: el AppDelegate no tiene la forma de la plantilla de SDK 57; revisa el plugin.",
    );
  }
  return next;
}

module.exports = function withIosSceneLifecycle(config) {
  config = withAppDelegate(config, (mod) => {
    if (mod.modResults.language !== "swift") {
      throw new Error("with-ios-scene-lifecycle solo admite un AppDelegate en Swift.");
    }
    mod.modResults.contents = patchAppDelegate(mod.modResults.contents);
    return mod;
  });

  config = withInfoPlist(config, (mod) => {
    mod.modResults.UIApplicationSceneManifest = {
      UIApplicationSupportsMultipleScenes: false,
      UISceneConfigurations: {
        UIWindowSceneSessionRoleApplication: [
          {
            UISceneConfigurationName: "Default Configuration",
            UISceneDelegateClassName: "$(PRODUCT_MODULE_NAME).SceneDelegate",
          },
        ],
      },
    };
    return mod;
  });

  config = withDangerousMod(config, [
    "ios",
    (mod) => {
      const projectName = IOSConfig.XcodeUtils.getProjectName(mod.modRequest.projectRoot);
      const target = path.join(mod.modRequest.platformProjectRoot, projectName, FILE);
      fs.writeFileSync(target, SCENE_DELEGATE);
      return mod;
    },
  ]);

  config = withXcodeProject(config, (mod) => {
    const projectName = IOSConfig.XcodeUtils.getProjectName(mod.modRequest.projectRoot);
    const filepath = `${projectName}/${FILE}`;
    if (!mod.modResults.hasFile(filepath)) {
      IOSConfig.XcodeUtils.addBuildSourceFileToGroup({
        filepath,
        groupName: projectName,
        project: mod.modResults,
      });
    }
    return mod;
  });

  return config;
};
