export const MAX_CALENDAR_IMAGE_BYTES = 10 * 1024 * 1024;

export const CALENDAR_IMAGE_EXTENSIONS: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/avif": "avif",
};

const CALENDAR_IMAGE_MIME_BY_EXTENSION: Record<string, string> = Object.fromEntries(
  Object.entries(CALENDAR_IMAGE_EXTENSIONS).map(([mimeType, extension]) => [extension, mimeType]),
);

export function hasValidCalendarImageSignature(type: string, bytes: Uint8Array): boolean {
  const ascii = (start: number, end: number) => String.fromCharCode(...bytes.slice(start, end));
  if (type === "image/jpeg") return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (type === "image/png") return bytes.slice(0, 8).join(",") === "137,80,78,71,13,10,26,10";
  if (type === "image/webp") return ascii(0, 4) === "RIFF" && ascii(8, 12) === "WEBP";
  if (type === "image/avif") {
    return ascii(4, 8) === "ftyp"
      && [8, 12, 16, 20, 24, 28].some((start) => ["avif", "avis"].includes(ascii(start, start + 4)));
  }
  return false;
}

/** Validate Storage metadata against the file suffix and bytes read by the server. */
export function isValidStoredCalendarImage(input: {
  path: string;
  contentType: string;
  size: number;
  signature: Uint8Array;
}): boolean {
  if (!Number.isSafeInteger(input.size) || input.size <= 0 || input.size > MAX_CALENDAR_IMAGE_BYTES) {
    return false;
  }

  const extension = input.path.split("/").at(-1)?.split(".").at(-1)?.toLowerCase();
  if (!extension || CALENDAR_IMAGE_MIME_BY_EXTENSION[extension] !== input.contentType) return false;

  return hasValidCalendarImageSignature(input.contentType, input.signature);
}

export async function validateCalendarImageFile(file: File, label = "Cover"): Promise<string | null> {
  if (file.size === 0) return "File gambar kosong.";
  if (file.size > MAX_CALENDAR_IMAGE_BYTES) return `Ukuran ${label.toLowerCase()} maksimal 10 MB.`;
  if (!CALENDAR_IMAGE_EXTENSIONS[file.type]) return "Gunakan file JPEG, PNG, WebP, atau AVIF.";

  const bytes = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  return hasValidCalendarImageSignature(file.type, bytes)
    ? null
    : "Isi file tidak cocok dengan jenis gambar yang dipilih.";
}
