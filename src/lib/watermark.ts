/**
 * Watermark generator for Abumma Desk Calendar 2027.
 *
 * Produces a separate watermarked preview copy of a calendar image.
 * The original buffer is never modified or returned.
 *
 * Watermark specification:
 *   - Text: "COPYRIGHT" only. No logo, no brand name.
 *   - Colour: warm grey/taupe #9e9089, opacity 0.18.
 *   - Diagonal repeating pattern at −30°, spacing proportional to image size.
 *   - Font size proportional to the shorter image dimension.
 *   - Output format and dimensions match the input exactly.
 */

import sharp from "sharp";

/** MIME types accepted by the generator. */
const SUPPORTED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
  "image/avif",
] as const);

export type SupportedMimeType = "image/jpeg" | "image/png" | "image/webp" | "image/avif";

/** Result returned when watermark generation succeeds. */
export type WatermarkResult = {
  /** Buffer containing the watermarked preview. Never the same reference as the input buffer. */
  buffer: Buffer;
  /** MIME type of the output — always identical to the input mimeType. */
  mimeType: SupportedMimeType;
};

/**
 * Escape a string for safe embedding inside an SVG text node or attribute.
 * Only the five XML special characters are replaced.
 */
function escapeSvg(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Build a tiling SVG buffer that contains a diagonal repeating "COPYRIGHT"
 * pattern. The tile is sized proportionally to the image dimensions so that
 * the pattern density looks consistent at all resolutions.
 *
 * Design constants chosen after visual testing:
 *   - Font size: 1.4% of the shorter dimension, min 11 px, max 28 px.
 *   - Tile size: 7× font size (governs spacing between repetitions).
 *   - Rotation: −30° diagonal.
 *   - Colour: #9e9089 at 0.18 opacity.
 *   - Letter spacing: 2px for legibility at small sizes.
 */
function buildWatermarkSvg(width: number, height: number): Buffer {
  const shorter = Math.min(width, height);
  const fontSize = Math.round(Math.min(Math.max(shorter * 0.014, 11), 28));
  const tileSize = fontSize * 7;
  const text = escapeSvg("COPYRIGHT");

  // The SVG tile uses a transform on the text so the pattern rotates naturally
  // when sharp tiles it across the canvas.
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${tileSize}" height="${tileSize}">
  <text
    x="${tileSize / 2}"
    y="${tileSize / 2}"
    font-family="Arial, Helvetica, sans-serif"
    font-size="${fontSize}"
    font-weight="400"
    letter-spacing="2"
    fill="#9e9089"
    fill-opacity="0.18"
    text-anchor="middle"
    dominant-baseline="middle"
    transform="rotate(-30, ${tileSize / 2}, ${tileSize / 2})"
  >${text}</text>
</svg>`;

  return Buffer.from(svg);
}

/**
 * Generate a watermarked preview copy of a calendar image.
 *
 * @param inputBuffer  Raw bytes of the original image. Not modified.
 * @param mimeType     MIME type of the input, e.g. "image/jpeg".
 * @param originalPath Storage path of the original — used only for error messages.
 * @returns            A new buffer (never the input) and the confirmed MIME type.
 * @throws             An Error if the input is invalid, the format is unsupported,
 *                     or image processing fails. Never returns the original as fallback.
 */
export async function generateWatermarkedPreview(
  inputBuffer: Buffer,
  mimeType: string,
  originalPath: string,
): Promise<WatermarkResult> {
  // ── Input validation ────────────────────────────────────────────────────────

  if (!Buffer.isBuffer(inputBuffer) || inputBuffer.length === 0) {
    throw new Error(
      `Watermark generation failed for "${originalPath}": input buffer is empty or not a Buffer.`,
    );
  }

  if (!SUPPORTED_MIME_TYPES.has(mimeType as SupportedMimeType)) {
    throw new Error(
      `Watermark generation failed for "${originalPath}": unsupported MIME type "${mimeType}". ` +
      `Supported: ${[...SUPPORTED_MIME_TYPES].join(", ")}.`,
    );
  }

  const validMimeType = mimeType as SupportedMimeType;

  // ── Read metadata ──────────────────────────────────────────────────────────

  let width: number;
  let height: number;

  try {
    const metadata = await sharp(inputBuffer).metadata();
    if (!metadata.width || !metadata.height) {
      throw new Error("Image dimensions could not be determined.");
    }
    width = metadata.width;
    height = metadata.height;
  } catch (cause) {
    throw new Error(
      `Watermark generation failed for "${originalPath}": ` +
      `could not read image metadata. ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }

  // ── Build watermark tile ───────────────────────────────────────────────────

  const svgBuffer = buildWatermarkSvg(width, height);

  // ── Composite and encode ───────────────────────────────────────────────────

  let outputBuffer: Buffer;

  try {
    const pipeline = sharp(inputBuffer, { failOn: "truncated" }).withMetadata();

    // Composite the SVG tile over the original. tile:true repeats it across
    // the full canvas. The original pixel data is never written back.
    pipeline.composite([{ input: svgBuffer, tile: true, blend: "over" }]);

    // Re-encode in the same format as the input.
    switch (validMimeType) {
      case "image/jpeg":
        pipeline.jpeg({ quality: 88, progressive: true });
        break;
      case "image/png":
        pipeline.png({ compressionLevel: 8 });
        break;
      case "image/webp":
        pipeline.webp({ quality: 88 });
        break;
      case "image/avif":
        pipeline.avif({ quality: 60 });
        break;
    }

    outputBuffer = await pipeline.toBuffer();
  } catch (cause) {
    throw new Error(
      `Watermark generation failed for "${originalPath}": ` +
      `image processing error. ${cause instanceof Error ? cause.message : String(cause)}`,
    );
  }

  // ── Safety check ──────────────────────────────────────────────────────────

  if (outputBuffer === inputBuffer || outputBuffer.length === 0) {
    throw new Error(
      `Watermark generation failed for "${originalPath}": ` +
      `output buffer is identical to input or empty. Original will not be served as preview.`,
    );
  }

  return { buffer: outputBuffer, mimeType: validMimeType };
}
