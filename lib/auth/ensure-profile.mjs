import { getTrialEndDate } from '../config/plans.js';

/**
 * Garantiza que un usuario autenticado tenga su perfil base.
 * También repara cuentas Auth antiguas que quedaron sin fila en public.profiles.
 */
export async function ensureProfileForUser(supabase, user) {
  if (!supabase || !user?.id) {
    throw new Error('Se necesita un cliente Supabase y un usuario autenticado.');
  }

  const { data: existing, error: readError } = await supabase
    .from('profiles')
    .select('id, slug, business_name')
    .eq('id', user.id)
    .maybeSingle();

  if (readError) {
    throw new Error(`No se pudo comprobar el perfil: ${readError.message}`);
  }

  if (existing) {
    return {
      created: false,
      needsOnboarding: !existing.slug || !existing.business_name,
    };
  }

  const fullName = String(user.user_metadata?.full_name || '').trim();
  const { error: insertError } = await supabase.from('profiles').insert({
    id: user.id,
    email: user.email || null,
    full_name: fullName || null,
    plan_type: 'free',
    trial_ends_at: getTrialEndDate().toISOString(),
    settings: {},
  });

  // Una creación concurrente puede ganar la carrera entre SELECT e INSERT.
  if (insertError && insertError.code !== '23505') {
    throw new Error(`No se pudo crear el perfil: ${insertError.message}`);
  }

  if (insertError?.code === '23505') {
    const { data: concurrentProfile, error: concurrentReadError } = await supabase
      .from('profiles')
      .select('id, slug, business_name')
      .eq('id', user.id)
      .maybeSingle();
    if (concurrentReadError) {
      throw new Error(`No se pudo comprobar el perfil creado en paralelo: ${concurrentReadError.message}`);
    }
    return {
      created: false,
      needsOnboarding: !concurrentProfile?.slug || !concurrentProfile?.business_name,
    };
  }

  return { created: true, needsOnboarding: true };
}
