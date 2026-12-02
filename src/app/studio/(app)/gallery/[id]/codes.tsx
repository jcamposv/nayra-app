import { useCallback, useRef, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useFocusEffect, useLocalSearchParams } from "expo-router";
import { useTranslation } from "react-i18next";
import { Plus } from "lucide-react-native";

import { listDownloadCodes, revokeDownloadCode, type DownloadCode } from "@/api/studio";
import { IconButton, LoadingState, MessageState, Notice, ScreenHeader } from "@/components/studio/ui";
import { Button } from "@/components/button";
import { formatDate, formatDateTime } from "@/lib/studio/format";
import { confirmAction } from "@/lib/studio/confirm";
import { useErrorText, useResource } from "@/lib/studio/use-resource";
import { colors, fonts, fontSize, radius, spacing } from "@/lib/theme";

/** Códigos de descarga de la galería: usos, vencimiento y revocar. */
export default function StudioCodesScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t } = useTranslation();
  const errorText = useErrorText();
  const { data, setData, error, loading, refreshing, reload, refresh } = useResource(
    () => listDownloadCodes(id),
    id,
  );
  const [revoking, setRevoking] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  // Al volver de crear uno, la lista se actualiza (la primera vez ya cargó).
  const firstFocus = useRef(true);
  useFocusEffect(
    useCallback(() => {
      if (firstFocus.current) {
        firstFocus.current = false;
        return;
      }
      void refresh();
    }, [refresh]),
  );

  const revoke = useCallback(
    (code: DownloadCode) => {
      confirmAction({
        title: t("studio.codes.revokeTitle"),
        message: t("studio.codes.revokeBody"),
        confirm: t("studio.codes.revoke"),
        cancel: t("studio.common.cancel"),
        destructive: true,
        onConfirm: () => {
            setRevoking(code.id);
            setActionError(null);
            revokeDownloadCode(code.id)
              .then(() => {
                setData((prev) =>
                  prev
                    ? {
                        codes: prev.codes.map((c) =>
                          c.id === code.id
                            ? { ...c, state: "revoked", revokedAt: new Date().toISOString() }
                            : c,
                        ),
                      }
                    : prev,
                );
              })
              .catch((cause) => setActionError(errorText(cause)))
              .finally(() => setRevoking(null));
        },
      });
    },
    [t, setData, errorText],
  );

  const header = (
    <ScreenHeader
      title={t("studio.codes.title")}
      back
      right={
        <IconButton
          icon={Plus}
          label={t("studio.codes.new")}
          onPress={() => router.push(`/studio/gallery/${id}/new-code`)}
        />
      }
    />
  );

  if (loading && !data) {
    return (
      <View style={styles.root}>
        {header}
        <LoadingState />
      </View>
    );
  }
  if (!data) {
    return (
      <View style={styles.root}>
        {header}
        <MessageState
          title={t("studio.errors.loadTitle")}
          body={errorText(error)}
          actionLabel={t("studio.common.retry")}
          onAction={() => void reload()}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={() => void refresh()} tintColor={colors.foreground} />
        }
      >
        {header}
        <View style={styles.body}>
          <Text style={styles.hint}>{t("studio.codes.hint")}</Text>
          {actionError ? <Notice tone="error" text={actionError} /> : null}
          {data.codes.length === 0 ? (
            <MessageState
              title={t("studio.codes.emptyTitle")}
              body={t("studio.codes.empty")}
              actionLabel={t("studio.codes.new")}
              onAction={() => router.push(`/studio/gallery/${id}/new-code`)}
            />
          ) : (
            <View style={styles.list}>
              {activeFirst(data.codes).map((code) => (
                <CodeRow
                  key={code.id}
                  code={code}
                  revoking={revoking === code.id}
                  onRevoke={() => revoke(code)}
                />
              ))}
            </View>
          )}
          {data.codes.length > 0 ? (
            <Button
              label={t("studio.codes.new")}
              onPress={() => router.push(`/studio/gallery/${id}/new-code`)}
            />
          ) : null}
        </View>
      </ScrollView>
    </View>
  );
}

/**
 * Activos arriba: con muchos revocados, el único activo quedaba al final y
 * había que buscarlo para compartirlo o revocarlo. Dentro de cada grupo se
 * respeta el orden del servidor.
 */
function activeFirst(codes: DownloadCode[]): DownloadCode[] {
  return [...codes].sort((a, b) => Number(b.state === "active") - Number(a.state === "active"));
}

function CodeRow({
  code,
  revoking,
  onRevoke,
}: {
  code: DownloadCode;
  revoking: boolean;
  onRevoke: () => void;
}) {
  const { t } = useTranslation();
  const active = code.state === "active";
  const uses =
    code.maxUses === null
      ? t("studio.codes.usesUnlimited", { used: code.usedCount })
      : t("studio.codes.uses", { used: code.usedCount, max: code.maxUses });
  const scope =
    code.scope === "all"
      ? t("studio.codes.scopeAll")
      : code.frozenPhotoCount !== null
        ? t("studio.codes.scopeSelectedFrozen", { count: code.frozenPhotoCount })
        : t("studio.codes.scopeSelectedPending");

  return (
    <View style={styles.row}>
      <View style={styles.rowTop}>
        <Text style={styles.scope}>{scope}</Text>
        <View style={[styles.badge, active && styles.badgeActive]}>
          <Text style={[styles.badgeText, active && styles.badgeTextActive]}>
            {t(`studio.codes.state.${code.state}`)}
          </Text>
        </View>
      </View>
      <Text style={styles.meta}>{uses}</Text>
      {/* Los canjes anteriores a `last_used_at` no tienen fecha: sin ella y
          con usos, no se dice «sin usar». */}
      {code.lastUsedAt || code.usedCount === 0 ? (
        <Text style={styles.meta}>
          {code.lastUsedAt
            ? t("studio.codes.lastUsed", { date: formatDateTime(code.lastUsedAt) })
            : t("studio.codes.neverUsed")}
        </Text>
      ) : null}
      <Text style={styles.meta}>
        {code.revokedAt
          ? t("studio.codes.revokedOn", { date: formatDate(code.revokedAt) })
          : t("studio.codes.expiresOn", { date: formatDate(code.expiresAt) })}
      </Text>
      <Text style={styles.meta}>{t("studio.codes.createdOn", { date: formatDate(code.createdAt) })}</Text>
      {active ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${t("studio.codes.revoke")}: ${scope}`}
          accessibilityState={{ busy: revoking, disabled: revoking }}
          disabled={revoking}
          onPress={onRevoke}
          style={({ pressed }) => [styles.revoke, (pressed || revoking) && styles.pressed]}
        >
          <Text style={styles.revokeText}>
            {revoking ? t("studio.codes.revoking") : t("studio.codes.revoke")}
          </Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: colors.canvas },
  content: { paddingBottom: spacing.xl },
  body: { paddingHorizontal: spacing.lg, gap: spacing.md },
  hint: { fontFamily: fonts.sans, fontSize: fontSize.sm, lineHeight: 22, color: colors.muted },
  list: { borderTopWidth: 1, borderTopColor: colors.foreground },
  row: {
    paddingVertical: spacing.md,
    gap: 4,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: colors.border,
  },
  rowTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: spacing.sm },
  scope: { fontFamily: fonts.sansSemibold, fontSize: fontSize.md, color: colors.foreground, flex: 1 },
  badge: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 2,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
  },
  badgeActive: { borderColor: colors.foreground, backgroundColor: colors.foreground },
  badgeText: { fontFamily: fonts.sansMedium, fontSize: 12, color: colors.muted },
  badgeTextActive: { color: colors.onPrimary },
  meta: { fontFamily: fonts.sans, fontSize: fontSize.sm, color: colors.muted },
  revoke: { alignSelf: "flex-start", minHeight: 44, justifyContent: "center", marginTop: spacing.xs },
  revokeText: {
    fontFamily: fonts.sansSemibold,
    fontSize: fontSize.sm,
    color: colors.destructive,
    textDecorationLine: "underline",
  },
  pressed: { opacity: 0.6 },
});
