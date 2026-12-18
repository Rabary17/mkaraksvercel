import type { Metadata } from "next";
import { requireAdminPage } from "@/lib/admin";
import { AdminNav } from "@/components/admin/AdminNav";

export const metadata: Metadata = { title: "Backoffice", robots: { index: false, follow: false } };
export const dynamic = "force-dynamic";

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const admin = await requireAdminPage();
  return (
    <div className="min-h-dvh bg-cream md:flex">
      <AdminNav email={admin.email} />
      <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-6 pb-28 md:px-10 md:py-10">{children}</main>
    </div>
  );
}
