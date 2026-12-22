import { spacing } from "./theme.ts";

export const DOWNLOAD_COLUMNS = 3;
export const DOWNLOAD_PHOTO_ASPECT_RATIO = 2 / 3;
export const DOWNLOAD_PHOTO_CAPTION_HEIGHT = 44;

export function downloadTileWidth(contentWidth: number): number {
  return (contentWidth - spacing.md * 2 - spacing.sm * (DOWNLOAD_COLUMNS - 1)) /
    DOWNLOAD_COLUMNS;
}

export function downloadRowLayout(tileWidth: number, headerHeight: number, index: number) {
  const length = tileWidth / DOWNLOAD_PHOTO_ASPECT_RATIO + DOWNLOAD_PHOTO_CAPTION_HEIGHT + spacing.sm;
  return { index, length, offset: spacing.sm + headerHeight + index * length };
}
