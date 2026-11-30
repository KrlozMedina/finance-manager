
import { auth } from "@/auth";

export default auth((request) => {
  const isAuthenticated = Boolean(request.auth);
  const { pathname, search } = request.nextUrl;

  const publicRoutes = ["/login", "/register"];
  const isInvitationRoute = pathname.startsWith("/invitations/");

  const isPublicRoute = publicRoutes.some(
    (route) =>
      pathname === route || pathname.startsWith(`${route}/`)
  );

  // Las invitaciones gestionan su propia autenticación.
  if (isInvitationRoute) {
    return;
  }

  // Proteger rutas privadas.
  if (!isAuthenticated && !isPublicRoute) {
    const callbackUrl = `${pathname}${search}`;

    const loginUrl = new URL("/login", request.nextUrl);
    loginUrl.searchParams.set("callbackUrl", callbackUrl);

    return Response.redirect(loginUrl);
  }

  // Evitar que usuarios autenticados vuelvan al login.
  if (isAuthenticated && isPublicRoute) {
    const callbackUrl = request.nextUrl.searchParams.get("callbackUrl");

    const destination =
      callbackUrl &&
      callbackUrl.startsWith("/") &&
      !callbackUrl.startsWith("//")
        ? callbackUrl
        : "/dashboard";

    return Response.redirect(new URL(destination, request.nextUrl));
  }
});

export const config = {
  matcher: [
    "/((?!api|_next/static|_next/image|favicon.ico|.*\\..*).*)",
  ],
};
