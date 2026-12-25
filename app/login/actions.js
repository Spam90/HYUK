'use server';

import { cookies } from 'next/headers';
import { createServerClient } from '@supabase/ssr';
import { ensureProfileForUser } from '@/lib/auth/ensure-profile.mjs';

/**
 * Login a través de Server Action usando las opciones de cookie emitidas por
 * @supabase/ssr. La duración efectiva sigue las reglas de Supabase Auth.
 */
export async function login(email, password) {
  const cookieStore = cookies();

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,
    {
      cookies: {
        getAll() {
          return cookieStore.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
          cookieStore.set(name, value, options)
          );
        },
      },
    }
  );

  const { data, error } = await supabase.auth.signInWithPassword({ email, password });

  if (error) {
    console.error('[Login] Error de autenticación:', error.message);
    return { error: error.message };
  }

  try {
    const profileState = await ensureProfileForUser(supabase, data.user);
    return { success: true, needsOnboarding: profileState.needsOnboarding };
  } catch (profileError) {
    console.error('[Login] No se pudo preparar el perfil:', profileError.message);
    await supabase.auth.signOut();
    return { error: 'No se pudo preparar tu cuenta. Inténtalo de nuevo o contacta al soporte.' };
  }
}