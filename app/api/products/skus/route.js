import { createClient } from '@/lib/supabase/server';
import { createServiceClient } from '@/lib/supabase/service-role';
import { parseStock, parsePrice, parseText } from '@/lib/sku-validation.mjs';
import { createSkuRouteHandlers } from '@/lib/admin-sku-handlers.mjs';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const handlers = createSkuRouteHandlers({ createClient, createServiceClient, parseStock, parsePrice, parseText });
export const GET = handlers.GET;
export const POST = handlers.POST;
export const PUT = handlers.PUT;
export const DELETE = handlers.DELETE;
