import { createContext, useContext } from "react";
import { Modal, Platform, type ModalProps } from "react-native";

import { StudioPrivacyView } from "@/lib/studio/privacy-view";

export const StudioContentVisible = createContext(false);
export const LockForClient = createContext<() => void>(() => {});

export function StudioModal({ visible, children, ...props }: ModalProps) {
  const allowed = useContext(StudioContentVisible);
  return (
    <Modal {...props} visible={allowed && visible !== false}>
      {children}
      {/* En Android el diálogo tiene su propia ventana. La vista registra
          esa raíz para la cubierta del mismo ciclo que la actividad. */}
      {Platform.OS === "android" ? (
        <StudioPrivacyView
          pointerEvents="none"
          style={{ position: "absolute", width: 1, height: 1 }}
          armed={false}
        />
      ) : null}
    </Modal>
  );
}
