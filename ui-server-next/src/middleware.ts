import { NextRequest, NextResponse } from "next/server";
import { jwtVerify } from "jose";

/**
 * Next.js middleware — runs on every request before the page renders.
 * Protects /dashboard and /projects routes: redirects to /login if no valid JWT.
 */

const PROTECTED_PREFIXES = ["/dashboard", "/projects", "/editor"];
const PUBLIC_PATHS = ["/login", "/signup", "/forgot-password", "/", "/api"];

export async function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Pass through public paths and static assets
  if (
    PUBLIC_PATHS.some((p) => pathname.startsWith(p)) ||
    pathname.startsWith("/_next") ||
    pathname.includes(".")
  ) {
    return NextResponse.next();
  }

  const isProtected = PROTECTED_PREFIXES.some((prefix) =>
    pathname.startsWith(prefix)
  );

  if (!isProtected) return NextResponse.next();

  // Check token in localStorage via cookie (set by login page after auth)
  // or Authorization header for API calls
  const token =
    request.cookies.get("access_token")?.value ??
    request.headers.get("Authorization")?.replace("Bearer ", "");

  if (!token) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  try {
    const secret = new TextEncoder().encode(
      process.env.JWT_SECRET ?? "ABCDEFGHij"
    );
    await jwtVerify(token, secret);
    return NextResponse.next();
  } catch {
    // Token invalid or expired → redirect to login
    const response = NextResponse.redirect(new URL("/login", request.url));
    response.cookies.delete("access_token");
    return response;
  }
}

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico).*)",
  ],
};
