"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AdminDesignManager } from "@/components/admin-design-manager";
import type { AdminSiteContent } from "@/types/admin";

type DashboardMode = "checking" | "editing" | "error";
type TextField = Exclude<keyof AdminSiteContent, "collectionYear">;
type ContentField = { key: TextField; label: string; multiline?: boolean; wide?: boolean };

const CONTENT_SECTIONS: { number: string; heading: string; fields: ContentField[] }[] = [
  {
    number: "01",
    heading: "Brand & collection",
    fields: [
      { key: "brandName", label: "Brand name" },
      { key: "collectionEyebrow", label: "Collection eyebrow" },
      { key: "collectionTitle", label: "Collection title" },
      { key: "collectionDescription", label: "Collection description", multiline: true },
      { key: "collectionNote", label: "Collection note", multiline: true, wide: true },
    ],
  },
  {
    number: "02",
    heading: "Homepage hero",
    fields: [
      { key: "homeHeadline", label: "Homepage headline", multiline: true, wide: true },
      { key: "homeSubtitle", label: "Homepage subtitle" },
      { key: "heroCtaLabel", label: "Hero CTA label" },
      { key: "heroDescription", label: "Hero description", multiline: true, wide: true },
      { key: "heroTagline", label: "Hero tagline" },
      { key: "heroVisualIndex", label: "Hero visual index" },
      { key: "heroVisualCaption", label: "Hero visual caption", wide: true },
    ],
  },
  {
    number: "03",
    heading: "About, captions & footer",
    fields: [
      { key: "aboutTitle", label: "About title" },
      { key: "aboutEyebrow", label: "About eyebrow" },
      { key: "aboutDescription", label: "About description", multiline: true, wide: true },
      { key: "aboutCtaLabel", label: "About CTA label" },
      { key: "calendarArtworkCaption", label: "Calendar artwork caption" },
      { key: "calendarMaterialCaption", label: "Calendar material caption" },
      { key: "footerTagline", label: "Footer tagline", wide: true },
    ],
  },
  {
    number: "04",
    heading: "Navigation labels",
    fields: [
      { key: "navHomeLabel", label: "Home label" },
      { key: "navCollectionLabel", label: "Collection label" },
      { key: "navAboutLabel", label: "About label" },
      { key: "designCtaLabel", label: "Design CTA label" },
    ],
  },
];

export function AdminDashboard() {
  const router = useRouter();
  const [mode, setMode] = useState<DashboardMode>("checking");
  const [content, setContent] = useState<AdminSiteContent | null>(null);
  const [message, setMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/content", { cache: "no-store" })
      .then(async (response) => {
        if (!active) return;
        if (response.ok) {
          setContent((await response.json()) as AdminSiteContent);
          setMode("editing");
        } else if (response.status === 401 || response.status === 403) {
          router.replace("/admin/login");
        } else {
          const result = (await response.json().catch(() => ({}))) as { error?: string };
          setMessage(result.error || "Konten Supabase belum dapat dimuat.");
          setMode("error");
        }
      })
      .catch(() => {
        if (active) {
          setMessage("Tidak dapat menghubungi server. Coba muat ulang halaman.");
          setMode("error");
        }
      });
    return () => { active = false; };
  }, [router]);

  function updateField<K extends keyof AdminSiteContent>(field: K, value: AdminSiteContent[K]) {
    setContent((current) => current ? { ...current, [field]: value } : current);
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!content) return;
    setIsSaving(true);
    setMessage("");
    try {
      const response = await fetch("/api/admin/content", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(content),
      });
      const result = (await response.json().catch(() => ({}))) as { error?: string };
      if (!response.ok) {
        setMessage(result.error || "Konten belum berhasil disimpan.");
        if (response.status === 401 || response.status === 403) router.replace("/admin/login");
        return;
      }
      setMessage("Konten tersimpan di Supabase. Website publik masih menggunakan data SQLite sampai tahap cutover disetujui.");
    } catch {
      setMessage("Koneksi terputus. Perubahan belum tersimpan.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleLogout() {
    try {
      const response = await fetch("/api/admin/session", { method: "DELETE", cache: "no-store" });
      if (!response.ok) throw new Error("Logout request failed");
      setContent(null);
      router.replace("/admin/login");
      router.refresh();
    } catch {
      setMessage("Logout belum berhasil. Periksa koneksi lalu coba lagi.");
    }
  }

  if (mode === "checking") {
    return <main className="admin-page"><p className="admin-loading">Memeriksa sesi admin…</p></main>;
  }

  if (!content) {
    return <main className="admin-page"><p className="admin-message" role="alert">{message || "Konten belum dapat dimuat."}</p></main>;
  }

  return (
    <main className="admin-page">
      <div className="admin-shell">
        <header className="admin-topbar">
          <Link className="admin-back" href="/">← Lihat website publik</Link>
          <button className="admin-logout" type="button" onClick={handleLogout}>Keluar</button>
        </header>
        <div className="admin-title-row">
          <div>
            <p className="eyebrow"><span className="label-rule" /> ABUMMA CONTENT STUDIO</p>
            <h1>Website <em>content.</em></h1>
            <p className="admin-intro">Kelola konten dan desain yang tersimpan di Supabase.</p>
          </div>
          <span className="admin-status"><i /> Tersimpan di Supabase</span>
        </div>

        <form className="admin-form" onSubmit={handleSave}>
          {CONTENT_SECTIONS.slice(0, 1).map((section) => (
            <section className="admin-section" aria-labelledby={`admin-section-${section.number}`} key={section.number}>
              <div className="admin-section__heading"><span>{section.number}</span><h2 id={`admin-section-${section.number}`}>{section.heading}</h2></div>
              <div className="admin-fields admin-fields--two">
                <div className="admin-field">
                  <label htmlFor="collection-year">Tahun koleksi</label>
                  <input id="collection-year" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={content.collectionYear} onChange={(event) => updateField("collectionYear", event.target.value)} required />
                </div>
                {section.fields.map((field) => (
                  <div className={`admin-field${field.wide ? " admin-field--wide" : ""}`} key={field.key}>
                    <label htmlFor={field.key}>{field.label}</label>
                    {field.multiline
                      ? <textarea id={field.key} rows={3} value={content[field.key]} onChange={(event) => updateField(field.key, event.target.value)} required={field.key === "brandName"} />
                      : <input id={field.key} value={content[field.key]} onChange={(event) => updateField(field.key, event.target.value)} required={field.key === "brandName"} />}
                    {field.key === "collectionTitle" && <small>Gunakan <code>{"{year}"}</code> agar mengikuti tahun koleksi.</small>}
                  </div>
                ))}
              </div>
            </section>
          ))}

          {CONTENT_SECTIONS.slice(1).map((section) => (
            <section className="admin-section" aria-labelledby={`admin-section-${section.number}`} key={section.number}>
              <div className="admin-section__heading"><span>{section.number}</span><h2 id={`admin-section-${section.number}`}>{section.heading}</h2></div>
              <div className="admin-fields admin-fields--two">
                {section.fields.map((field) => (
                  <div className={`admin-field${field.wide ? " admin-field--wide" : ""}`} key={field.key}>
                    <label htmlFor={field.key}>{field.label}</label>
                    {field.multiline
                      ? <textarea id={field.key} rows={3} value={content[field.key]} onChange={(event) => updateField(field.key, event.target.value)} required={field.key === "brandName"} />
                      : <input id={field.key} value={content[field.key]} onChange={(event) => updateField(field.key, event.target.value)} required={field.key === "brandName"} />}
                  </div>
                ))}
              </div>
            </section>
          ))}

          <section className="admin-section" aria-labelledby="admin-image-heading">
            <div className="admin-section__heading"><span>05</span><h2 id="admin-image-heading">Product image</h2></div>
            <p className="admin-section__intro">Path hero image tetap dipertahankan. Pengelolaan gambar dan Storage belum termasuk tahap ini.</p>
          </section>

          <div className="admin-savebar">
            <p className="admin-message" aria-live="polite">{message}</p>
            <button className="button button--dark" type="submit" disabled={isSaving}>
              {isSaving ? "Menyimpan…" : "Simpan konten"} <span aria-hidden="true">↗</span>
            </button>
          </div>
        </form>

        <AdminDesignManager />
      </div>
    </main>
  );
}
