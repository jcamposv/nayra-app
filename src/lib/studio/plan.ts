/**
 * Plan del estudio y la app para fotógrafos (contrato, sección «Plan»): la
 * app está en la prueba y en los planes pagos, no en Gratis. Sin imports para
 * probarlo con `node --test`.
 */

/**
 * `modules.app === false` cierra la app. Si el campo no viene (un servidor
 * anterior a la regla), la app sigue abierta como hasta ahora.
 */
export function appIncluded(me: { modules: { app?: boolean } }): boolean {
  return me.modules.app !== false;
}

/**
 * Qué explica la pantalla del plan. La causa solo la sabe el servidor
 * (`plan.appLockReason`, junto a `modules.app: false`). Sin ella, o con una
 * que esta versión no conoce, el mensaje es neutro: no se deduce de `plan.id`
 * ni de `paying`, que son iguales para quien terminó la prueba y para quien
 * canceló un plan pago.
 */
export function planLockText(me: {
  plan?: { appLockReason?: string | null };
  modules: { app?: boolean };
} | null) {
  return me?.modules.app === false && me.plan?.appLockReason === "trial_ended"
    ? { title: "studio.plan.trialEndedTitle", body: "studio.plan.trialEndedBody" }
    : { title: "studio.plan.title", body: "studio.plan.body" };
}

/**
 * El botón que abre la facturación solo va en la web. En iOS y Android las
 * tiendas no permiten llevar al usuario a pagar fuera de su sistema (App
 * Store 3.1.1 y 3.1.3; Google Play, política de pagos): ahí la pantalla solo
 * informa, como el texto de `module_disabled`.
 */
export function canLinkToBilling(platform: string): boolean {
  return platform === "web";
}

/**
 * Lo único que responde sin la app en el plan: el perfil y soltar el token
 * de push al cerrar sesión. El resto ni se manda.
 */
export function allowedWithoutApp(path: string, method: string): boolean {
  return path === "/me" || (path === "/devices" && method === "DELETE");
}
