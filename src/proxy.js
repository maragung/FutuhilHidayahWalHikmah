import { NextResponse } from 'next/server';

// Proxy ringan (pengganti middleware pada Next.js 16) untuk halaman admin.
// HANYA mengecek KEBERADAAN cookie 'auth_token' (verifikasi signature JWT
// penuh tetap dilakukan oleh API di setiap request).
// Matcher hanya /admin/* — aset statis (/_next/*) dan API tidak tersentuh.
export default function proxy(request) {
  const { pathname } = request.nextUrl;

  // Halaman login sendiri tidak butuh cookie
  if (pathname === '/admin/login') {
    return NextResponse.next();
  }

  const hasToken = Boolean(request.cookies.get('auth_token')?.value);

  if (!hasToken) {
    const loginUrl = new URL('/admin/login', request.url);
    loginUrl.searchParams.set('redirect', pathname);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  matcher: ['/admin/:path*'],
};
