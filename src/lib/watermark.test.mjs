/**
 * Unit tests for src/lib/watermark.ts
 *
 * Uses real Sharp operations — these are integration-level tests for the
 * generator logic, not mocks. Each test creates a minimal valid image in
 * memory, runs the generator, and verifies the output.
 *
 * Run with:  node --experimental-vm-modules --test src/lib/watermark.test.mjs
 * Or via:    node --test src/lib/watermark.test.mjs   (Node ≥ 20.9)
 */

import assert from "node:assert/strict";
import test from "node:test";
import sharp from "sharp";
import { generateWatermarkedPreview } from "./watermark.ts";

// ── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Create a minimal in-memory image of the given format.
 * Returns { buffer, mimeType, width, height }.
 */
async function makeImage(format, width = 200, height = 300) {
  const formatMap = {
    "image/jpeg": (s) => s.jpeg({ quality: 80 }),
    "image/png":  (s) => s.png(),
    "image/webp": (s) => s.webp({ quality: 80 }),
    "image/avif": (s) => s.avif({ quality: 50 }),
  };
  const encode = formatMap[format];
  if (!encode) throw new Error("Unknown format: " + format);

  const buffer = await encode(
    sharp({
      create: {
        width,
        height,
        channels: 3,
        // Warm sand background so the watermark is visible in manual inspection.
        background: { r: 240, g: 230, b: 210 },
      },
    })
  ).toBuffer();

  return { buffer, mimeType: format, width, height };
}

// ── Format-round-trip tests ───────────────────────────────────────────────────

for (const mimeType of ["image/jpeg", "image/png", "image/webp", "image/avif"]) {
  test(`${mimeType} input produces ${mimeType} output`, async () => {
    const { buffer, mimeType: inputMime } = await makeImage(mimeType);
    const result = await generateWatermarkedPreview(buffer, inputMime, `test/image.${inputMime.split("/")[1]}`);

    assert.equal(result.mimeType, mimeType, "mimeType must match input");
    assert.ok(Buffer.isBuffer(result.buffer), "output must be a Buffer");
    assert.ok(result.buffer.length > 0, "output buffer must not be empty");
  });
}

// ── Dimension preservation ────────────────────────────────────────────────────

test("output dimensions equal input dimensions", async () => {
  const { buffer, mimeType, width, height } = await makeImage("image/png", 480, 600);
  const result = await generateWatermarkedPreview(buffer, mimeType, "test/dims.png");

  const meta = await sharp(result.buffer).metadata();
  assert.equal(meta.width, width, "width must be preserved");
  assert.equal(meta.height, height, "height must be preserved");
});

// ── Output is a valid image ────────────────────────────────────────────────────

test("output buffer can be read back by Sharp without error", async () => {
  const { buffer, mimeType } = await makeImage("image/webp");
  const result = await generateWatermarkedPreview(buffer, mimeType, "test/valid.webp");

  // If Sharp cannot parse the buffer it throws; that would fail the test.
  const meta = await sharp(result.buffer).metadata();
  assert.ok(meta.width > 0, "Sharp can read output width");
  assert.ok(meta.height > 0, "Sharp can read output height");
});

// ── Original buffer is not mutated ────────────────────────────────────────────

test("original input buffer is not mutated or reused as output", async () => {
  const { buffer, mimeType } = await makeImage("image/jpeg", 300, 400);
  const originalCopy = Buffer.from(buffer); // snapshot before call
  const originalRef = buffer;               // reference identity

  const result = await generateWatermarkedPreview(buffer, mimeType, "test/immutable.jpg");

  // Reference must differ.
  assert.notEqual(result.buffer, originalRef, "output must not be the same Buffer reference as input");

  // Input bytes must be unchanged.
  assert.equal(
    Buffer.compare(buffer, originalCopy),
    0,
    "input buffer bytes must not be modified",
  );
});

// ── Watermark is actually applied ─────────────────────────────────────────────

test("output pixels differ from input pixels — watermark was applied", async () => {
  // Use PNG so we can compare exact pixel data without lossy compression
  // introducing unrelated differences.
  const { buffer, mimeType } = await makeImage("image/png", 160, 160);
  const result = await generateWatermarkedPreview(buffer, mimeType, "test/watermarked.png");

  // Extract raw pixel data, forcing consistent 3-channel RGB for both sides
  // so the comparison is not affected by alpha channel differences.
  const inputPixels  = await sharp(buffer).removeAlpha().raw().toBuffer();
  const outputPixels = await sharp(result.buffer).removeAlpha().raw().toBuffer();

  assert.equal(inputPixels.length, outputPixels.length, "pixel arrays must have same length");

  // Count pixels that changed.
  let diffCount = 0;
  for (let i = 0; i < inputPixels.length; i++) {
    if (inputPixels[i] !== outputPixels[i]) diffCount++;
  }

  // The watermark SVG composited at opacity 0.18 will modify the pixels it
  // covers. At least 0.5% of the total pixels should differ.
  const totalPixels = inputPixels.length / 3; // channels=3 for RGB
  const minExpectedDiff = Math.floor(totalPixels * 0.005);
  assert.ok(
    diffCount > minExpectedDiff,
    `Expected at least ${minExpectedDiff} differing pixels, got ${diffCount}`,
  );
});

// ── Rejection cases ───────────────────────────────────────────────────────────

test("unsupported MIME type is rejected with an error", async () => {
  const { buffer } = await makeImage("image/png");
  await assert.rejects(
    () => generateWatermarkedPreview(buffer, "image/gif", "test/unsupported.gif"),
    /unsupported MIME type/i,
  );
});

test("empty buffer is rejected with an error", async () => {
  await assert.rejects(
    () => generateWatermarkedPreview(Buffer.alloc(0), "image/jpeg", "test/empty.jpg"),
    /empty or not a Buffer/i,
  );
});

test("non-Buffer value is rejected with an error", async () => {
  await assert.rejects(
    // @ts-expect-error intentional wrong type for test
    () => generateWatermarkedPreview("not a buffer", "image/jpeg", "test/string.jpg"),
    /empty or not a Buffer/i,
  );
});

test("corrupted bytes are rejected with an error", async () => {
  const garbage = Buffer.from("this is not an image at all, just random text bytes");
  await assert.rejects(
    () => generateWatermarkedPreview(garbage, "image/jpeg", "test/corrupt.jpg"),
    /could not read image metadata|image processing error/i,
  );
});
