import { Suspense } from "react";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import { AdminDashboard } from "@/components/admin-dashboard";
import { getAdminAccess } from "@/lib/supabase/admin";

async function ProtectedAdminDashboard() {
  await connection();
  const access = await getAdminAccess();
  if (access !== "admin") redirect("/admin/login");
  return <AdminDashboard />;
}

export default function AdminPage() {
  return (
    <Suspense fallback={<main className="admin-page"><p className="admin-loading">Memeriksa akses admin…</p></main>}>
      <ProtectedAdminDashboard />
    </Suspense>
  );
}
