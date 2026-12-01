"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import type { AdminDesign, AdminDesignInput, AdminDesignStatus } from "@/types/admin";

const PAGE_SIZE = 25;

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
  const editorRef = useRef<HTMLFormElement>(null);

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
  }

  function startEditing(design: AdminDesign) {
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
          {editingId && <button className="admin-text-button" type="button" onClick={startNewDesign}>Batal</button>}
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
        <div className="admin-design-editor__actions">
          <div className="admin-design-editor__feedback">
            {hasUnsavedChanges && <span className="admin-design-editor__unsaved">Unsaved changes</span>}
            <p className="admin-message" aria-live="polite">{message}</p>
          </div>
          <button className="button button--dark" type="submit" disabled={isSaving}>
            {isSaving ? "Menyimpan…" : editingId ? "Update design" : "Buat design"} <span aria-hidden="true">↗</span>
          </button>
        </div>
      </form>

      <div className="admin-design-list-heading">
        <h3>Design library <span>({total})</span></h3>
        <button className="admin-text-button" type="button" onClick={startNewDesign}>+ Desain baru</button>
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
                <button className="admin-text-button" type="button" onClick={() => startEditing(design)}>Edit</button>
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
