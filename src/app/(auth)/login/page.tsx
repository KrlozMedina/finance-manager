
import { Suspense } from "react";
import LoginForm from "./login-form";

export default function LoginPage() {
  return (
    <main>
      <h1>Finance Manager</h1>
      <p>Inicia sesión para administrar tus finanzas.</p>

      <Suspense fallback={<p>Cargando...</p>}>
        <LoginForm />
      </Suspense>
    </main>
  );
}
