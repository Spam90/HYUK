import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service-role';
import { createAdminProductHandlers } from '@/lib/admin-product-handlers.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const handlers = createAdminProductHandlers({ createClient, createServiceClient });
export const POST = handlers.POST;
export const PATCH = handlers.PATCH;
export const DELETE = handlers.DELETE;
