import assert from "node:assert/strict";
import test from "node:test";
import { isValidStoredCalendarImage } from "./image-validation.ts";

const validImages = [
  {
    name: "JPEG",
    extension: "jpg",
    contentType: "image/jpeg",
    signature: Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]),
  },
  {
    name: "PNG",
    extension: "png",
    contentType: "image/png",
    signature: Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10]),
  },
  {
    name: "WebP",
    extension: "webp",
    contentType: "image/webp",
    signature: Uint8Array.from([..."RIFF"].map((char) => char.charCodeAt(0)).concat([0, 0, 0, 0], [..."WEBP"].map((char) => char.charCodeAt(0)))),
  },
  {
    name: "AVIF",
    extension: "avif",
    contentType: "image/avif",
    signature: Uint8Array.from([0, 0, 0, 0, ..."ftypavif"].map((value) => typeof value === "number" ? value : value.charCodeAt(0))),
  },
];

for (const image of validImages) {
  test(image.name + " signature and matching metadata are accepted", () => {
    assert.equal(
      isValidStoredCalendarImage({
        path: "designs/example/cover/asset." + image.extension,
        contentType: image.contentType,
        size: 1024,
        signature: image.signature,
      }),
      true,
    );
  });
}

test("non-image bytes with a .jpg extension are rejected", () => {
  assert.equal(
    isValidStoredCalendarImage({
      path: "designs/example/cover/fake.jpg",
      contentType: "image/jpeg",
      size: 1024,
      signature: new TextEncoder().encode("not an image"),
    }),
    false,
  );
});

test("a MIME type that does not match the signature is rejected", () => {
  assert.equal(
    isValidStoredCalendarImage({
      path: "designs/example/cover/mismatch.jpg",
      contentType: "image/jpeg",
      size: 1024,
      signature: validImages[1].signature,
    }),
    false,
  );
});

test("an extension that does not match the MIME type is rejected", () => {
  assert.equal(
    isValidStoredCalendarImage({
      path: "designs/example/cover/mismatch.png",
      contentType: "image/jpeg",
      size: 1024,
      signature: validImages[0].signature,
    }),
    false,
  );
});

test("files larger than 10 MiB are rejected", () => {
  assert.equal(
    isValidStoredCalendarImage({
      path: "designs/example/cover/large.jpg",
      contentType: "image/jpeg",
      size: 10 * 1024 * 1024 + 1,
      signature: validImages[0].signature,
    }),
    false,
  );
});
