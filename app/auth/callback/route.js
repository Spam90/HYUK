import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service-role';
import { NextResponse } from 'next/server';
import { ensureProfileForUser } from '@/lib/auth/ensure-profile.mjs';

export async function GET(request) {
  const requestUrl = new URL(request.url);
  const code = requestUrl.searchParams.get('code');
  const next = requestUrl.searchParams.get('next') || '/admin/customize';

  if (code) {
    const supabase = await createClient();
    const { error: exchangeError } = await supabase.auth.exchangeCodeForSession(code);

    if (!exchangeError) {
      const { data: { user }, error: userError } = await supabase.auth.getUser();
      if (userError || !user) {
        return NextResponse.redirect(new URL('/login?error=profile_user_missing', requestUrl.origin));
      }

      if (user && !userError) {
        const admin = createServiceClient();
        const db = admin || supabase;
        try {
          await ensureProfileForUser(db, user);
        } catch (profileError) {
          console.error('[auth/callback] No se pudo preparar el perfil:', profileError.message);
          return NextResponse.redirect(new URL('/login?error=profile_create_failed', requestUrl.origin));
        }
      }

      const safeNext = next.startsWith('/') && !next.startsWith('//') ? next : '/admin/customize';
      return NextResponse.redirect(new URL(safeNext, requestUrl.origin));
    }
  }

  return NextResponse.redirect(new URL('/login?error=auth_failed', requestUrl.origin));
}
