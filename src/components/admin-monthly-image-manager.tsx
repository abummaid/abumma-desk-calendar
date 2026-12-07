"use client";

import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ADDITIONAL_CALENDAR_MONTHS } from "@/lib/calendar-months";
import { createClient } from "@/lib/supabase/client";
import { CALENDAR_IMAGE_EXTENSIONS, validateCalendarImageFile } from "@/lib/image-validation";

const STORAGE_BUCKET = "abumma-calendar-assets";

function MonthlyImageSlot({
  designId,
  month,
}: {
  designId: string;
  month: (typeof ADDITIONAL_CALENDAR_MONTHS)[number];
}) {
  const router = useRouter();
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreview, setLocalPreview] = useState<string | null>(null);
  const [savedPath, setSavedPath] = useState<string | null>(null);
  const [savedUrl, setSavedUrl] = useState<string | null>(null);
  const [previewError, setPreviewError] = useState("");
  const [isRefreshingPreview, setIsRefreshingPreview] = useState(false);
  const [message, setMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isUploading, setIsUploading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const localPreviewRef = useRef<string | null>(null);
  const autoRefreshUsedRef = useRef(false);

  useEffect(() => {
    let active = true;

    async function loadSavedImage() {
      try {
        const response = await fetch(`/api/admin/designs/${designId}/months/${month.key}`, { cache: "no-store" });
        const result = (await response.json().catch(() => ({}))) as {
          imagePath?: string | null;
          signedUrl?: string | null;
          error?: string;
        };
        if (!active) return;
        if (response.status === 401 || response.status === 403) {
          router.replace("/admin/login");
          return;
        }
        if (!response.ok) {
          setMessage(result.error || `Gambar ${month.label} belum dapat dimuat.`);
          return;
        }
        setSavedPath(result.imagePath ?? null);
        setSavedUrl(result.signedUrl ?? null);
        setPreviewError("");
        autoRefreshUsedRef.current = false;
      } catch {
        if (active) setMessage(`Gambar ${month.label} belum dapat dimuat.`);
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadSavedImage();
    return () => { active = false; };
  }, [designId, month.key, month.label, router]);

  async function refreshSavedPreview(manual = false) {
    if (manual) autoRefreshUsedRef.current = false;
    setIsRefreshingPreview(true);
    setPreviewError("");

    try {
      const response = await fetch(`/api/admin/designs/${designId}/months/${month.key}`, { cache: "no-store" });
      const result = (await response.json().catch(() => ({}))) as {
        imagePath?: string | null;
        signedUrl?: string | null;
        error?: string;
      };
      if (response.status === 401 || response.status === 403) {
        router.replace("/admin/login");
        throw new Error("Sesi Admin tidak aktif.");
      }
      if (!response.ok || !result.imagePath || !result.signedUrl) {
        throw new Error(result.error || "Tautan preview belum dapat diperbarui.");
      }
      setSavedPath(result.imagePath);
      setSavedUrl(result.signedUrl);
    } catch {
      setPreviewError("Preview belum dapat dimuat. Coba muat ulang.");
    } finally {
      setIsRefreshingPreview(false);
    }
  }

  function handlePreviewError() {
    if (localPreview) {
      setPreviewError("Preview file lokal tidak dapat ditampilkan.");
      return;
    }
    if (autoRefreshUsedRef.current) {
      setPreviewError("Preview gambar tersimpan tidak dapat dimuat.");
      return;
    }
    autoRefreshUsedRef.current = true;
    void refreshSavedPreview();
  }

  useEffect(() => () => {
    if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
  }, []);

  function clearLocalPreview() {
    if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
    localPreviewRef.current = null;
    setLocalPreview(null);
  }

  async function selectFile(file: File | null) {
    setMessage("");
    setPreviewError("");
    autoRefreshUsedRef.current = false;
    if (!file) {
      clearLocalPreview();
      setSelectedFile(null);
      return;
    }

    try {
      const validationError = await validateCalendarImageFile(file, `gambar ${month.label}`);
      if (validationError) {
        clearLocalPreview();
        setSelectedFile(null);
        setMessage(validationError);
        return;
      }
      clearLocalPreview();
      const preview = URL.createObjectURL(file);
      localPreviewRef.current = preview;
      setLocalPreview(preview);
      setSelectedFile(file);
      setMessage(`Preview ${month.label} siap. File belum diunggah.`);
    } catch {
      clearLocalPreview();
      setSelectedFile(null);
      setMessage("File gambar tidak dapat dibaca.");
    }
  }

  async function cleanUpCandidate(path: string) {
    try {
      await fetch(`/api/admin/designs/${designId}/months/${month.key}/cleanup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
    } catch {
      // The server checks all database references before removing the candidate.
    }
  }

  async function uploadImage() {
    if (!selectedFile || isUploading) return;
    const file = selectedFile;
    const extension = CALENDAR_IMAGE_EXTENSIONS[file.type];
    const path = `designs/${designId}/months/${month.key}/${crypto.randomUUID()}.${extension}`;
    setIsUploading(true);
    setMessage("");

    try {
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { cacheControl: "60", contentType: file.type, upsert: false });

      if (uploadError) {
        await cleanUpCandidate(path);
        setMessage(`Gambar ${month.label} belum berhasil diunggah. Periksa koneksi dan coba lagi.`);
        return;
      }

      const response = await fetch(`/api/admin/designs/${designId}/months/${month.key}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        imagePath?: string;
        signedUrl?: string;
        error?: string;
      };
      if (!response.ok || !result.imagePath || !result.signedUrl) {
        await cleanUpCandidate(path);
        if (response.status === 401 || response.status === 403) router.replace("/admin/login");
        setMessage(result.error || `Gambar ${month.label} belum berhasil disimpan.`);
        return;
      }

      setSavedPath(result.imagePath);
      setSavedUrl(result.signedUrl);
      setPreviewError("");
      autoRefreshUsedRef.current = false;
      clearLocalPreview();
      setSelectedFile(null);
      if (inputRef.current) inputRef.current.value = "";
      setMessage(`Gambar ${month.label} berhasil disimpan. File sebelumnya tetap dipertahankan.`);
    } catch {
      await cleanUpCandidate(path);
      setMessage(`Koneksi terputus. Gambar ${month.label} belum dapat dipastikan tersimpan.`);
    } finally {
      setIsUploading(false);
    }
  }

  const previewUrl = localPreview || savedUrl;

  return (
    <article className="admin-monthly-card" aria-labelledby={`monthly-${month.key}-title`}>
      <div className="admin-monthly-card__heading">
        <h5 id={`monthly-${month.key}-title`}><span>{month.number}</span> {month.label}</h5>
      <span className="admin-monthly-card__status">
          {isLoading ? "Memuat…" : selectedFile ? "Preview siap" : savedPath ? "Gambar tersimpan" : "Belum ada gambar"}
        </span>
      </div>
      <div className="admin-monthly-card__preview" aria-live="polite">
        {previewUrl && !previewError && !isRefreshingPreview ? (
          <Image
            src={previewUrl}
            alt={`Preview kalender ${month.label}`}
            width={360}
            height={450}
            unoptimized
            onError={handlePreviewError}
            onLoad={() => setPreviewError("")}
          />
        ) : (
          <div className="admin-monthly-card__placeholder">
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="4" width="13" height="16" rx="1.5" />
              <circle cx="7.5" cy="9" r="1.5" />
              <path d="m4 17 4-4 3 3 2-2 3 3M19 6v7M15.5 9.5h7" />
            </svg>
            <span>{isRefreshingPreview ? "Memperbarui preview…" : previewError || (isLoading ? "Memuat gambar…" : "Belum ada gambar")}</span>
            {previewError && savedPath && (
              <button type="button" className="admin-monthly-card__retry" onClick={() => void refreshSavedPreview(true)} disabled={isRefreshingPreview}>
                Muat ulang preview
              </button>
            )}
          </div>
        )}
      </div>
      <div className="admin-monthly-card__controls">
        <div className={`admin-cover-picker${isUploading ? " admin-cover-picker--disabled" : ""}`}>
          <input
            ref={inputRef}
            id={`design-${designId}-${month.key}-file`}
            className="admin-cover-picker__input"
            type="file"
            accept="image/jpeg,image/png,image/webp,image/avif"
            aria-describedby={`design-${designId}-${month.key}-file-help`}
            disabled={isUploading}
            onChange={(event) => {
              const file = event.currentTarget.files?.[0] ?? null;
              event.currentTarget.value = "";
              void selectFile(file);
            }}
          />
          <label className="admin-cover-picker__ribbon" htmlFor={`design-${designId}-${month.key}-file`}>
            <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
              <rect x="3" y="4" width="13" height="16" rx="1.5" />
              <circle cx="7.5" cy="9" r="1.5" />
              <path d="m4 17 4-4 3 3 2-2 3 3M19 6v7M15.5 9.5h7" />
            </svg>
            <span>PILIH FILE GAMBAR</span>
            <span className="admin-cover-picker__arrow" aria-hidden="true">↗</span>
          </label>
        </div>
        <small className="admin-monthly-card__help" id={`design-${designId}-${month.key}-file-help`}>JPEG, PNG, WebP, AVIF · Maksimal 10 MB</small>
        <span className="admin-monthly-card__filename">{selectedFile?.name ?? ""}</span>
        <button
          className="button button--dark"
          type="button"
          onClick={() => void uploadImage()}
          disabled={!selectedFile || isUploading || isLoading}
        >
          {isUploading ? "MENYIMPAN GAMBAR…" : savedPath ? "GANTI & SIMPAN GAMBAR" : "SIMPAN GAMBAR"}
          <span aria-hidden="true">↗</span>
        </button>
        <p className="admin-message admin-monthly-card__message" role="status" aria-live="polite">{message}</p>
      </div>
    </article>
  );
}

export function AdminMonthlyImageManager({ designId }: { designId: string }) {
  return (
    <>
      {ADDITIONAL_CALENDAR_MONTHS.map((month) => (
        <MonthlyImageSlot key={`${designId}-${month.key}`} designId={designId} month={month} />
      ))}
    </>
  );
}
