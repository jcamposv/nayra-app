import { useCallback, useEffect, useRef, useState } from "react";
import {
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { router, useFocusEffect } from "expo-router";
import { SafeAreaView } from "react-native-safe-area-context";
import { useTranslation } from "react-i18next";
import { ChevronRight, Plus, Trash2 } from "lucide-react-native";

import { fetchManifest } from "@/api/client";
import { Button } from "@/components/button";
import { CoverThumb } from "@/components/cover-thumb";
import { Logo } from "@/components/logo";
import {
  listSessions,
  removeSession,
  setActiveSession,
  type StoredSession,
} from "@/lib/session";
import { isCoverExpired } from "@/lib/cover";
import { useLayout } from "@/lib/layout";
import { colors, fonts, fontSize, serifTracking, spacing } from "@/lib/theme";

/** Lado de la portada: fijo, la fila mide lo mismo con o sin imagen. */
const COVER_SIZE = 56;

/**
 * Firmas caducadas que ya se intentaron renovar, en toda la vida del proceso
 * (la pantalla se desmonta al abrir una galería). Va por URL y no por
 * galería: la firma nueva es otra URL y, cuando caduque a su vez, se puede
 * renovar otra vez; pero la misma firma caducada nunca pide dos manifiestos.
 */
const renewedCovers = new Set<string>();

/**
 * Las galerías guardadas en este dispositivo. Un cliente puede tener la de
 * su boda y la de la sesión familiar, o de dos fotógrafos distintos; sin
 * esta pantalla, ver la otra obligaba a salir y volver a teclear el código.
 */
export default function GalleriesScreen() {
  const { t } = useTranslation();
  const { contentWidth, isTablet } = useLayout();
  const [sessions, setSessions] = useState<StoredSession[]>([]);
  const sessionsRef = useRef(sessions);
  useEffect(() => {
    sessionsRef.current = sessions;
  }, [sessions]);

  // Al volver de una galería la lista se reordena por uso reciente.
  useFocusEffect(
    useCallback(() => {
      let active = true;
      listSessions()
        .then((list) => {
          if (active) setSessions(list);
        })
        .catch(() => {
          if (active) setSessions([]);
        });
      return () => {
        active = false;
      };
    }, []),
  );

  /**
   * La portada no cargó. Si su firma caducó y los bytes no estaban en caché,
   * se pide el manifiesto de esa galería, que trae una firma nueva y la deja
   * guardada. Solo en este caso: pedir el manifiesto cuenta como visita (con
   * ventana de 30 min por dispositivo), así que no se hace en cada fila.
   */
  const renewCover = useCallback((galleryId: string) => {
    const session = sessionsRef.current.find((s) => s.galleryId === galleryId);
    if (!session?.cover || !isCoverExpired(session.cover)) return;
    const expiredUrl = session.cover.url;
    if (renewedCovers.has(expiredUrl)) return;
    renewedCovers.add(expiredUrl);
    fetchManifest(session)
      .then(({ session: next }) => {
        setSessions((list) =>
          list.map((s) => (s.galleryId === next.galleryId ? { ...s, cover: next.cover } : s)),
        );
      })
      // Sin red o sesión vencida: se queda el marcador. Abrir la galería
      // resuelve la sesión como siempre.
      .catch((cause) => {
        // La petición fallida no cuenta como visita: se puede reintentar en
        // la próxima vuelta a la lista.
        renewedCovers.delete(expiredUrl);
        console.warn("No se pudo renovar la portada", cause);
      });
  }, []);

  const open = useCallback(async (galleryId: string) => {
    await setActiveSession(galleryId);
    router.replace("/gallery");
  }, []);

  const confirmRemove = useCallback(
    (session: StoredSession) => {
      Alert.alert(t("galleries.removeTitle"), t("galleries.removeBody"), [
        { text: t("galleries.cancel"), style: "cancel" },
        {
          text: t("galleries.confirm"),
          style: "destructive",
          onPress: () => {
            void removeSession(session.galleryId).then(async () => {
              const list = await listSessions();
              setSessions(list);
              if (list.length === 0) router.replace("/access");
            });
          },
        },
      ]);
    },
    [t],
  );

  return (
    <SafeAreaView style={styles.safe}>
      <ScrollView
        contentContainerStyle={[
          styles.content,
          { maxWidth: contentWidth },
          isTablet && styles.centered,
        ]}
      >
        <Logo size={32} style={styles.logo} />
        <Text style={styles.title} accessibilityRole="header">
          {t("galleries.title")}
        </Text>
        <Text style={styles.subtitle}>{t("galleries.subtitle")}</Text>

        <View style={styles.list}>
          {sessions.map((session) => (
            <View key={session.galleryId} style={styles.row}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${session.galleryTitle}. ${t("galleries.open")}`}
                onPress={() => void open(session.galleryId)}
                style={({ pressed }) => [
                  styles.card,
                  pressed && styles.cardPressed,
                ]}
              >
                <CoverThumb
                  id={session.galleryId}
                  url={session.cover?.url}
                  size={COVER_SIZE}
                  onError={renewCover}
                />
                <View style={styles.cardText}>
                  <Text style={styles.cardTitle} numberOfLines={1}>
                    {session.galleryTitle}
                  </Text>
                  <Text style={styles.cardStudio} numberOfLines={1}>
                    {session.studioName}
                  </Text>
                </View>
                <ChevronRight
                  size={24}
                  color={colors.foreground}
                  strokeWidth={1.25}
                />
              </Pressable>

              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${t("galleries.remove")}: ${session.galleryTitle}`}
                onPress={() => confirmRemove(session)}
                hitSlop={8}
                style={({ pressed }) => [
                  styles.remove,
                  pressed && styles.cardPressed,
                ]}
              >
                <Trash2 size={20} color={colors.muted} strokeWidth={1.25} />
              </Pressable>
            </View>
          ))}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Button
          label={t("galleries.add")}
          variant="ghost"
          onPress={() => router.push("/access")}
        />
        <View style={styles.plus} pointerEvents="none">
          <Plus size={20} color={colors.foreground} strokeWidth={1.25} />
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.canvas },
  content: { padding: spacing.lg, gap: spacing.sm, width: "100%" },
  centered: { alignSelf: "center" },
  logo: { marginBottom: spacing.md },
  title: {
    fontFamily: fonts.serif,
    fontSize: fontSize.xl,
    lineHeight: 36,
    letterSpacing: serifTracking(fontSize.xl),
    color: colors.foreground,
  },
  subtitle: {
    fontFamily: fonts.sans,
    fontSize: fontSize.sm,
    lineHeight: 22,
    color: colors.muted,
  },
  // Cartela: línea de tinta arriba y filas separadas por líneas de 1px.
  list: {
    marginTop: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.foreground,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.xs,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  card: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    minHeight: 72,
  },
  // Solo color de fondo: no mueve los límites de la fila al pulsar.
  cardPressed: { backgroundColor: colors.surface },
  cardText: { flex: 1, gap: 2 },
  cardTitle: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.md,
    color: colors.foreground,
  },
  cardStudio: {
    fontFamily: fonts.sans,
    fontSize: fontSize.xs,
    color: colors.muted,
  },
  remove: {
    width: 44,
    height: 44,
    alignItems: "center",
    justifyContent: "center",
  },
  footer: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: colors.border,
    paddingTop: spacing.sm,
  },
  plus: {
    position: "absolute",
    left: spacing.lg + spacing.md,
    top: spacing.sm + 16,
  },
});
