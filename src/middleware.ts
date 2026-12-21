import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { evaluateMiddlewareAccess, isPublicExemptRoute } from '@/lib/auth/routeGuards';

export async function middleware(request: NextRequest) {
  let response = NextResponse.next({
    request: {
      headers: request.headers,
    },
  });

  const { pathname } = request.nextUrl;

  // Explicitly public pages living under protected prefixes (e.g. /student/signup, /teacher/invite)
  if (isPublicExemptRoute(pathname)) {
    return response;
  }

  const protectedPrefixes = ['/admin', '/owner', '/teacher', '/student'];
  const isProtectedRoute = protectedPrefixes.some((prefix) => pathname.startsWith(prefix));

  if (!isProtectedRoute) {
    return response;
  }

  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';

  const supabase = createServerClient(supabaseUrl, supabaseAnonKey, {
    cookies: {
      get(name: string) {
        return request.cookies.get(name)?.value;
      },
      set(name: string, value: string, options: CookieOptions) {
        request.cookies.set({
          name,
          value,
          ...options,
        });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({
          name,
          value,
          ...options,
        });
      },
      remove(name: string, options: CookieOptions) {
        request.cookies.set({
          name,
          value: '',
          ...options,
        });
        response = NextResponse.next({
          request: {
            headers: request.headers,
          },
        });
        response.cookies.set({
          name,
          value: '',
          ...options,
        });
      },
    },
  });

  // Check auth session
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    const decision = evaluateMiddlewareAccess({
      pathname,
      isAuthenticated: false,
      profile: null,
    });
    const loginUrl = new URL('/login', request.url);
    if (decision.action === 'redirect_login' && decision.redirectParam) {
      loginUrl.searchParams.set('redirect', decision.redirectParam);
    }
    return NextResponse.redirect(loginUrl);
  }

  // Fetch role & platform_role from profiles table
  const { data: profile } = await supabase
    .from('profiles')
    .select('role, platform_role, account_status, academy_id')
    .eq('id', user.id)
    .single();

  const decision = evaluateMiddlewareAccess({
    pathname,
    isAuthenticated: true,
    profile: profile || null,
  });

  if (decision.action === 'redirect_suspended') {
    const suspendedUrl = new URL('/login', request.url);
    suspendedUrl.searchParams.set('error', 'account_suspended');
    return NextResponse.redirect(suspendedUrl);
  }

  if (decision.action === 'redirect_unauthorized') {
    return NextResponse.redirect(new URL('/unauthorized', request.url));
  }

  return response;
}

export const config = {
  matcher: [
    '/admin/:path*',
    '/owner/:path*',
    '/teacher/:path*',
    '/student/:path*',
  ],
};
