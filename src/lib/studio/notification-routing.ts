import { useEffect } from "react";
import { Platform } from "react-native";
import { router } from "expo-router";
import * as Notifications from "expo-notifications";

import { setMode } from "@/lib/mode";
import { routeForNotification, type NotificationData } from "@/lib/studio/notification-route";

/**
 * Tocar un aviso abre su pantalla. En arranque en frío la respuesta llega
 * antes de que el arranque decida a dónde ir: se guarda y el arranque la toma.
 */

let pending: string | null = null;
let booted = false;

/** La llama el arranque: devuelve la ruta del aviso que abrió la app. */
export function takePendingNotificationRoute(): string | null {
  booted = true;
  const route = pending;
  pending = null;
  return route;
}

function useRouting() {
  const response = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (!response) return;
    if (response.actionIdentifier !== Notifications.DEFAULT_ACTION_IDENTIFIER) return;
    const data = response.notification.request.content.data as NotificationData | undefined;
    Notifications.clearLastNotificationResponse();
    const route = routeForNotification(data);
    void setMode("studio");
    if (booted) router.push(route as never);
    else pending = route;
  }, [response]);
}

const noop = () => {};

export const useNotificationRouting = Platform.OS === "web" ? noop : useRouting;
