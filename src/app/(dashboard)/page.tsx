import { auth } from "@/auth";
import HomeWelcome from "@/components/home/HomeWelcome";
import { redirect } from "next/navigation";

export default async function HomePage() {
  const session = await auth();

  if (!session?.user) {
    redirect("/login");
  }

  return (
    <main>
      <HomeWelcome
        user={{
          name: session.user.name ?? "Usuario",
          email: session.user.email ?? "",
          image: session.user.image ?? null,
        }}
      />
    </main>
  );
}