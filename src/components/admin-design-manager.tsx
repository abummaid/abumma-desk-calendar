"use client";

import Image from "next/image";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { AdminMonthlyImageManager } from "@/components/admin-monthly-image-manager";
import { AdminPromotionalMaterialsPanel } from "@/components/admin-promotional-materials-panel";
import { CALENDAR_IMAGE_EXTENSIONS, validateCalendarImageFile } from "@/lib/image-validation";
import type { AdminDesign, AdminDesignInput, AdminDesignStatus } from "@/types/admin";

const PAGE_SIZE = 25;
const STORAGE_BUCKET = "abumma-calendar-assets";

type DesignForm = AdminDesignInput;

function emptyDesign(sortOrder: number): DesignForm {
  return {
    design_code: "",
    slug: "",
    name: "",
    description: "",
    status: "draft",
    sort_order: sortOrder,
    theme_name: "sand",
    accent_color: "#a77c54",
    paper_color: "#f6efe3",
  };
}

export function AdminDesignManager() {
  const router = useRouter();
  const [designs, setDesigns] = useState<AdminDesign[]>([]);
  const [total, setTotal] = useState(0);
  const [offset, setOffset] = useState(0);
  const [form, setForm] = useState<DesignForm>(() => emptyDesign(1));
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editingOriginal, setEditingOriginal] = useState<DesignForm | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [selectedCoverFile, setSelectedCoverFile] = useState<File | null>(null);
  const [localCoverPreview, setLocalCoverPreview] = useState<string | null>(null);
  const [savedCoverPath, setSavedCoverPath] = useState<string | null>(null);
  const [savedCoverUrl, setSavedCoverUrl] = useState<string | null>(null);
  const [coverMessage, setCoverMessage] = useState("");
  const [isLoadingCover, setIsLoadingCover] = useState(false);
  const [isUploadingCover, setIsUploadingCover] = useState(false);
  const [selectedJanuaryFile, setSelectedJanuaryFile] = useState<File | null>(null);
  const [localJanuaryPreview, setLocalJanuaryPreview] = useState<string | null>(null);
  const [savedJanuaryPath, setSavedJanuaryPath] = useState<string | null>(null);
  const [savedJanuaryUrl, setSavedJanuaryUrl] = useState<string | null>(null);
  const [januaryPreviewError, setJanuaryPreviewError] = useState("");
  const [isRefreshingJanuaryPreview, setIsRefreshingJanuaryPreview] = useState(false);
  const [januaryMessage, setJanuaryMessage] = useState("");
  const [isLoadingJanuary, setIsLoadingJanuary] = useState(false);
  const [isUploadingJanuary, setIsUploadingJanuary] = useState(false);
  const editorRef = useRef<HTMLFormElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const localCoverPreviewRef = useRef<string | null>(null);
  const januaryInputRef = useRef<HTMLInputElement>(null);
  const localJanuaryPreviewRef = useRef<string | null>(null);
  const januaryAutoRefreshUsedRef = useRef(false);

  const hasUnsavedChanges = editingOriginal !== null
    && Object.keys(editingOriginal).some((key) => {
      const field = key as keyof DesignForm;
      return form[field] !== editingOriginal[field];
    });

  useEffect(() => {
    if (editingId) {
      const behavior = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
      editorRef.current?.scrollIntoView({ behavior, block: "start" });
    }
  }, [editingId]);

  useEffect(() => () => {
    if (localCoverPreviewRef.current) URL.revokeObjectURL(localCoverPreviewRef.current);
    if (localJanuaryPreviewRef.current) URL.revokeObjectURL(localJanuaryPreviewRef.current);
  }, []);

  useEffect(() => {
    let active = true;
    if (!editingId) return () => { active = false; };

    async function loadCoverPreview() {
      try {
        const response = await fetch(`/api/admin/designs/${editingId}/cover`, { cache: "no-store" });
        const result = (await response.json().catch(() => ({}))) as {
          coverImagePath?: string | null;
          signedUrl?: string | null;
          error?: string;
        };
        if (!active) return;
        if (response.status === 401 || response.status === 403) {
          router.replace("/admin/login");
          return;
        }
        if (!response.ok) {
          setCoverMessage(result.error || "Preview cover tersimpan belum dapat dimuat.");
          return;
        }
        setSavedCoverPath(result.coverImagePath ?? null);
        setSavedCoverUrl(result.signedUrl ?? null);
      } catch {
        if (active) setCoverMessage("Preview cover tersimpan belum dapat dimuat.");
      } finally {
        if (active) setIsLoadingCover(false);
      }
    }

    void loadCoverPreview();
    return () => { active = false; };
  }, [editingId, router]);

  useEffect(() => {
    let active = true;
    if (!editingId) return () => { active = false; };

    async function loadJanuaryPreview() {
      setIsLoadingJanuary(true);
      try {
        const response = await fetch(`/api/admin/designs/${editingId}/months/january`, { cache: "no-store" });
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
          setJanuaryMessage(result.error || "Preview gambar Januari belum dapat dimuat.");
          return;
        }
        setSavedJanuaryPath(result.imagePath ?? null);
        setSavedJanuaryUrl(result.signedUrl ?? null);
        setJanuaryPreviewError("");
        januaryAutoRefreshUsedRef.current = false;
      } catch {
        if (active) setJanuaryMessage("Preview gambar Januari belum dapat dimuat.");
      } finally {
        if (active) setIsLoadingJanuary(false);
      }
    }

    void loadJanuaryPreview();
    return () => { active = false; };
  }, [editingId, router]);

  async function refreshJanuaryPreview(manual = false) {
    if (manual) januaryAutoRefreshUsedRef.current = false;
    setIsRefreshingJanuaryPreview(true);
    setJanuaryPreviewError("");

    try {
      const response = await fetch(`/api/admin/designs/${editingId}/months/january`, { cache: "no-store" });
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
      setSavedJanuaryPath(result.imagePath);
      setSavedJanuaryUrl(result.signedUrl);
    } catch {
      setJanuaryPreviewError("Preview belum dapat dimuat. Coba muat ulang.");
    } finally {
      setIsRefreshingJanuaryPreview(false);
    }
  }

  function handleJanuaryPreviewError() {
    if (localJanuaryPreview) {
      setJanuaryPreviewError("Preview file lokal tidak dapat ditampilkan.");
      return;
    }
    if (januaryAutoRefreshUsedRef.current) {
      setJanuaryPreviewError("Preview gambar tersimpan tidak dapat dimuat.");
      return;
    }
    januaryAutoRefreshUsedRef.current = true;
    void refreshJanuaryPreview();
  }

  const loadDesigns = useCallback(async () => {
    try {
      const response = await fetch(`/api/admin/designs?offset=${offset}&pageSize=${PAGE_SIZE}`, { cache: "no-store" });
      const result = (await response.json().catch(() => ({}))) as {
        designs?: AdminDesign[];
        total?: number;
        error?: string;
      };
      if (response.status === 401 || response.status === 403) {
        router.replace("/admin/login");
        return;
      }
      if (!response.ok || !Array.isArray(result.designs)) {
        setMessage(result.error || "Daftar desain belum dapat dimuat.");
        return;
      }
      setDesigns(result.designs);
      setTotal(typeof result.total === "number" ? result.total : 0);
      setMessage("");
    } catch {
      setMessage("Tidak dapat menghubungi server. Coba muat ulang halaman.");
    } finally {
      setIsLoading(false);
    }
  }, [offset, router]);

  useEffect(() => {
    let active = true;

    async function loadPage() {
      try {
        const response = await fetch(`/api/admin/designs?offset=${offset}&pageSize=${PAGE_SIZE}`, { cache: "no-store" });
        const result = (await response.json().catch(() => ({}))) as {
          designs?: AdminDesign[];
          total?: number;
          error?: string;
        };
        if (!active) return;
        if (response.status === 401 || response.status === 403) {
          router.replace("/admin/login");
          return;
        }
        if (!response.ok || !Array.isArray(result.designs)) {
          setMessage(result.error || "Daftar desain belum dapat dimuat.");
          return;
        }
        setDesigns(result.designs);
        setTotal(typeof result.total === "number" ? result.total : 0);
        setMessage("");
      } catch {
        if (active) setMessage("Tidak dapat menghubungi server. Coba muat ulang halaman.");
      } finally {
        if (active) setIsLoading(false);
      }
    }

    void loadPage();
    return () => { active = false; };
  }, [offset, router]);

  function startNewDesign() {
    setEditingId(null);
    setEditingOriginal(null);
    setForm(emptyDesign(total + 1));
    setMessage("");
    setSelectedCoverFile(null);
    setSavedCoverPath(null);
    setSavedCoverUrl(null);
    setCoverMessage("");
    setIsLoadingCover(false);
    clearLocalCoverPreview();
    setSelectedJanuaryFile(null);
    setSavedJanuaryPath(null);
    setSavedJanuaryUrl(null);
    setJanuaryMessage("");
    setJanuaryPreviewError("");
    januaryAutoRefreshUsedRef.current = false;
    setIsLoadingJanuary(false);
    clearLocalJanuaryPreview();
  }

  function startEditing(design: AdminDesign) {
    const changingDesign = design.id !== editingId;
    const values: DesignForm = {
      design_code: design.design_code,
      slug: design.slug,
      name: design.name,
      description: design.description,
      status: design.status,
      sort_order: design.sort_order,
      theme_name: design.theme_name,
      accent_color: design.accent_color,
      paper_color: design.paper_color,
    };
    setEditingId(design.id);
    setEditingOriginal(values);
    setForm(values);
    setMessage("");
    setCoverMessage("");
    if (changingDesign) {
      setSelectedCoverFile(null);
      setIsLoadingCover(true);
      clearLocalCoverPreview();
      setSavedCoverPath(null);
      setSavedCoverUrl(null);
      setSelectedJanuaryFile(null);
      setIsLoadingJanuary(true);
      setSavedJanuaryPath(null);
      setSavedJanuaryUrl(null);
      setJanuaryPreviewError("");
      setIsRefreshingJanuaryPreview(false);
      januaryAutoRefreshUsedRef.current = false;
      setJanuaryMessage("");
      clearLocalJanuaryPreview();
    }
  }

  function clearLocalCoverPreview() {
    if (localCoverPreviewRef.current) URL.revokeObjectURL(localCoverPreviewRef.current);
    localCoverPreviewRef.current = null;
    setLocalCoverPreview(null);
  }

  function clearLocalJanuaryPreview() {
    if (localJanuaryPreviewRef.current) URL.revokeObjectURL(localJanuaryPreviewRef.current);
    localJanuaryPreviewRef.current = null;
    setLocalJanuaryPreview(null);
  }

  async function selectCoverFile(file: File | null) {
    setCoverMessage("");
    if (!file) {
      clearLocalCoverPreview();
      setSelectedCoverFile(null);
      return;
    }

    try {
      const validationMessage = await validateCalendarImageFile(file);
      if (validationMessage) {
        clearLocalCoverPreview();
        setSelectedCoverFile(null);
        setCoverMessage(validationMessage);
        return;
      }
      clearLocalCoverPreview();
      const previewUrl = URL.createObjectURL(file);
      localCoverPreviewRef.current = previewUrl;
      setLocalCoverPreview(previewUrl);
      setSelectedCoverFile(file);
      setCoverMessage("Preview siap. File belum diunggah.");
    } catch {
      clearLocalCoverPreview();
      setSelectedCoverFile(null);
      setCoverMessage("File gambar tidak dapat dibaca.");
    }
  }

  async function selectJanuaryFile(file: File | null) {
    setJanuaryMessage("");
    setJanuaryPreviewError("");
    januaryAutoRefreshUsedRef.current = false;
    if (!file) {
      clearLocalJanuaryPreview();
      setSelectedJanuaryFile(null);
      return;
    }

    try {
      const validationMessage = await validateCalendarImageFile(file, "gambar Januari");
      if (validationMessage) {
        clearLocalJanuaryPreview();
        setSelectedJanuaryFile(null);
        setJanuaryMessage(validationMessage);
        return;
      }
      clearLocalJanuaryPreview();
      const previewUrl = URL.createObjectURL(file);
      localJanuaryPreviewRef.current = previewUrl;
      setLocalJanuaryPreview(previewUrl);
      setSelectedJanuaryFile(file);
      setJanuaryPreviewError("");
      januaryAutoRefreshUsedRef.current = false;
      setJanuaryMessage("Preview siap. File belum diunggah.");
    } catch {
      clearLocalJanuaryPreview();
      setSelectedJanuaryFile(null);
      setJanuaryMessage("File gambar tidak dapat dibaca.");
    }
  }

  async function cleanUpCoverCandidate(designId: string, path: string) {
    try {
      await fetch(`/api/admin/designs/${designId}/cover-cleanup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
    } catch {
      // The protected endpoint rechecks every database reference before removal.
      // If it cannot be reached, the unreferenced object can be reconciled later.
    }
  }

  async function cleanUpJanuaryCandidate(designId: string, path: string) {
    try {
      await fetch(`/api/admin/designs/${designId}/months/january/cleanup`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
    } catch {
      // The protected endpoint confirms no database reference before removal.
    }
  }

  async function uploadCover() {
    if (!editingId || !selectedCoverFile || isUploadingCover) return;

    const designId = editingId;
    const file = selectedCoverFile;
    const extension = CALENDAR_IMAGE_EXTENSIONS[file.type];
    const path = `designs/${designId}/cover/${crypto.randomUUID()}.${extension}`;
    setIsUploadingCover(true);
    setCoverMessage("");

    try {
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { cacheControl: "60", contentType: file.type, upsert: false });

      if (uploadError) {
        await cleanUpCoverCandidate(designId, path);
        setCoverMessage("Cover belum berhasil diunggah. Periksa koneksi dan coba lagi.");
        return;
      }

      const response = await fetch(`/api/admin/designs/${designId}/cover`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      });
      const result = (await response.json().catch(() => ({}))) as {
        design?: AdminDesign;
        signedUrl?: string;
        error?: string;
      };

      if (!response.ok || !result.design || !result.signedUrl) {
        await cleanUpCoverCandidate(designId, path);
        if (response.status === 401 || response.status === 403) router.replace("/admin/login");
        setCoverMessage(result.error || "Cover belum berhasil disimpan ke desain.");
        return;
      }

      setSavedCoverPath(result.design.cover_image_path);
      setSavedCoverUrl(result.signedUrl);
      clearLocalCoverPreview();
      setSelectedCoverFile(null);
      if (coverInputRef.current) coverInputRef.current.value = "";
      await loadDesigns();
      setCoverMessage(`${result.design.design_code} · cover berhasil disimpan. File cover sebelumnya tetap dipertahankan.`);
    } catch {
      await cleanUpCoverCandidate(designId, path);
      setCoverMessage("Koneksi terputus. Cover belum dapat dipastikan tersimpan.");
    } finally {
      setIsUploadingCover(false);
    }
  }

  async function uploadJanuaryImage() {
    if (!editingId || !selectedJanuaryFile || isUploadingJanuary) return;

    const designId = editingId;
    const file = selectedJanuaryFile;
    const extension = CALENDAR_IMAGE_EXTENSIONS[file.type];
    const path = `designs/${designId}/months/january/${crypto.randomUUID()}.${extension}`;
    setIsUploadingJanuary(true);
    setJanuaryMessage("");

    try {
      const supabase = createClient();
      const { error: uploadError } = await supabase.storage
        .from(STORAGE_BUCKET)
        .upload(path, file, { cacheControl: "60", contentType: file.type, upsert: false });

      if (uploadError) {
        await cleanUpJanuaryCandidate(designId, path);
        setJanuaryMessage("Gambar Januari belum berhasil diunggah. Periksa koneksi dan coba lagi.");
        return;
      }

      const response = await fetch(`/api/admin/designs/${designId}/months/january`, {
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
        await cleanUpJanuaryCandidate(designId, path);
        if (response.status === 401 || response.status === 403) router.replace("/admin/login");
        setJanuaryMessage(result.error || "Gambar Januari belum berhasil disimpan.");
        return;
      }

      setSavedJanuaryPath(result.imagePath);
      setSavedJanuaryUrl(result.signedUrl);
      setJanuaryPreviewError("");
      januaryAutoRefreshUsedRef.current = false;
      clearLocalJanuaryPreview();
      setSelectedJanuaryFile(null);
      if (januaryInputRef.current) januaryInputRef.current.value = "";
      setJanuaryMessage("Gambar Januari berhasil disimpan. File sebelumnya tetap dipertahankan.");
    } catch {
      await cleanUpJanuaryCandidate(designId, path);
      setJanuaryMessage("Koneksi terputus. Gambar Januari belum dapat dipastikan tersimpan.");
    } finally {
      setIsUploadingJanuary(false);
    }
  }

  async function saveDesign(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);
    setMessage("");
    try {
      const response = await fetch(editingId ? `/api/admin/designs/${editingId}` : "/api/admin/designs", {
        method: editingId ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setMessage(result.error || "Desain belum berhasil disimpan.");
        if (response.status === 401 || response.status === 403) router.replace("/admin/login");
        return;
      }

      const wasEditing = editingId !== null;
      const savedDesignCode = form.design_code;
      setEditingId(null);
      setEditingOriginal(null);
      setForm(emptyDesign(total + 1));
      if (wasEditing) {
        await loadDesigns();
        setMessage(`${savedDesignCode} berhasil diperbarui. Form siap untuk desain baru.`);
      } else {
        setMessage("Desain tersimpan di Supabase. Homepage publik masih memakai SQLite.");
        await loadDesigns();
      }
    } catch {
      setMessage("Koneksi terputus. Perubahan desain belum tersimpan.");
    } finally {
      setIsSaving(false);
    }
  }

  async function deleteDesign(design: AdminDesign) {
    const confirmed = window.confirm(
      `Hapus ${design.design_code} — ${design.name}? Tindakan ini tidak dapat dibatalkan.`,
    );
    if (!confirmed) return;

    setMessage("");
    try {
      const response = await fetch(`/api/admin/designs/${design.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirm: true }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setMessage(result.error || "Desain belum berhasil dihapus.");
        if (response.status === 401 || response.status === 403) router.replace("/admin/login");
        return;
      }
      setMessage("Desain berhasil dihapus dari Supabase.");
      if (offset > 0 && designs.length === 1) {
        setIsLoading(true);
        setOffset(Math.max(0, offset - PAGE_SIZE));
      }
      else await loadDesigns();
      if (editingId === design.id) startNewDesign();
    } catch {
      setMessage("Koneksi terputus. Desain belum berhasil dihapus.");
    }
  }

  function updateField<K extends keyof DesignForm>(field: K, value: DesignForm[K]) {
    setForm((current) => ({ ...current, [field]: value }));
  }

  async function updateStatus(design: AdminDesign, status: AdminDesignStatus) {
    if (status === design.status) return;
    setMessage("");
    try {
      const response = await fetch(`/api/admin/designs/${design.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setMessage(result.error || "Status desain belum berhasil diubah.");
        if (response.status === 401 || response.status === 403) router.replace("/admin/login");
        return;
      }
      setMessage(`${design.design_code} sekarang berstatus ${status}. Homepage publik tetap menggunakan SQLite.`);
      await loadDesigns();
    } catch {
      setMessage("Koneksi terputus. Status desain belum berhasil diubah.");
    }
  }

  const isLastPage = offset + designs.length >= total;

  return (
    <section className="admin-section admin-design-manager" aria-labelledby="admin-design-heading">
      <div className="admin-section__heading">
        <span>06</span>
        <h2 id="admin-design-heading">Calendar designs</h2>
      </div>
      <p className="admin-section__intro">
        Tambahkan desain tanpa batas jumlah. Semua status dapat dikelola di sini; perubahan status Supabase belum mengubah katalog publik SQLite.
      </p>

      <form
        ref={editorRef}
        className={`admin-design-editor${editingId ? " admin-design-editor--editing" : ""}`}
        onSubmit={saveDesign}
      >
        <div className="admin-design-editor__top">
          <div>
            <h3>{editingId ? "Edit design" : "Create a design"}</h3>
            {editingId && (
              <p className="admin-design-editor__identity">
                Mengedit <strong>{form.design_code}</strong> · {form.name || "Nama belum diisi"}
              </p>
            )}
          </div>
          {editingId && <button className="admin-text-button" type="button" onClick={startNewDesign} disabled={isUploadingCover}>Batal</button>}
        </div>
        <div className="admin-fields admin-fields--two">
          <div className="admin-field">
            <label htmlFor="design-code">Design code</label>
            <input id="design-code" value={form.design_code} onChange={(event) => updateField("design_code", event.target.value)} placeholder="DESIGN K" maxLength={80} required />
          </div>
          <div className="admin-field">
            <label htmlFor="design-slug">URL slug</label>
            <input id="design-slug" value={form.slug} onChange={(event) => updateField("slug", event.target.value)} placeholder="design-k" maxLength={160} required />
            <small>Gunakan huruf kecil, angka, dan tanda hubung.</small>
          </div>
          <div className="admin-field">
            <label htmlFor="design-name">Design name</label>
            <input id="design-name" value={form.name} onChange={(event) => updateField("name", event.target.value)} maxLength={200} required />
          </div>
          <div className="admin-field">
            <label htmlFor="design-status">Status</label>
            <select id="design-status" value={form.status} onChange={(event) => updateField("status", event.target.value as AdminDesignStatus)}>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="hidden">Hidden</option>
            </select>
          </div>
          <div className="admin-field admin-field--wide">
            <label htmlFor="design-description">Description</label>
            <textarea id="design-description" rows={3} value={form.description} onChange={(event) => updateField("description", event.target.value)} maxLength={5000} />
          </div>
          <div className="admin-field">
            <label htmlFor="design-sort-order">Sort order</label>
            <input id="design-sort-order" type="number" min={0} step={1} value={form.sort_order} onChange={(event) => updateField("sort_order", Number(event.target.value))} required />
          </div>
          <div className="admin-field">
            <label htmlFor="design-theme">Theme name</label>
            <input id="design-theme" value={form.theme_name} onChange={(event) => updateField("theme_name", event.target.value)} maxLength={80} required />
          </div>
          <div className="admin-field">
            <label htmlFor="design-accent">Accent color</label>
            <input id="design-accent" type="color" value={form.accent_color} onChange={(event) => updateField("accent_color", event.target.value)} />
          </div>
          <div className="admin-field">
            <label htmlFor="design-paper">Paper color</label>
            <input id="design-paper" type="color" value={form.paper_color} onChange={(event) => updateField("paper_color", event.target.value)} />
          </div>
        </div>
        {editingId && (
          <section className="admin-design-cover" aria-labelledby="design-cover-heading">
            <div className="admin-design-cover__heading">
              <div>
                <h4 id="design-cover-heading">Cover image</h4>
                <p>Preview file sebelum diunggah. Mengganti cover tidak menghapus file lama.</p>
              </div>
              <span>{savedCoverPath ? "Cover tersimpan" : "Belum ada cover"}</span>
            </div>
            <div className="admin-design-cover__body">
              <div className="admin-design-cover__preview" aria-live="polite">
                {localCoverPreview || savedCoverUrl ? (
                  <Image
                    src={localCoverPreview || savedCoverUrl || ""}
                    alt={`Preview cover ${form.design_code} — ${form.name}`}
                    width={480}
                    height={600}
                    unoptimized
                  />
                ) : (
                  <p>{isLoadingCover ? "Memuat cover…" : savedCoverPath ? "Preview cover belum tersedia." : "Pilih gambar cover untuk melihat preview."}</p>
                )}
              </div>
              <div className="admin-design-cover__controls">
                <div className={`admin-cover-picker${isUploadingCover ? " admin-cover-picker--disabled" : ""}`}>
                  <input
                    ref={coverInputRef}
                    id="design-cover-file"
                    className="admin-cover-picker__input"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                    aria-describedby="cover-file-help"
                    disabled={isUploadingCover}
                    onChange={(event) => {
                      const file = event.currentTarget.files?.[0] ?? null;
                      event.currentTarget.value = "";
                      void selectCoverFile(file);
                    }}
                  />
                  <label className="admin-cover-picker__ribbon" htmlFor="design-cover-file">
                    <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                      <rect x="3" y="4" width="13" height="16" rx="1.5" />
                      <circle cx="7.5" cy="9" r="1.5" />
                      <path d="m4 17 4-4 3 3 2-2 3 3M19 6v7M15.5 9.5h7" />
                    </svg>
                    <span>PILIH FILE GAMBAR</span>
                    <span className="admin-cover-picker__arrow" aria-hidden="true">↗</span>
                  </label>
                </div>
                <small id="cover-file-help">JPEG, PNG, WebP, AVIF · Maksimal 10 MB</small>
                <small>Gambar asli tidak diubah.</small>
                {selectedCoverFile && <span className="admin-design-cover__filename">{selectedCoverFile.name}</span>}
                <button
                  className="button button--dark"
                  type="button"
                  onClick={() => void uploadCover()}
                  disabled={!selectedCoverFile || isUploadingCover || isLoadingCover}
                >
                  {isUploadingCover ? "Mengunggah cover…" : savedCoverPath ? "Ganti & simpan cover" : "Unggah & simpan cover"}
                  <span aria-hidden="true">↗</span>
                </button>
                {coverMessage && <p className="admin-message" role="status" aria-live="polite">{coverMessage}</p>}
              </div>
            </div>
          </section>
        )}
        {editingId && (
          <section className="admin-monthly-images" aria-labelledby="monthly-images-heading">
            <div className="admin-design-cover__heading">
              <div>
                <h4 id="monthly-images-heading">Monthly calendar images</h4>
                <p>Kelola artwork setiap bulan secara terpisah. Preview lokal muncul sebelum file diunggah.</p>
              </div>
            </div>
            <div className="admin-monthly-grid">
              <article className="admin-monthly-card" aria-labelledby="monthly-january-title">
                <div className="admin-monthly-card__heading">
                  <h5 id="monthly-january-title"><span>01</span> January</h5>
                  <span className="admin-monthly-card__status">
                    {isLoadingJanuary ? "Memuat…" : selectedJanuaryFile ? "Preview siap" : savedJanuaryPath ? "Gambar tersimpan" : "Belum ada gambar"}
                  </span>
                </div>
                <div className="admin-monthly-card__preview" aria-live="polite">
                  {(localJanuaryPreview || savedJanuaryUrl) && !januaryPreviewError && !isRefreshingJanuaryPreview ? (
                    <Image
                      src={localJanuaryPreview || savedJanuaryUrl || ""}
                      alt={`Preview kalender Januari ${form.name}`}
                      width={480}
                      height={600}
                      unoptimized
                      onError={handleJanuaryPreviewError}
                      onLoad={() => setJanuaryPreviewError("")}
                    />
                  ) : (
                    <div className="admin-monthly-card__placeholder">
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                        <rect x="3" y="4" width="13" height="16" rx="1.5" />
                        <circle cx="7.5" cy="9" r="1.5" />
                        <path d="m4 17 4-4 3 3 2-2 3 3M19 6v7M15.5 9.5h7" />
                      </svg>
                      <span>{isRefreshingJanuaryPreview ? "Memperbarui preview…" : januaryPreviewError || (isLoadingJanuary ? "Memuat gambar…" : "Belum ada gambar")}</span>
                      {januaryPreviewError && savedJanuaryPath && !localJanuaryPreview && (
                        <button type="button" className="admin-monthly-card__retry" onClick={() => void refreshJanuaryPreview(true)} disabled={isRefreshingJanuaryPreview}>
                          Muat ulang preview
                        </button>
                      )}
                    </div>
                  )}
                </div>
                <div className="admin-monthly-card__controls">
                  <div className={`admin-cover-picker${isUploadingJanuary ? " admin-cover-picker--disabled" : ""}`}>
                    <input
                      ref={januaryInputRef}
                      id="design-january-file"
                      className="admin-cover-picker__input"
                      type="file"
                      accept="image/jpeg,image/png,image/webp,image/avif"
                      aria-describedby="january-file-help"
                      disabled={isUploadingJanuary}
                      onChange={(event) => {
                        const file = event.currentTarget.files?.[0] ?? null;
                        event.currentTarget.value = "";
                        void selectJanuaryFile(file);
                      }}
                    />
                    <label className="admin-cover-picker__ribbon" htmlFor="design-january-file">
                      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none">
                        <rect x="3" y="4" width="13" height="16" rx="1.5" />
                        <circle cx="7.5" cy="9" r="1.5" />
                        <path d="m4 17 4-4 3 3 2-2 3 3M19 6v7M15.5 9.5h7" />
                      </svg>
                      <span>PILIH FILE GAMBAR</span>
                      <span className="admin-cover-picker__arrow" aria-hidden="true">↗</span>
                    </label>
                  </div>
                  <small className="admin-monthly-card__help" id="january-file-help">JPEG, PNG, WebP, AVIF · Maksimal 10 MB</small>
                  <span className="admin-monthly-card__filename">{selectedJanuaryFile?.name ?? ""}</span>
                  <button
                    className="button button--dark"
                    type="button"
                    onClick={() => void uploadJanuaryImage()}
                    disabled={!selectedJanuaryFile || isUploadingJanuary || isLoadingJanuary}
                  >
                    {isUploadingJanuary ? "MENYIMPAN GAMBAR…" : savedJanuaryPath ? "GANTI & SIMPAN GAMBAR" : "SIMPAN GAMBAR"}
                    <span aria-hidden="true">↗</span>
                  </button>
                  <p className="admin-message admin-monthly-card__message" role="status" aria-live="polite">{januaryMessage}</p>
                </div>
              </article>
              <AdminMonthlyImageManager designId={editingId} />
            </div>
          </section>
        )}
        {editingId && <AdminPromotionalMaterialsPanel key={editingId} designId={editingId} />}
        <div className="admin-design-editor__actions">
          <div className="admin-design-editor__feedback">
            {hasUnsavedChanges && <span className="admin-design-editor__unsaved">Unsaved changes</span>}
            <p className="admin-message" aria-live="polite">{message}</p>
          </div>
          <button className="button button--dark" type="submit" disabled={isSaving || isUploadingCover}>
            {isSaving ? "Menyimpan…" : editingId ? "Update design" : "Buat design"} <span aria-hidden="true">↗</span>
          </button>
        </div>
      </form>

      <div className="admin-design-list-heading">
        <h3>Design library <span>({total})</span></h3>
        <button className="admin-text-button" type="button" onClick={startNewDesign} disabled={isUploadingCover}>+ Desain baru</button>
      </div>
      {isLoading ? <p className="admin-loading">Memuat desain…</p> : designs.length === 0 ? <p className="admin-section__intro">Belum ada desain di halaman ini.</p> : (
        <div className="admin-design-list">
          {designs.map((design) => (
            <article className="admin-design-row" key={design.id}>
              <div className="admin-design-row__info">
                <p className="admin-design-row__code">{design.design_code} · #{design.sort_order}</p>
                <h4>{design.name}</h4>
                <p className="admin-design-row__slug">/{design.slug}</p>
                {design.cover_image_path && <small>Cover tersimpan: {design.cover_image_path} · tidak dapat diubah pada tahap ini</small>}
              </div>
              <div className="admin-design-row__meta">
                <span className={`admin-design-status admin-design-status--${design.status}`}>{design.status}</span>
                <span className="admin-design-color" title={`Accent ${design.accent_color}`} style={{ backgroundColor: design.accent_color }} />
                <span className="admin-design-color" title={`Paper ${design.paper_color}`} style={{ backgroundColor: design.paper_color }} />
              </div>
              <div className="admin-design-row__actions">
                <label className="admin-design-status-control">
                  <span className="sr-only">Ubah status {design.name}</span>
                  <select value={design.status} onChange={(event) => void updateStatus(design, event.target.value as AdminDesignStatus)}>
                    <option value="draft">Draft</option>
                    <option value="published">Published</option>
                    <option value="hidden">Hidden</option>
                  </select>
                </label>
                <button className="admin-text-button" type="button" onClick={() => startEditing(design)} disabled={isUploadingCover}>Edit</button>
                <button className="admin-text-button admin-text-button--danger" type="button" onClick={() => void deleteDesign(design)}>Hapus</button>
              </div>
            </article>
          ))}
        </div>
      )}

      <nav className="admin-pagination" aria-label="Pagination design">
        <button className="admin-text-button" type="button" onClick={() => { setIsLoading(true); setOffset(Math.max(0, offset - PAGE_SIZE)); }} disabled={offset === 0 || isLoading}>← Sebelumnya</button>
        <span>{total === 0 ? "0" : `${offset + 1}–${Math.min(offset + designs.length, total)}`} dari {total}</span>
        <button className="admin-text-button" type="button" onClick={() => { setIsLoading(true); setOffset(offset + PAGE_SIZE); }} disabled={isLastPage || isLoading}>Berikutnya →</button>
      </nav>
    </section>
  );
}
