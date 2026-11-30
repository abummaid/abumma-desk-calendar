"use client";

import { useEffect, useState, type FormEvent } from "react";
import Link from "next/link";
import type { SiteContent } from "@/data/site-content";

type DashboardMode = "checking" | "login" | "editing";

export function AdminDashboard() {
  const [mode, setMode] = useState<DashboardMode>("checking");
  const [content, setContent] = useState<SiteContent | null>(null);
  const [password, setPassword] = useState("");
  const [message, setMessage] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    let active = true;
    fetch("/api/admin/content")
      .then(async (response) => {
        if (!active) return;
        if (response.ok) {
          setContent((await response.json()) as SiteContent);
          setMode("editing");
        } else {
          setMode("login");
        }
      })
      .catch(() => {
        if (active) {
          setMode("login");
          setMessage("Tidak dapat menghubungi server. Coba muat ulang halaman.");
        }
      });
    return () => { active = false; };
  }, []);

  async function handleLogin(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setMessage("");
    const response = await fetch("/api/admin/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ password }),
    });
    const result = (await response.json().catch(() => ({}))) as { error?: string };
    if (!response.ok) {
      setMessage(result.error || "Login belum berhasil.");
      return;
    }

    const contentResponse = await fetch("/api/admin/content");
    if (!contentResponse.ok) {
      setMessage("Sesi berhasil, tetapi konten belum dapat dimuat.");
      return;
    }
    setContent((await contentResponse.json()) as SiteContent);
    setMode("editing");
    setPassword("");
    setMessage("");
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
        if (response.status === 401) setMode("login");
        return;
      }
      setMessage("Perubahan tersimpan. Halaman publik akan menampilkan konten terbaru saat dibuka ulang.");
    } catch {
      setMessage("Koneksi terputus. Perubahan belum tersimpan.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleLogout() {
    await fetch("/api/admin/session", { method: "DELETE" });
    setContent(null);
    setMode("login");
    setMessage("Anda sudah keluar dari dashboard.");
  }

  if (mode === "checking") {
    return <main className="admin-page"><p className="admin-loading">Memeriksa sesi admin…</p></main>;
  }

  if (mode === "login") {
    return (
      <main className="admin-page">
        <section className="admin-login" aria-labelledby="admin-login-title">
          <Link className="admin-back" href="/">← Kembali ke website</Link>
          <p className="eyebrow"><span className="label-rule" /> ABUMMA CONTENT STUDIO</p>
          <h1 id="admin-login-title">Admin <em>sign in.</em></h1>
          <p className="admin-intro">Masuk untuk mengelola teks homepage dan judul desain kalender.</p>
          <form className="admin-form" onSubmit={handleLogin}>
            <label htmlFor="admin-password">Password admin</label>
            <input id="admin-password" type="password" autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required />
            <button className="button button--dark" type="submit">Masuk ke dashboard <span aria-hidden="true">↗</span></button>
            {message && <p className="admin-message" role="alert">{message}</p>}
          </form>
        </section>
      </main>
    );
  }

  if (!content) return null;

  function updateField<K extends keyof Omit<SiteContent, "products">>(field: K, value: SiteContent[K]) {
    setContent((current) => current ? { ...current, [field]: value } : current);
  }

  function updateProduct(index: number, field: "title" | "description", value: string) {
    setContent((current) => current ? {
      ...current,
      products: current.products.map((product, productIndex) => productIndex === index ? { ...product, [field]: value } : product),
    } : current);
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
            <h1>Homepage <em>content.</em></h1>
            <p className="admin-intro">Ubah konten, lalu simpan untuk memperbarui halaman publik.</p>
          </div>
          <span className="admin-status"><i /> Tersimpan di database lokal</span>
        </div>

        <form className="admin-form" onSubmit={handleSave}>
          <section className="admin-section" aria-labelledby="admin-brand-heading">
            <div className="admin-section__heading"><span>01</span><h2 id="admin-brand-heading">Brand &amp; collection</h2></div>
            <div className="admin-fields admin-fields--two">
              <div className="admin-field">
                <label htmlFor="brand-name">Brand name</label>
                <input id="brand-name" value={content.brandName} onChange={(event) => updateField("brandName", event.target.value)} required />
                <small>Tahun koleksi ditambahkan otomatis di website.</small>
              </div>
              <div className="admin-field">
                <label htmlFor="collection-year">Tahun koleksi</label>
                <input id="collection-year" inputMode="numeric" pattern="[0-9]{4}" maxLength={4} value={content.collectionYear} onChange={(event) => updateField("collectionYear", event.target.value)} required />
              </div>
              <div className="admin-field">
                <label htmlFor="collection-title">Collection title</label>
                <input id="collection-title" value={content.collectionTitle} onChange={(event) => updateField("collectionTitle", event.target.value)} required />
                <small>Gunakan <code>{"{year}"}</code> agar mengikuti tahun koleksi.</small>
              </div>
              <div className="admin-field admin-field--wide">
                <label htmlFor="collection-description">Collection description</label>
                <textarea id="collection-description" rows={2} value={content.collectionDescription} onChange={(event) => updateField("collectionDescription", event.target.value)} />
              </div>
            </div>
          </section>

          <section className="admin-section" aria-labelledby="admin-home-heading">
            <div className="admin-section__heading"><span>02</span><h2 id="admin-home-heading">Homepage hero</h2></div>
            <div className="admin-fields admin-fields--two">
              <div className="admin-field admin-field--wide">
                <label htmlFor="home-headline">Homepage headline</label>
                <textarea id="home-headline" rows={2} value={content.homeHeadline} onChange={(event) => updateField("homeHeadline", event.target.value)} required />
              </div>
              <div className="admin-field">
                <label htmlFor="home-subtitle">Homepage subtitle</label>
                <input id="home-subtitle" value={content.homeSubtitle} onChange={(event) => updateField("homeSubtitle", event.target.value)} />
              </div>
              <div className="admin-field">
                <label htmlFor="hero-cta">Hero CTA label</label>
                <input id="hero-cta" value={content.heroCtaLabel} onChange={(event) => updateField("heroCtaLabel", event.target.value)} required />
              </div>
              <div className="admin-field admin-field--wide">
                <label htmlFor="hero-description">Hero description</label>
                <textarea id="hero-description" rows={3} value={content.heroDescription} onChange={(event) => updateField("heroDescription", event.target.value)} />
              </div>
              <div className="admin-field admin-field--wide">
                <label htmlFor="hero-tagline">Hero tagline</label>
                <input id="hero-tagline" value={content.heroTagline} onChange={(event) => updateField("heroTagline", event.target.value)} />
              </div>
            </div>
          </section>

          <section className="admin-section" aria-labelledby="admin-about-heading">
            <div className="admin-section__heading"><span>03</span><h2 id="admin-about-heading">About &amp; footer</h2></div>
            <div className="admin-fields admin-fields--two">
              <div className="admin-field admin-field--wide">
                <label htmlFor="about-title">About title</label>
                <input id="about-title" value={content.aboutTitle} onChange={(event) => updateField("aboutTitle", event.target.value)} required />
              </div>
              <div className="admin-field admin-field--wide">
                <label htmlFor="about-description">About description</label>
                <textarea id="about-description" rows={4} value={content.aboutDescription} onChange={(event) => updateField("aboutDescription", event.target.value)} />
              </div>
              <div className="admin-field admin-field--wide">
                <label htmlFor="footer-tagline">Footer tagline</label>
                <input id="footer-tagline" value={content.footerTagline} onChange={(event) => updateField("footerTagline", event.target.value)} />
              </div>
            </div>
          </section>

          <section className="admin-section" aria-labelledby="admin-products-heading">
            <div className="admin-section__heading"><span>04</span><h2 id="admin-products-heading">Design titles &amp; descriptions</h2></div>
            <p className="admin-section__intro">Setiap desain memakai konstruksi produk yang sama. Ganti nama dan deskripsi tanpa mengubah source code.</p>
            <div className="admin-products">
              {content.products.map((product, index) => (
                <fieldset className="admin-product" key={product.id}>
                  <legend>DESIGN {String.fromCharCode(65 + index)}</legend>
                  <div className="admin-fields admin-fields--two">
                    <div className="admin-field">
                      <label htmlFor={`${product.id}-title`}>Product title</label>
                      <input id={`${product.id}-title`} value={product.title} onChange={(event) => updateProduct(index, "title", event.target.value)} required />
                    </div>
                    <div className="admin-field">
                      <label htmlFor={`${product.id}-description`}>Product description</label>
                      <textarea id={`${product.id}-description`} rows={2} value={product.description} onChange={(event) => updateProduct(index, "description", event.target.value)} />
                    </div>
                  </div>
                </fieldset>
              ))}
            </div>
          </section>

          <div className="admin-savebar">
            <p className="admin-message" aria-live="polite">{message}</p>
            <button className="button button--dark" type="submit" disabled={isSaving}>
              {isSaving ? "Menyimpan…" : "Simpan perubahan"} <span aria-hidden="true">↗</span>
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
