import Link from "next/link";
import { AdminLoginForm } from "@/components/admin-login-form";

export default function AdminLoginPage() {
  return (
    <main className="admin-page">
      <section className="admin-login" aria-labelledby="admin-login-title">
        <Link className="admin-back" href="/">← Kembali ke website</Link>
        <p className="eyebrow"><span className="label-rule" /> ABUMMA CONTENT STUDIO</p>
        <h1 id="admin-login-title">Admin <em>sign in.</em></h1>
        <p className="admin-intro">Masuk dengan akun yang sudah diberi akses Admin untuk mengelola konten website.</p>
        <AdminLoginForm />
      </section>
    </main>
  );
}
