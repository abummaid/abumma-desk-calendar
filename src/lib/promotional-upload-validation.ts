const PROMOTIONAL_ASSET_PATTERN = /^designs\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\/promotional\/([0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})\.(jpg|png|webp|avif)$/i;

const PROMOTIONAL_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

export function getPromotionalExtension(mimeType: unknown): string | null {
  return typeof mimeType === "string" ? PROMOTIONAL_EXTENSIONS[mimeType] ?? null : null;
}

export function createPromotionalUploadPath(designId: string, assetId: string, extension: string): string {
  return `designs/${designId}/promotional/${assetId}.${extension}`;
}

export function promotionalMaterialBelongsToDesign(
  material: { id: string; design_id: string } | null | undefined,
  designId: string,
  materialId: string,
): boolean {
  return Boolean(material && material.id === materialId && material.design_id === designId);
}

export function isValidPromotionalUploadPath(path: unknown, designId: string): path is string {
  if (typeof path !== "string") return false;
  const match = PROMOTIONAL_ASSET_PATTERN.exec(path);
  return match !== null && match[1].toLowerCase() === designId.toLowerCase();
}

export function isValidPromotionalAltText(value: unknown): value is string {
  return typeof value === "string" && value.trim().length <= 500;
}

/** Fail closed: remove an object only when every reference query proved it unused. */
export function mayRemoveUnreferencedStorageObject(referenced: boolean | null): boolean {
  return referenced === false;
}

export function isRecentPromotionalUploadCandidate(createdAt: unknown, now = Date.now()): boolean {
  if (typeof createdAt !== "string") return false;
  const createdAtMs = Date.parse(createdAt);
  const ageMs = now - createdAtMs;
  return Number.isFinite(createdAtMs) && ageMs >= -60_000 && ageMs <= 10 * 60 * 1000;
}
