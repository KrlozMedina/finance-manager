
"use client";

import { signIn } from "next-auth/react";
import { useSearchParams } from "next/navigation";

export default function LoginForm() {
  const searchParams = useSearchParams();

  const callbackUrl =
    searchParams.get("callbackUrl") || "/dashboard";

  const safeCallbackUrl = callbackUrl.startsWith("/") &&
    !callbackUrl.startsWith("//")
    ? callbackUrl
    : "/dashboard";

  return (
    <button
      type="button"
      onClick={() =>
        signIn("google", {
          redirectTo: safeCallbackUrl,
        })
      }
    >
      Continuar con Google
    </button>
  );
}
