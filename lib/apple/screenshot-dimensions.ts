/** App Store Connect iPhone 6.5" / 6.7" upload size. */
export const IPHONE_UPLOAD_WIDTH = 1242;
export const IPHONE_UPLOAD_HEIGHT = 2688;

export const IPHONE_UPLOAD_DIMENSIONS_LABEL = `${IPHONE_UPLOAD_WIDTH}×${IPHONE_UPLOAD_HEIGHT}`;

/** App Store Connect iPad Pro 13" upload size. */
export const IPAD_UPLOAD_WIDTH = 2064;
export const IPAD_UPLOAD_HEIGHT = 2752;

export const IPAD_UPLOAD_DIMENSIONS_LABEL = `${IPAD_UPLOAD_WIDTH}×${IPAD_UPLOAD_HEIGHT}`;

export function isIphoneScreenshotDisplayType(displayType: string): boolean {
  return displayType.includes("IPHONE");
}

export function isIpadScreenshotDisplayType(displayType: string): boolean {
  return displayType.includes("IPAD");
}

export function getUploadDimensionsLabelForDisplayType(
  displayType: string
): string | null {
  if (isIphoneScreenshotDisplayType(displayType)) {
    return IPHONE_UPLOAD_DIMENSIONS_LABEL;
  }
  if (isIpadScreenshotDisplayType(displayType)) {
    return IPAD_UPLOAD_DIMENSIONS_LABEL;
  }
  return null;
}

export function getUploadDimensionsLabelForDeviceCategory(
  category: "iphone" | "ipad" | "other"
): string | null {
  if (category === "iphone") return IPHONE_UPLOAD_DIMENSIONS_LABEL;
  if (category === "ipad") return IPAD_UPLOAD_DIMENSIONS_LABEL;
  return null;
}

export function getIphonePreviewAspectRatio(): string {
  return `${IPHONE_UPLOAD_WIDTH} / ${IPHONE_UPLOAD_HEIGHT}`;
}

export function getIpadPreviewAspectRatio(): string {
  return `${IPAD_UPLOAD_WIDTH} / ${IPAD_UPLOAD_HEIGHT}`;
}
