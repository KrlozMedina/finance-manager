
import { auth } from "@/auth";
import { redirect } from "next/navigation";
import InvitationAcceptanceClient from "./invitation-acceptance-client";

interface InvitationAcceptancePageProps {
  searchParams: Promise<{
    token?: string;
  }>;
}

export default async function InvitationAcceptancePage({
  searchParams,
}: InvitationAcceptancePageProps) {
  const { token } = await searchParams;

  if (!token) {
    return (
      <main>
        <h1>Invitación no válida</h1>
        <p>No se encontró el token de invitación.</p>
      </main>
    );
  }

  const session = await auth();

  if (!session?.user?.id) {
    const callbackUrl = `/invitations/accept?token=${encodeURIComponent(token)}`;

    redirect(`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`);
  }

  return <InvitationAcceptanceClient token={token} />;
}
