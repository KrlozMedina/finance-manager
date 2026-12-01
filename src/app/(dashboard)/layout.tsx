
import { auth } from "@/auth";
import { WorkspaceProvider } from "@/contexts/WorkspaceProvider";
import MainLayout from "@/components/layout/MainLayout";
import { SessionProvider } from "next-auth/react";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await auth();

  return (
    <SessionProvider session={session}>
      <WorkspaceProvider>
        <MainLayout>{children}</MainLayout>
      </WorkspaceProvider>
    </SessionProvider>
  );
}
