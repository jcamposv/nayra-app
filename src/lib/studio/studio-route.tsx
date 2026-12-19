import { createContext, useContext, useLayoutEffect, useState, type ReactNode } from "react";
import { usePathname } from "expo-router";
import { Platform } from "react-native";

import { invalidateConfirmations } from "@/lib/studio/confirm";

export const StudioRecoveryActive = createContext(false);
const StudioRoute = createContext({ active: false, departures: 0 });

// Vive sobre el Stack. Incluso si /a/... se sustituye antes de que vuelva
// a renderizarse el estudio, la salida queda registrada para el regreso.
export function StudioRouteProvider({ children }: { children: ReactNode }) {
  const path = usePathname();
  const active = path === "/studio" || path.startsWith("/studio/");
  const [route, setRoute] = useState({ active, departures: 0 });
  if (route.active !== active) {
    setRoute({ active, departures: route.departures + (active ? 0 : 1) });
  }
  useLayoutEffect(() => {
    if (!active || Platform.OS === "ios") invalidateConfirmations();
  }, [active, path]);
  return <StudioRoute.Provider value={route}>{children}</StudioRoute.Provider>;
}

export function useStudioRoute() {
  return useContext(StudioRoute);
}
