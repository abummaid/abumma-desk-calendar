"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { CALENDAR_IMAGE_EXTENSIONS, validateCalendarImageFile } from "@/lib/image-validation";
import { isValidPromotionalAltText } from "@/lib/promotional-upload-validation";
import {
  acquirePromotionalDeleteLock,
  reconcileDeleteObservation,
  waitForCompletionOrDeadline,
} from "@/lib/promotional-material-operations";

const STORAGE_BUCKET = "abumma-calendar-assets";

type PromotionalMaterialPreview = {
  id: string;
  alt_text: string;
  sort_order: number;
  created_at: string;
  signedUrl: string | null;
  previewError: string | null;
};

type ReplacementDraft = { materialId: string; file: File; previewUrl: string };
type DeleteOperation = {
  status: string;
  rowDeleted: boolean | "unknown";
  referenceCheck: string;
  storageRemoval: string;
  requiresInvestigation: boolean;
  requestId: string;
  message: string;
  storagePath?: string;
};
type DeleteRequestOutcome =
  | { kind: "operation"; operation: DeleteOperation }
  | { kind: "known-failure"; message: string }
  | { kind: "unknown"; message: string; requestId?: string };
type DeleteUiStatus = {
  state: "active" | "unknown" | "checking" | "final";
  message: string;
  error: boolean;
  requestId?: string;
  storagePath?: string;
};

const DELETE_CLIENT_DEADLINE_MS = 45_000;
const DELETE_RECONCILIATION_TIMEOUT_MS = 15_000;
const DELETE_PHASE_LABELS = {
  "deleting-data": "Menghapus data…",
  "data-deleted-checking-file": "Data terhapus, memeriksa file…",
  "cleaning-file": "Membersihkan file…",
} as const;

export function AdminPromotionalMaterialsPanel({ designId }: { designId: string }) {
  const router = useRouter();
  const [materials, setMaterials] = useState<PromotionalMaterialPreview[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [retryingIds, setRetryingIds] = useState<Set<string>>(() => new Set());
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [altText, setAltText] = useState("");
  const [uploadMessage, setUploadMessage] = useState("");
  const [isUploading, setIsUploading] = useState(false);
  const [editingAltMaterialId, setEditingAltMaterialId] = useState<string | null>(null);
  const [altTextDraft, setAltTextDraft] = useState("");
  const [isUpdatingMaterial, setIsUpdatingMaterial] = useState(false);
  const [replacementDraft, setReplacementDraft] = useState<ReplacementDraft | null>(null);
  const [isReplacingMaterialId, setIsReplacingMaterialId] = useState<string | null>(null);
  const [operationNotice, setOperationNotice] = useState<{ materialId: string; message: string; error: boolean } | null>(null);
  const [assetOperationSummary, setAssetOperationSummary] = useState<{ message: string; error: boolean } | null>(null);
  const [deleteStatuses, setDeleteStatuses] = useState<Record<string, DeleteUiStatus>>({});
  const [lockedDeleteIds, setLockedDeleteIds] = useState<Set<string>>(() => new Set());
  const fileInputRef = useRef<HTMLInputElement>(null);
  const localPreviewRef = useRef<string | null>(null);
  const replacementPreviewRef = useRef<string | null>(null);
  const attemptedRefreshIds = useRef(new Set<string>());
  const deleteLocksRef = useRef(new Set<string>());
  const activeDeleteRequestsRef = useRef(new Set<string>());
  const deleteLockStorageKey = `abumma-promotional-delete-locks:${designId}`;

  const readPersistedDeleteLocks = useCallback((): Record<string, string> => {
    try {
      const value: unknown = JSON.parse(window.sessionStorage.getItem(deleteLockStorageKey) || "{}");
      if (!value || typeof value !== "object" || Array.isArray(value)) return {};
      return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, string] => typeof entry[1] === "string"));
    } catch {
      return {};
    }
  }, [deleteLockStorageKey]);

  function persistDeleteLock(materialId: string, requestId: string) {
    try {
      window.sessionStorage.setItem(deleteLockStorageKey, JSON.stringify({ ...readPersistedDeleteLocks(), [materialId]: requestId }));
    } catch { /* In-memory locking remains active if session storage is unavailable. */ }
  }

  const releaseDeleteLock = useCallback((materialId: string) => {
    deleteLocksRef.current.delete(materialId);
    setLockedDeleteIds((current) => {
      const next = new Set(current);
      next.delete(materialId);
      return next;
    });
    try {
      const saved = readPersistedDeleteLocks();
      delete saved[materialId];
      window.sessionStorage.setItem(deleteLockStorageKey, JSON.stringify(saved));
    } catch { /* The in-memory lock has still been released. */ }
  }, [deleteLockStorageKey, readPersistedDeleteLocks]);

  function clearLocalPreview() {
    if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
    localPreviewRef.current = null;
    setLocalPreviewUrl(null);
  }

  useEffect(() => () => {
    if (localPreviewRef.current) URL.revokeObjectURL(localPreviewRef.current);
    if (replacementPreviewRef.current) URL.revokeObjectURL(replacementPreviewRef.current);
  }, []);

  useEffect(() => {
    let active = true;
    const persistedLocks = readPersistedDeleteLocks();
    for (const materialId of Object.keys(persistedLocks)) deleteLocksRef.current.add(materialId);

    async function loadMaterials() {
      setIsLoading(true);
      setLoadError("");

      try {
        const response = await fetch("/api/admin/designs/" + designId + "/promotional", {
          cache: "no-store",
          signal: AbortSignal.timeout(15_000),
        });
        const result = (await response.json().catch(() => ({}))) as {
          materials?: PromotionalMaterialPreview[];
          error?: string;
        };

        if (!active) return;
        if (response.status === 401 || response.status === 403) {
          router.replace("/admin/login");
          return;
        }
        if (!response.ok || !Array.isArray(result.materials)) {
          setLoadError(result.error || "Promotional materials belum dapat dimuat.");
          return;
        }
        setMaterials(result.materials);
        const persistedIdsPresent = Object.entries(persistedLocks).filter(([materialId]) => result.materials!.some((item) => item.id === materialId));
        if (persistedIdsPresent.length > 0) {
          setLockedDeleteIds((current) => new Set([...current, ...persistedIdsPresent.map(([materialId]) => materialId)]));
          setDeleteStatuses((current) => ({
            ...current,
            ...Object.fromEntries(persistedIdsPresent.map(([materialId, requestId]) => [materialId, {
              state: "unknown" as const,
              message: `Status penghapusan sebelumnya belum dapat dipastikan. Periksa status sebelum mencoba tindakan lagi. Request ID: ${requestId}.`,
              error: true,
              requestId,
            }])),
          }));
        }
        for (const materialId of deleteLocksRef.current) {
          if (!activeDeleteRequestsRef.current.has(materialId) && !result.materials.some((item) => item.id === materialId)) {
            releaseDeleteLock(materialId);
          }
        }
      } catch {
        if (active) setLoadError("Promotional materials belum dapat dimuat. Periksa koneksi lalu coba lagi.");
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadMaterials();
    return () => { active = false; };
  }, [designId, reloadKey, router, readPersistedDeleteLocks, releaseDeleteLock]);

  async function refreshPreview(materialId: string, manual = false) {
    if (manual) attemptedRefreshIds.current.delete(materialId);
    if (attemptedRefreshIds.current.has(materialId)) {
      setMaterials((current) => current.map((material) => material.id === materialId
        ? { ...material, signedUrl: null, previewError: "Preview gambar tidak dapat dimuat." }
        : material));
      return;
    }

    attemptedRefreshIds.current.add(materialId);
    setRetryingIds((current) => new Set(current).add(materialId));
    try {
      const response = await fetch("/api/admin/designs/" + designId + "/promotional", { cache: "no-store" });
      const result = (await response.json().catch(() => ({}))) as {
        materials?: PromotionalMaterialPreview[];
        error?: string;
      };
      if (response.status === 401 || response.status === 403) {
        router.replace("/admin/login");
        return;
      }
      if (!response.ok || !Array.isArray(result.materials)) {
        throw new Error(result.error || "Preview gambar belum dapat diperbarui.");
      }

      const freshMaterial = result.materials.find((material) => material.id === materialId);
      if (!freshMaterial?.signedUrl) {
        setMaterials((current) => current.map((material) => material.id === materialId
          ? { ...material, signedUrl: null, previewError: freshMaterial?.previewError || "Preview gambar belum dapat dimuat." }
          : material));
        return;
      }
      setMaterials((current) => current.map((material) => material.id === materialId ? freshMaterial : material));
    } catch {
      setMaterials((current) => current.map((material) => material.id === materialId
        ? { ...material, signedUrl: null, previewError: "Preview belum dapat diperbarui. Coba lagi." }
        : material));
    } finally {
      setRetryingIds((current) => {
        const next = new Set(current);
        next.delete(materialId);
        return next;
      });
    }
  }

  async function selectFile(file: File | null) {
    setUploadMessage("");
    if (!file) {
      clearLocalPreview();
      setSelectedFile(null);
      return;
    }

    let validationError: string | null;
    try {
      validationError = await validateCalendarImageFile(file, "materi promosi");
    } catch {
      clearLocalPreview();
      setSelectedFile(null);
      setUploadMessage("File gambar tidak dapat dibaca.");
      return;
    }
    const expectedExtension = CALENDAR_IMAGE_EXTENSIONS[file.type];
    const selectedExtension = file.name.split(".").pop()?.toLowerCase();
    const allowedSourceExtensions = file.type === "image/jpeg" ? ["jpg", "jpeg"] : [expectedExtension];
    if (validationError || !expectedExtension || !allowedSourceExtensions.includes(selectedExtension ?? "")) {
      clearLocalPreview();
      setSelectedFile(null);
      setUploadMessage(validationError || "Ekstensi file tidak sesuai dengan format gambar.");
      return;
    }

    clearLocalPreview();
    const preview = URL.createObjectURL(file);
    localPreviewRef.current = preview;
    setLocalPreviewUrl(preview);
    setSelectedFile(file);
    setUploadMessage("Preview siap. File belum diunggah.");
  }

  async function uploadMaterial() {
    if (!selectedFile || isUploading) return;
    const file = selectedFile;
    const extension = CALENDAR_IMAGE_EXTENSIONS[file.type];
    if (!extension) {
      setUploadMessage("Format gambar tidak didukung.");
      return;
    }

    const path = `designs/${designId}/promotional/${crypto.randomUUID()}.${extension}`;
    setIsUploading(true);
    setUploadMessage("");

    try {
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { cacheControl: "60", contentType: file.type, upsert: false });

      if (uploadError) {
        setUploadMessage("Gambar belum berhasil diunggah. Periksa koneksi dan coba lagi.");
        return;
      }

      const response = await fetch(`/api/admin/designs/${designId}/promotional`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path, altText: altText.trim() }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) router.replace("/admin/login");
        setUploadMessage(result.error || "Materi promosi belum berhasil disimpan.");
        return;
      }

      clearLocalPreview();
      setSelectedFile(null);
      setAltText("");
      if (fileInputRef.current) fileInputRef.current.value = "";
      setUploadMessage("Materi promosi berhasil disimpan.");
      setReloadKey((key) => key + 1);
    } catch {
      setUploadMessage("Koneksi terputus. Status penyimpanan belum dapat dipastikan.");
    } finally {
      setIsUploading(false);
    }
  }

  function beginAltTextEdit(material: PromotionalMaterialPreview) {
    setEditingAltMaterialId(material.id);
    setAltTextDraft(material.alt_text);
    setOperationNotice(null);
  }

  function cancelAltTextEdit() {
    setEditingAltMaterialId(null);
    setAltTextDraft("");
  }

  async function saveAltText(materialId: string) {
    if (isUpdatingMaterial) return;
    if (!isValidPromotionalAltText(altTextDraft)) {
      setOperationNotice({ materialId, message: "Alt text maksimal 500 karakter.", error: true });
      return;
    }

    setIsUpdatingMaterial(true);
    setOperationNotice(null);
    try {
      const response = await fetch(`/api/admin/designs/${designId}/promotional/${materialId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ altText: altTextDraft.trim() }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        material?: { id: string; alt_text: string };
        error?: string;
      };
      if (response.status === 401 || response.status === 403) router.replace("/admin/login");
      if (!response.ok || !result.material || result.material.id !== materialId) {
        setOperationNotice({ materialId, message: result.error || "Alt text belum berhasil disimpan.", error: true });
        return;
      }

      setMaterials((current) => current.map((material) => material.id === materialId
        ? { ...material, alt_text: result.material!.alt_text }
        : material));
      setEditingAltMaterialId(null);
      setAltTextDraft("");
      setOperationNotice({ materialId, message: "Alt text berhasil disimpan.", error: false });
    } catch {
      setOperationNotice({ materialId, message: "Koneksi gagal. Alt text belum dapat dipastikan tersimpan.", error: true });
    } finally {
      setIsUpdatingMaterial(false);
    }
  }

  async function moveMaterial(materialId: string, direction: "up" | "down") {
    if (isUpdatingMaterial) return;
    setIsUpdatingMaterial(true);
    setOperationNotice(null);
    try {
      const response = await fetch(`/api/admin/designs/${designId}/promotional`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ materialId, direction }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        moved?: boolean;
        order?: Array<{ id: string; sort_order: number }>;
        reloadRequired?: boolean;
        error?: string;
      };
      if (response.status === 401 || response.status === 403) router.replace("/admin/login");
      if (!response.ok || !Array.isArray(result.order)) {
        setOperationNotice({
          materialId,
          message: result.error || "Urutan belum dapat dipastikan. Daftar akan dimuat ulang.",
          error: true,
        });
        setReloadKey((key) => key + 1);
        return;
      }

      const sortOrderById = new Map(result.order.map((item) => [item.id, item.sort_order]));
      setMaterials((current) => current
        .map((material) => ({
          ...material,
          sort_order: sortOrderById.get(material.id) ?? material.sort_order,
        }))
        .sort((left, right) => left.sort_order - right.sort_order
          || left.created_at.localeCompare(right.created_at)
          || left.id.localeCompare(right.id)));
      setOperationNotice({
        materialId,
        message: result.moved ? "Urutan berhasil diperbarui." : "Materi sudah berada di batas urutan.",
        error: false,
      });
    } catch {
      setOperationNotice({ materialId, message: "Koneksi gagal. Daftar dimuat ulang untuk memastikan urutan.", error: true });
      setReloadKey((key) => key + 1);
    } finally {
      setIsUpdatingMaterial(false);
    }
  }

  function clearReplacementDraft() {
    if (replacementPreviewRef.current) URL.revokeObjectURL(replacementPreviewRef.current);
    replacementPreviewRef.current = null;
    setReplacementDraft(null);
  }

  async function selectReplacementFile(materialId: string, file: File | null) {
    setOperationNotice(null);
    if (!file) return;

    let validationError: string | null;
    try {
      validationError = await validateCalendarImageFile(file, "materi promosi");
    } catch {
      setOperationNotice({ materialId, message: "File gambar tidak dapat dibaca.", error: true });
      return;
    }
    const expectedExtension = CALENDAR_IMAGE_EXTENSIONS[file.type];
    const selectedExtension = file.name.split(".").pop()?.toLowerCase();
    const allowedExtensions = file.type === "image/jpeg" ? ["jpg", "jpeg"] : [expectedExtension];
    if (validationError || !expectedExtension || !allowedExtensions.includes(selectedExtension ?? "")) {
      setOperationNotice({ materialId, message: validationError || "Ekstensi file tidak sesuai dengan format gambar.", error: true });
      return;
    }

    clearReplacementDraft();
    const previewUrl = URL.createObjectURL(file);
    replacementPreviewRef.current = previewUrl;
    setReplacementDraft({ materialId, file, previewUrl });
    setOperationNotice({ materialId, message: "Preview siap. File lama belum diubah.", error: false });
  }

  async function replaceMaterial(material: PromotionalMaterialPreview) {
    const draft = replacementDraft;
    if (!draft || draft.materialId !== material.id || isUpdatingMaterial || isReplacingMaterialId || deleteLocksRef.current.has(material.id)) return;
    const extension = CALENDAR_IMAGE_EXTENSIONS[draft.file.type];
    if (!extension) {
      setOperationNotice({ materialId: material.id, message: "Format gambar tidak didukung.", error: true });
      return;
    }

    setIsReplacingMaterialId(material.id);
    setIsUpdatingMaterial(true);
    setAssetOperationSummary(null);
    setOperationNotice({ materialId: material.id, message: "Mengunggah gambar pengganti…", error: false });
    try {
      const intentResponse = await fetch(`/api/admin/designs/${designId}/promotional/${material.id}/replace`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mimeType: draft.file.type }),
      });
      const intent = (await intentResponse.json().catch(() => ({}))) as { path?: string; error?: string };
      if (intentResponse.status === 401 || intentResponse.status === 403) router.replace("/admin/login");
      if (!intentResponse.ok || !intent.path) throw new Error(intent.error || "Path gambar pengganti belum dapat dibuat.");

      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(intent.path, draft.file, { cacheControl: "60", contentType: draft.file.type, upsert: false });
      if (uploadError) throw new Error("Upload gambar pengganti gagal. Gambar lama tetap tersimpan.");

      const response = await fetch(`/api/admin/designs/${designId}/promotional/${material.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path: intent.path }),
      });
      const result = (await response.json().catch(() => ({}))) as { replaced?: boolean; warning?: string; oldPath?: string; error?: string };
      if (response.status === 401 || response.status === 403) router.replace("/admin/login");
      if (!response.ok || !result.replaced) throw new Error(result.error || "Gambar pengganti belum berhasil disimpan.");

      clearReplacementDraft();
      setOperationNotice({ materialId: material.id, message: result.warning || "Gambar berhasil diganti.", error: Boolean(result.warning) });
      setAssetOperationSummary(result.warning
        ? { message: `${result.warning}${result.oldPath ? ` Path: ${result.oldPath}` : ""}`, error: true }
        : { message: "Gambar promotional material berhasil diganti.", error: false });
      setReloadKey((key) => key + 1);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Status penggantian belum dapat dipastikan. Muat ulang daftar untuk memeriksa gambar.";
      setOperationNotice({
        materialId: material.id,
        message,
        error: true,
      });
      setAssetOperationSummary({ message, error: true });
      setReloadKey((key) => key + 1);
    } finally {
      setIsReplacingMaterialId(null);
      setIsUpdatingMaterial(false);
    }
  }

  async function sendDeleteRequest(
    materialId: string,
    requestId: string,
    onPhase: (phase: keyof typeof DELETE_PHASE_LABELS) => void,
  ): Promise<DeleteRequestOutcome> {
    let response: Response;
    try {
      response = await fetch(`/api/admin/designs/${designId}/promotional/${materialId}`, {
        method: "DELETE",
        headers: { "X-Request-ID": requestId, Accept: "application/x-ndjson, application/json" },
      });
    } catch {
      return { kind: "unknown", message: "Status penghapusan belum dapat dipastikan. Silakan periksa status.", requestId };
    }

    if (response.status === 401 || response.status === 403) router.replace("/admin/login");
    if (!response.ok || !response.headers.get("content-type")?.includes("application/x-ndjson")) {
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      return {
        kind: "known-failure",
        message: result.error || "Permintaan penghapusan belum dimulai. Periksa status daftar sebelum mencoba lagi.",
      };
    }

    if (!response.body) return { kind: "unknown", message: "Status penghapusan belum dapat dipastikan. Silakan periksa status.", requestId };
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffered = "";
    let operation: DeleteOperation | null = null;
    try {
      while (true) {
        const chunk = await reader.read();
        buffered += decoder.decode(chunk.value, { stream: !chunk.done });
        const lines = buffered.split("\n");
        buffered = lines.pop() ?? "";
        for (const line of lines) {
          if (!line.trim()) continue;
          let event: { type?: string; phase?: keyof typeof DELETE_PHASE_LABELS; operation?: DeleteOperation };
          try { event = JSON.parse(line) as typeof event; } catch { continue; }
          if (event.type === "phase" && event.phase && event.phase in DELETE_PHASE_LABELS) onPhase(event.phase);
          if (event.type === "result" && event.operation) operation = event.operation;
        }
        if (chunk.done) break;
      }
      if (buffered.trim()) {
        try {
          const event = JSON.parse(buffered) as { type?: string; operation?: DeleteOperation };
          if (event.type === "result" && event.operation) operation = event.operation;
        } catch { /* A truncated final event is reconciled with a read-only list refresh. */ }
      }
    } catch {
      return { kind: "unknown", message: "Koneksi terputus. Status penghapusan belum dapat dipastikan. Silakan periksa status.", requestId };
    } finally {
      reader.releaseLock();
    }

    return operation
      ? { kind: "operation", operation }
      : { kind: "unknown", message: "Respons operasi belum lengkap. Silakan periksa status.", requestId };
  }

  function finishDeleteRequest(materialId: string, outcome: DeleteRequestOutcome) {
    activeDeleteRequestsRef.current.delete(materialId);
    if (outcome.kind === "known-failure") {
      releaseDeleteLock(materialId);
      const state = { state: "final" as const, message: outcome.message, error: true };
      setDeleteStatuses((current) => ({ ...current, [materialId]: state }));
      setAssetOperationSummary({ message: outcome.message, error: true });
      setReloadKey((key) => key + 1);
      return;
    }
    if (outcome.kind === "unknown") {
      const requestId = outcome.requestId;
      if (requestId) persistDeleteLock(materialId, requestId);
      const message = `${outcome.message}${requestId ? ` Request ID: ${requestId}.` : ""}`;
      setDeleteStatuses((current) => ({ ...current, [materialId]: { state: "unknown", message, error: true, requestId } }));
      setAssetOperationSummary({ message, error: true });
      return;
    }

    const { operation } = outcome;
    const rowConfirmed = operation.rowDeleted !== "unknown";
    if (operation.rowDeleted === false) releaseDeleteLock(materialId);
    if (operation.rowDeleted === "unknown") {
      persistDeleteLock(materialId, operation.requestId);
      const message = `${operation.message} Request ID: ${operation.requestId}.`;
      setDeleteStatuses((current) => ({ ...current, [materialId]: { state: "unknown", message, error: true, requestId: operation.requestId } }));
      setAssetOperationSummary({ message, error: true });
      return;
    }

    const message = `${operation.message}${operation.storagePath ? ` Path: ${operation.storagePath}` : ""}`;
    if (operation.rowDeleted === true && replacementDraft?.materialId === materialId) clearReplacementDraft();
    setDeleteStatuses((current) => ({
      ...current,
      [materialId]: {
        state: "final",
        message,
        error: operation.requiresInvestigation,
        requestId: operation.requestId,
        storagePath: operation.storagePath,
      },
    }));
    setAssetOperationSummary({ message, error: operation.requiresInvestigation });
    if (rowConfirmed) setReloadKey((key) => key + 1);
  }

  async function checkDeleteStatus(materialId: string) {
    const previous = deleteStatuses[materialId];
    if (!previous || previous.state === "checking") return;
    setDeleteStatuses((current) => ({ ...current, [materialId]: { ...previous, state: "checking", message: "Memeriksa daftar tersimpan…" } }));
    try {
      const response = await fetch(`/api/admin/designs/${designId}/promotional`, {
        cache: "no-store",
        signal: AbortSignal.timeout(DELETE_RECONCILIATION_TIMEOUT_MS),
      });
      const result = (await response.json().catch(() => ({}))) as { materials?: PromotionalMaterialPreview[]; error?: string };
      if (response.status === 401 || response.status === 403) router.replace("/admin/login");
      if (!response.ok || !Array.isArray(result.materials)) throw new Error(result.error || "Status belum dapat diperiksa.");

      setMaterials(result.materials);
      const rowPresent = result.materials.some((material) => material.id === materialId);
      const observation = reconcileDeleteObservation({
        rowPresent,
        requestStillActive: activeDeleteRequestsRef.current.has(materialId),
      });
      if (observation.releaseLock) releaseDeleteLock(materialId);

      const requestId = previous.requestId;
      const message = observation.rowStatus === "pending"
        ? `Status row: ${rowPresent ? "masih tercantum" : "sudah tidak tercantum"}. Request server masih berjalan; tunggu hasil akhirnya.${requestId ? ` Request ID: ${requestId}.` : ""}`
        : rowPresent
          ? `Materi masih tercantum, tetapi hasil DELETE sebelumnya belum dapat dipastikan. Penghapusan baru tetap dikunci untuk mencegah permintaan ganda. Periksa status lagi nanti.${requestId ? ` Request ID: ${requestId}.` : ""}`
          : `Data tidak lagi tercantum. Status file Storage tidak dapat dipastikan dari daftar; perlu investigasi.${requestId ? ` Request ID: ${requestId}.` : ""}`;
      setDeleteStatuses((current) => ({
        ...current,
        [materialId]: { state: observation.releaseLock ? "final" : "unknown", message, error: !observation.releaseLock, requestId, storagePath: previous.storagePath },
      }));
      if (observation.rowStatus !== "present" && observation.rowStatus !== "pending") {
        setAssetOperationSummary({ message, error: true });
      }
    } catch (error) {
      const message = error instanceof Error && error.name === "TimeoutError"
        ? "Pemeriksaan status melewati batas waktu. Tidak ada DELETE yang diulang; silakan periksa lagi."
        : "Status belum dapat diperiksa. Tidak ada DELETE yang diulang; coba Periksa status lagi.";
      setDeleteStatuses((current) => ({ ...current, [materialId]: { ...previous, state: "unknown", message, error: true } }));
    }
  }

  async function deleteMaterial(material: PromotionalMaterialPreview, index: number) {
    if (isReplacingMaterialId || isUpdatingMaterial || !acquirePromotionalDeleteLock(deleteLocksRef.current, material.id)) return;
    setLockedDeleteIds((current) => new Set(current).add(material.id));
    const description = material.alt_text.trim() || "tanpa alt text";
    const confirmed = window.confirm(
      `Hapus promotional material urutan ${index + 1} (${description})? Barisnya akan dihapus. File Storage hanya ikut dihapus jika tidak digunakan oleh data lain.`,
    );
    if (!confirmed) {
      releaseDeleteLock(material.id);
      return;
    }

    const requestId = crypto.randomUUID();
    setIsUpdatingMaterial(true);
    setAssetOperationSummary(null);
    setDeleteStatuses((current) => ({ ...current, [material.id]: { state: "active", message: DELETE_PHASE_LABELS["deleting-data"], error: false, requestId } }));
    activeDeleteRequestsRef.current.add(material.id);
    const requestPromise = sendDeleteRequest(material.id, requestId, (phase) => {
      setDeleteStatuses((current) => ({
        ...current,
        [material.id]: { state: "active", message: DELETE_PHASE_LABELS[phase], error: false, requestId },
      }));
    });
    try {
      const outcome = await waitForCompletionOrDeadline(requestPromise, DELETE_CLIENT_DEADLINE_MS);
      if (outcome.timedOut) {
        const message = `Status penghapusan belum dapat dipastikan. Silakan periksa status. Request ID: ${requestId}.`;
        persistDeleteLock(material.id, requestId);
        setDeleteStatuses((current) => ({ ...current, [material.id]: { state: "unknown", message, error: true, requestId } }));
        setAssetOperationSummary({ message, error: true });
        void requestPromise.then((result) => finishDeleteRequest(material.id, result)).catch(() => {
          finishDeleteRequest(material.id, { kind: "unknown", message: "Status penghapusan belum dapat dipastikan. Silakan periksa status.", requestId });
        }).finally(() => activeDeleteRequestsRef.current.delete(material.id));
        return;
      }
      activeDeleteRequestsRef.current.delete(material.id);
      finishDeleteRequest(material.id, outcome.value);
    } catch {
      activeDeleteRequestsRef.current.delete(material.id);
      finishDeleteRequest(material.id, { kind: "unknown", message: "Status penghapusan belum dapat dipastikan. Silakan periksa status.", requestId });
    } finally {
      setIsUpdatingMaterial(false);
    }
  }

  return (
    <section className="admin-promotional" aria-labelledby="admin-promotional-heading">
      <div className="admin-promotional__header">
        <div className="admin-promotional__title">
          <span className="admin-promotional__eyebrow">DESIGN GALLERY</span>
          <h4 id="admin-promotional-heading">Promotional Materials</h4>
          <p>Materi visual yang tersimpan untuk desain ini.</p>
        </div>
        {!isLoading && !loadError && (
          <span className="admin-promotional__count">{materials.length} materi</span>
        )}
      </div>

      {assetOperationSummary && (
        <p className={`admin-promotional__operation-summary${assetOperationSummary.error ? " admin-promotional__operation-summary--error" : ""}`} role={assetOperationSummary.error ? "alert" : "status"}>
          {assetOperationSummary.message}
        </p>
      )}

      <div className="admin-promotional__upload-card">
        <div className="admin-promotional__upload-main">
          <div className="admin-promotional__upload-preview" aria-live="polite">
            {localPreviewUrl ? (
              <Image src={localPreviewUrl} alt="Preview lokal materi promosi" width={160} height={160} unoptimized />
            ) : (
              <div className="admin-promotional__preview-placeholder">
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                  <rect x="3.5" y="4" width="17" height="16" rx="1.5" />
                  <circle cx="8.5" cy="9" r="1.5" />
                  <path d="m5 17 4-4 3 3 2-2 4 4M17 3v5M14.5 5.5h5" />
                </svg>
                <span>Preview</span>
              </div>
            )}
          </div>

          <div className="admin-promotional__upload-details">
            <div className="admin-promotional__upload-intro">
              <h5>Gambar promosi</h5>
              <p>Pilih gambar untuk ditampilkan pada galeri desain.</p>
            </div>
            <div className="admin-promotional__picker-group">
              <div className="admin-promotional__file-picker">
                <input
                  ref={fileInputRef}
                  id={`promotional-${designId}-file`}
                  className="admin-promotional__file-input"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif"
                  aria-describedby={`promotional-${designId}-file-help`}
                  disabled={isUploading}
                  onChange={(event) => {
                    const file = event.currentTarget.files?.[0] ?? null;
                    event.currentTarget.value = "";
                    void selectFile(file);
                  }}
                />
                <label className="admin-promotional__file-button" htmlFor={`promotional-${designId}-file`}>
                  <svg className="admin-promotional__file-icon" aria-hidden="true" viewBox="0 0 24 24" fill="none">
                    <path d="M12 16V4m0 0L8 8m4-4 4 4M5 14v5h14v-5" />
                  </svg>
                  <span>PILIH GAMBAR</span>
                </label>
              </div>
              <small id={`promotional-${designId}-file-help`}>JPEG, PNG, WebP, AVIF · Maks. 10 MiB</small>
            </div>
            {selectedFile && <span className="admin-promotional__filename" title={selectedFile.name}>{selectedFile.name}</span>}
          </div>
        </div>

        <div className="admin-promotional__alt-field">
          <label className="admin-promotional__alt-label" htmlFor={`promotional-${designId}-alt`}>Alt text</label>
          <input
            id={`promotional-${designId}-alt`}
            className="admin-promotional__alt-input"
            type="text"
            value={altText}
            maxLength={500}
            onChange={(event) => setAltText(event.target.value)}
            placeholder="Deskripsikan gambar secara singkat..."
            disabled={isUploading}
          />
        </div>

        <div className="admin-promotional__upload-actions">
          <button className="button button--dark" type="button" onClick={() => void uploadMaterial()} disabled={!selectedFile || isUploading}>
            {isUploading ? "MENYIMPAN MATERI" : "SIMPAN MATERI"}
            <span aria-hidden="true">↗</span>
          </button>
          <p className="admin-promotional__upload-message" role="status" aria-live="polite">{uploadMessage}</p>
        </div>
      </div>

      {isLoading ? (
        <p className="admin-promotional__message" role="status">Memuat promotional materials…</p>
      ) : loadError ? (
        <div className="admin-promotional__message" role="alert">
          <p>{loadError}</p>
          <button className="admin-text-button" type="button" onClick={() => setReloadKey((key) => key + 1)}>
            Coba lagi
          </button>
        </div>
      ) : materials.length === 0 ? (
        <div className="admin-promotional__empty">
          <span className="admin-promotional__empty-icon" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <rect x="4.5" y="6" width="23" height="20" rx="2" />
              <circle cx="11" cy="12.5" r="2" />
              <path d="m6.5 23 7-7 4.5 4 3.5-3 4 4" />
            </svg>
          </span>
          <h5>Belum ada materi promosi</h5>
          <p>Gambar promosi yang ditambahkan nantinya akan tampil di area ini.</p>
        </div>
      ) : (
        <div className="admin-promotional__grid">
          {materials.map((material, index) => {
            const previewUnavailable = !material.signedUrl || Boolean(material.previewError);
            const retrying = retryingIds.has(material.id);

            return (
              <article className="admin-promotional-card" key={material.id}>
                <div className="admin-promotional-card__preview" aria-live="polite">
                  {replacementDraft?.materialId === material.id ? (
                    <Image src={replacementDraft.previewUrl} alt="Preview lokal gambar pengganti" width={480} height={360} unoptimized />
                  ) : !previewUnavailable ? (
                    <Image
                      src={material.signedUrl ?? ""}
                      alt={material.alt_text || "Materi promosi kalender"}
                      width={480}
                      height={360}
                      unoptimized
                      onError={() => void refreshPreview(material.id)}
                      onLoad={() => attemptedRefreshIds.current.delete(material.id)}
                    />
                  ) : (
                    <div className="admin-promotional-card__fallback">
                      <span>{retrying ? "Memperbarui preview…" : material.previewError || "Preview belum tersedia."}</span>
                      {!retrying && (
                        <button
                          className="admin-text-button"
                          type="button"
                          onClick={() => void refreshPreview(material.id, true)}
                        >
                          Coba lagi
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="admin-promotional-card__details">
                  <div className="admin-promotional-card__toolbar">
                    <p className="admin-promotional-card__order">URUTAN {index + 1} / {materials.length}</p>
                    <div className="admin-promotional-card__reorder" aria-label="Atur urutan materi">
                      <button
                        type="button"
                        aria-label={`Pindahkan ${material.alt_text || "materi promosi"} ke atas`}
                        title="Move Up"
                        onClick={() => void moveMaterial(material.id, "up")}
                        disabled={isUpdatingMaterial || index === 0}
                      >↑</button>
                      <button
                        type="button"
                        aria-label={`Pindahkan ${material.alt_text || "materi promosi"} ke bawah`}
                        title="Move Down"
                        onClick={() => void moveMaterial(material.id, "down")}
                        disabled={isUpdatingMaterial || index === materials.length - 1}
                      >↓</button>
                    </div>
                  </div>

                  {editingAltMaterialId === material.id ? (
                    <div className="admin-promotional-card__alt-editor">
                      <label htmlFor={`promotional-${designId}-${material.id}-alt`}>Alt text</label>
                      <input
                        id={`promotional-${designId}-${material.id}-alt`}
                        type="text"
                        value={altTextDraft}
                        maxLength={500}
                        onChange={(event) => setAltTextDraft(event.target.value)}
                        disabled={isUpdatingMaterial}
                      />
                      <div className="admin-promotional-card__alt-actions">
                        <button type="button" onClick={() => void saveAltText(material.id)} disabled={isUpdatingMaterial || !isValidPromotionalAltText(altTextDraft)}>
                          {isUpdatingMaterial ? "MENYIMPAN…" : "SIMPAN"}
                        </button>
                        <button type="button" onClick={cancelAltTextEdit} disabled={isUpdatingMaterial}>BATAL</button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <p className="admin-promotional-card__alt">
                        <span>Alt text</span>
                        {material.alt_text || "Belum diisi"}
                      </p>
                      <button className="admin-promotional-card__edit-alt" type="button" onClick={() => beginAltTextEdit(material)} disabled={isUpdatingMaterial}>
                        Edit alt text
                      </button>
                    </>
                  )}

                  {deleteStatuses[material.id] && (
                    <div className="admin-promotional-card__delete-status">
                      <p role={deleteStatuses[material.id].error ? "alert" : "status"} aria-live="polite">
                        {deleteStatuses[material.id].message}
                      </p>
                      {(deleteStatuses[material.id].state === "unknown" || deleteStatuses[material.id].state === "checking") && (
                        <button
                          type="button"
                          onClick={() => void checkDeleteStatus(material.id)}
                          disabled={deleteStatuses[material.id].state === "checking"}
                        >{deleteStatuses[material.id].state === "checking" ? "MEMERIKSA…" : "PERIKSA STATUS"}</button>
                      )}
                    </div>
                  )}

                  {operationNotice?.materialId === material.id && (
                    <p className={`admin-promotional-card__notice${operationNotice.error ? " admin-promotional-card__notice--error" : ""}`} role={operationNotice.error ? "alert" : "status"}>
                      {operationNotice.message}
                    </p>
                  )}

                  <div className="admin-promotional-card__asset-actions">
                    <div className="admin-promotional-card__replace-picker">
                      <input
                        id={`promotional-${designId}-${material.id}-replace`}
                        className="admin-promotional-card__replace-input"
                        type="file"
                        accept="image/jpeg,image/png,image/webp,image/avif"
                        aria-label={`Pilih gambar pengganti untuk materi urutan ${index + 1}`}
                        disabled={isUpdatingMaterial || isReplacingMaterialId !== null || lockedDeleteIds.has(material.id)}
                        onChange={(event) => {
                          const file = event.currentTarget.files?.[0] ?? null;
                          event.currentTarget.value = "";
                          void selectReplacementFile(material.id, file);
                        }}
                      />
                      <label htmlFor={`promotional-${designId}-${material.id}-replace`} className="admin-promotional-card__replace-button">
                        GANTI GAMBAR
                      </label>
                    </div>
                    <button
                      className="admin-promotional-card__delete-button"
                      type="button"
                      onClick={() => void deleteMaterial(material, index)}
                      disabled={isUpdatingMaterial || isReplacingMaterialId !== null || lockedDeleteIds.has(material.id)}
                      aria-busy={deleteStatuses[material.id]?.state === "active"}
                    >{deleteStatuses[material.id]?.state === "active" ? "MENGHAPUS…" : "HAPUS"}</button>
                  </div>

                  {replacementDraft?.materialId === material.id && (
                    <div className="admin-promotional-card__replace-actions">
                      <span title={replacementDraft.file.name}>{replacementDraft.file.name}</span>
                      <button type="button" onClick={() => void replaceMaterial(material)} disabled={isUpdatingMaterial || isReplacingMaterialId === material.id || lockedDeleteIds.has(material.id)}>
                        {isReplacingMaterialId === material.id ? "MENYIMPAN…" : "SIMPAN PENGGANTI"}
                      </button>
                      <button type="button" onClick={clearReplacementDraft} disabled={isReplacingMaterialId === material.id}>BATAL</button>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
    </section>
  );
}
