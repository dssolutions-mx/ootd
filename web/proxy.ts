import { NextResponse, type NextRequest } from 'next/server';
import { authMode, SESSION_COOKIE, verifySessionToken } from '@/lib/auth';

// First line of defense only: pages, server actions and the photo route check the session again themselves.
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const mode = authMode();
  const at = (path: string) => pathname === path;

  if (mode === 'open') return at('/login') || at('/setup') ? NextResponse.redirect(new URL('/', request.url)) : NextResponse.next();
  if (mode === 'unconfigured') return at('/setup') ? NextResponse.next() : NextResponse.redirect(new URL('/setup', request.url));

  const authed = verifySessionToken(request.cookies.get(SESSION_COOKIE)?.value, process.env.OOTD_PASSCODE!);
  if (at('/setup')) return NextResponse.redirect(new URL(authed ? '/' : '/login', request.url));
  if (at('/login')) return authed ? NextResponse.redirect(new URL('/', request.url)) : NextResponse.next();
  if (authed) return NextResponse.next();
  if (pathname.startsWith('/photo/')) return new NextResponse(null, { status: 401 });
  const login = new URL('/login', request.url);
  if (pathname !== '/') login.searchParams.set('next', pathname + search);
  return NextResponse.redirect(login);
}

export const config = {
  // Everything except build assets and the public files needed before login (icons, manifest).
  matcher: ['/((?!_next/static|_next/image|icons/|favicon\\.ico|manifest\\.webmanifest).*)'],
};
