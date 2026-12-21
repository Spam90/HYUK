// lib/ai-gate.js
// Gate server-side para las funciones de IA (generar catálogos/estilos).
// Regla de negocio v2: la IA es beneficio Pro (o trial de 28 días activo).
// Si no se puede verificar el perfil o su suscripción, el acceso se deniega.

import { canUseAiFeature } from './config/plan-access.mjs';

export async function hasAiFeatureAccess(supabase, userId) {
  try {
    const { data: profile, error } = await supabase
      .from('profiles')
      .select('plan_type, plan, trial_ends_at, subscription_status, plan_expires_at')
      .eq('id', userId)
      .maybeSingle();
    if (error || !profile) return false;
    return canUseAiFeature(profile);
  } catch {
    return false;
  }
}

export function aiUpgradeError() {
  return Response.json(
    {
      error:
        'La generación con IA es una función del plan Pro. Tu prueba de 28 días te da acceso; si ya venció, actualizá tu plan desde el panel.',
    },
    { status: 402 }
  );
}