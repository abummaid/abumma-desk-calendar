"use client";

import Image from "next/image";
import type { CSSProperties, ReactNode } from "react";
import { useState } from "react";

type PublicSignedImageProps = {
  src: string | null;
  alt: string;
  sizes: string;
  priority?: boolean;
  imageStyle?: CSSProperties;
  fallback: ReactNode;
};

/** A short-lived private Storage URL may expire or fail after it was signed. */
export function PublicSignedImage({ src, alt, sizes, priority = false, imageStyle, fallback }: PublicSignedImageProps) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  if (!src || failedSrc === src) return fallback;

  return (
    <Image
      src={src}
      alt={alt}
      fill
      unoptimized
      priority={priority}
      sizes={sizes}
      style={imageStyle}
      onError={() => setFailedSrc(src)}
    />
  );
}
