"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import styles from "./design-image-gallery.module.css";

export type DesignGalleryItem = {
  key: string;
  label: string;
  alt: string;
  src: string | null;
};

function imageFailureKey(item: DesignGalleryItem): string {
  return `${item.key}\u0000${item.src ?? ""}`;
}

export function DesignImageGallery({ items, kind }: { items: DesignGalleryItem[]; kind: "months" | "promotional" }) {
  const [active, setActive] = useState<DesignGalleryItem | null>(null);
  const [failedKeys, setFailedKeys] = useState<Set<string>>(() => new Set());
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (active && !dialog.open) dialog.showModal();
    if (!active && dialog.open) dialog.close();
  }, [active]);

  return (
    <>
      <div className={kind === "months" ? styles.monthGrid : styles.promoGrid}>
        {items.map((item) => {
          const failureKey = imageFailureKey(item);
          const imageAvailable = Boolean(item.src && !failedKeys.has(failureKey));
          return (
            <article className={kind === "months" ? styles.monthItem : styles.promoItem} key={item.key}>
              <p className={styles.itemLabel}>{item.label}</p>
              {imageAvailable ? (
                <button className={styles.imageButton} type="button" onClick={() => setActive(item)} aria-label={`Enlarge ${item.alt}`}>
                  <Image
                    src={item.src!}
                    alt={item.alt}
                    fill
                    unoptimized
                    sizes="(max-width: 720px) 44vw, (max-width: 1100px) 26vw, 18vw"
                    onError={() => {
                      setFailedKeys((current) => new Set(current).add(failureKey));
                      if (active?.key === item.key) setActive(null);
                    }}
                  />
                  <span className={styles.zoomHint} aria-hidden="true">View</span>
                </button>
              ) : (
                <div className={styles.placeholder} role="img" aria-label={`${item.label}: ${item.alt}`}>
                  <span className={styles.placeholderMark} aria-hidden="true">＋</span>
                  <span>{item.alt}</span>
                </div>
              )}
            </article>
          );
        })}
      </div>
      <dialog
        className={styles.dialog}
        ref={dialogRef}
        aria-label={active?.alt ?? "Image preview"}
        onCancel={() => setActive(null)}
        onClick={(event) => {
          if (event.target === dialogRef.current) setActive(null);
        }}
      >
        {active && (
          <div className={styles.dialogContent}>
            <button className={styles.closeButton} type="button" onClick={() => setActive(null)} aria-label="Close image preview">Close <span aria-hidden="true">×</span></button>
            <div className={styles.largeImage}>
              <Image
                src={active.src!}
                alt={active.alt}
                fill
                unoptimized
                sizes="90vw"
                onError={() => {
                  setFailedKeys((current) => new Set(current).add(imageFailureKey(active)));
                  setActive(null);
                }}
              />
            </div>
            <p>{active.alt}</p>
          </div>
        )}
      </dialog>
    </>
  );
}
