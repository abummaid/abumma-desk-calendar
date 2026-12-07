/**
 * Unit tests for src/lib/watermark.ts
 *
 * Contract under test (preview optimization):
 *   - Output is ALWAYS WebP, regardless of input format.
 *   - Longest side is capped at 1200 px, aspect ratio preserved.
 *   - Smaller inputs are never upscaled.
 *   - The input buffer is never mutated or returned.
 *   - A watermark is actually applied (output differs from a plain resize).
 *   - Invalid inputs are rejected with errors.
 */

import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { generateWatermarkedPreview, PREVIEW_MAX_DIMENSION } from "./watermark.ts";

/** Create a simple test image buffer with the given dimensions. */
async function makeImage(width, height, format = "png") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect width="100%" height="100%" fill="#d8cfc4"/>
    <circle cx="${width / 2}" cy="${height / 2}" r="${Math.min(width, height) / 4}" fill="#a77c54"/>
  </svg>`;
  const pipeline = sharp(Buffer.from(svg));
  if (format === "png") return pipeline.png().toBuffer();
  if (format === "jpeg") return pipeline.jpeg().toBuffer();
  if (format === "webp") return pipeline.webp().toBuffer();
  if (format === "avif") return pipeline.avif().toBuffer();
  throw new Error(`unsupported test format: ${format}`);
}

// ── Output format ────────────────────────────────────────────────────────────

test("jpeg input produces WebP output", async () => {
  const input = await makeImage(800, 1000, "jpeg");
  const result = await generateWatermarkedPreview(input, "image/jpeg", "test/orig.jpg");
  const meta = await sharp(result.buffer).metadata();
  assert.equal(result.mimeType, "image/webp");
  assert.equal(meta.format, "webp");
});

test("png input produces WebP output", async () => {
  const input = await makeImage(800, 1000, "png");
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");
  const meta = await sharp(result.buffer).metadata();
  assert.equal(result.mimeType, "image/webp");
  assert.equal(meta.format, "webp");
});

test("webp input produces WebP output", async () => {
  const input = await makeImage(800, 1000, "webp");
  const result = await generateWatermarkedPreview(input, "image/webp", "test/orig.webp");
  assert.equal(result.mimeType, "image/webp");
});

test("avif input produces WebP output", async () => {
  const input = await makeImage(800, 1000, "avif");
  const result = await generateWatermarkedPreview(input, "image/avif", "test/orig.avif");
  assert.equal(result.mimeType, "image/webp");
});

// ── Resize contract ──────────────────────────────────────────────────────────

test("oversized portrait input is capped at 1200 px on the longest side", async () => {
  // 2400 × 3000 portrait → scale 0.4 → 960 × 1200
  const input = await makeImage(2400, 3000, "png");
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");
  const meta = await sharp(result.buffer).metadata();
  assert.equal(meta.width, 960);
  assert.equal(meta.height, 1200);
  assert.ok(Math.max(meta.width, meta.height) <= PREVIEW_MAX_DIMENSION);
});

test("oversized landscape input is capped at 1200 px on the longest side", async () => {
  // 3000 × 1500 landscape → scale 0.4 → 1200 × 600
  const input = await makeImage(3000, 1500, "png");
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");
  const meta = await sharp(result.buffer).metadata();
  assert.equal(meta.width, 1200);
  assert.equal(meta.height, 600);
});

test("smaller input is not upscaled", async () => {
  // 600 × 800 stays 600 × 800
  const input = await makeImage(600, 800, "png");
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");
  const meta = await sharp(result.buffer).metadata();
  assert.equal(meta.width, 600);
  assert.equal(meta.height, 800);
});

test("aspect ratio is preserved after downscaling", async () => {
  // 2800 × 3600 (ratio 7:9) → 933.33:1200 → 933 × 1200
  const input = await makeImage(2800, 3600, "png");
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");
  const meta = await sharp(result.buffer).metadata();
  const sourceRatio = 2800 / 3600;
  const outputRatio = meta.width / meta.height;
  assert.ok(Math.abs(sourceRatio - outputRatio) < 0.01, `ratio drifted: ${outputRatio}`);
});

// ── Integrity ────────────────────────────────────────────────────────────────

test("output buffer is readable by Sharp and decodes as WebP", async () => {
  const input = await makeImage(900, 1100, "png");
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");
  const stats = await sharp(result.buffer).stats();
  assert.ok(stats.channels.length >= 3, "WebP output must decode to pixel data");
});

test("original input buffer is not mutated or reused as output", async () => {
  const input = await makeImage(1000, 1200, "png");
  const inputCopy = Buffer.from(input);
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");
  assert.notEqual(result.buffer, input, "output must not be the same reference as the input");
  assert.deepEqual(input, inputCopy, "input buffer must be byte-identical after generation");
});

test("watermark is actually applied — output differs from a plain resize+webp", async () => {
  const input = await makeImage(800, 1000, "png");
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");

  // Produce the same resize+webp WITHOUT the watermark for comparison.
  const plain = await sharp(input)
    .resize({ width: 800, height: 1000, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82 })
    .toBuffer();

  assert.notEqual(result.buffer.equals(plain), true, "watermarked output must differ from plain resize");
});

test("preview of a 2800×3600 PNG is dramatically smaller than the source buffer", async () => {
  // Rough sanity check for the optimization goal (150–400 KB class).
  // A flat-color test image compresses extremely well, so only assert the
  // order-of-magnitude reduction, not an absolute byte target.
  const input = await makeImage(2800, 3600, "png");
  const result = await generateWatermarkedPreview(input, "image/png", "test/orig.png");
  assert.ok(
    result.buffer.length < input.length / 2,
    `preview (${result.buffer.length} B) should be far smaller than the input PNG (${input.length} B)`,
  );
});

// ── Rejections ───────────────────────────────────────────────────────────────

test("unsupported MIME type is rejected with an error", async () => {
  const input = await makeImage(800, 1000, "png");
  await assert.rejects(
    () => generateWatermarkedPreview(input, "image/gif", "test/orig.gif"),
    /unsupported MIME type/,
  );
});

test("empty buffer is rejected with an error", async () => {
  await assert.rejects(
    () => generateWatermarkedPreview(Buffer.alloc(0), "image/png", "test/orig.png"),
    /empty or not a Buffer/,
  );
});

test("non-Buffer value is rejected with an error", async () => {
  await assert.rejects(
    () => generateWatermarkedPreview("not a buffer", "image/png", "test/orig.png"),
    /empty or not a Buffer/,
  );
});

test("corrupted bytes are rejected with an error", async () => {
  const corrupt = Buffer.from("this is definitely not an image");
  await assert.rejects(
    () => generateWatermarkedPreview(corrupt, "image/png", "test/orig.png"),
    /metadata|processing/i,
  );
});
