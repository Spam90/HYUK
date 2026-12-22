'use client';

import { useState, useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { ExternalLink, LogOut, Settings, Home, ChevronRight } from 'lucide-react';
import { getDbStatus } from '@/lib/db-status';
import { isTrialActive } from '@/lib/config/plans';

const ROUTE_LABELS = {
  '/admin': 'Resumen',
  '/admin/customize': 'Personalizar',
  '/admin/ai-importer': 'Importador con IA',
  '/admin/products': 'Productos',
  '/admin/categories': 'Categorías',
  '/admin/orders': 'Pedidos',
  '/admin/analytics': 'Analíticas',
  '/admin/customers': 'Clientes',
  '/admin/marketing': 'Marketing',
  '/admin/qr-generator': 'Generador de QR',
  '/admin/flyer-maker': 'Creador de Flyers',
  '/admin/settings': 'Configuración',
};

/**
 * AdminHeader - barra superior consistente en TODAS las sub-rutas del panel.
 * Breadcrumb + "Volver al panel" + "Ver mi tienda" + Ajustes + Cerrar sesión.
 * Siempre accesible en móvil y desktop.
 */
export default function AdminHeader() {
  const pathname = usePathname();
  const [slug, setSlug] = useState(null);
  const [plan, setPlan] = useState(null);
  const [trialActive, setTrialActive] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [userInitials, setUserInitials] = useState('U');

  useEffect(() => {
    let cancelled = false;
        import('@/lib/supabase/client')
      .then(({ createClient }) => {
        const supabase = createClient();
        supabase.auth.getUser()
          .then(async ({ data }) => {
            const user = data?.user;
            if (!user || cancelled) return;
            try {
              if (user.email) setUserInitials(user.email.slice(0, 2).toUpperCase());
            } catch {
              /* ignorible: estado del header no disponible */
            }
            // slug/plan/trial del perfil: sondeamos primero (server-side) qué columnas
            // existen para NO pedir columnas inexistentes (evita 400 en consola).
            const db = await getDbStatus();
            if (cancelled) return;
            try {
              const cols = ['slug'];
              if (db.planColumn) cols.push(db.planColumn);
              if (db.trialEnds) cols.push('trial_ends_at');
              const { data: p } = await supabase
                .from('profiles')
                .select(cols.join(', '))
                .eq('id', user.id)
                .maybeSingle();
              if (cancelled) return;
              if (p?.slug) setSlug(p.slug);
              setTrialActive(isTrialActive(p?.trial_ends_at));
              // Sin columna de plan → mostramos 'free' (el CTA de upsell funciona igual).
              // Normalizar a minúscula: la BD pudo tener valores legacy "Pro" (capitalizado).
              setPlan(
                String(
                  (db.planColumn && p?.[db.planColumn]) ||
                  p?.plan_type ||
                  p?.plan ||
                  'free'
                ).toLowerCase()
              );
            } catch (err) {
              console.warn('[AdminHeader] No se pudieron cargar slug/plan del perfil:', err?.message);
            }
          })
          .catch((err) => {
            console.warn('[AdminHeader] getUser falló:', err?.message);
          });
      })
      .catch((err) => {
        console.warn('[AdminHeader] Cliente Supabase no disponible:', err?.message);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const label =
    Object.entries(ROUTE_LABELS)
      .sort((a, b) => b[0].length - a[0].length)
      .find(([k]) => pathname?.startsWith(k))?.[1] ||
    (pathname ? pathname.split('/').filter(Boolean).pop().replace(/-/g, ' ') : 'Panel');

  const isRoot = pathname === '/admin';

  const handleLogout = async () => {
    try {
      const { createClient } = await import('@/lib/supabase/client');
      await createClient().auth.signOut();
    } catch (e) {
      console.warn('[Logout]', e);
    }
    window.location.href = '/';
  };

  return (
    <header className="sticky top-0 z-40 border-b border-[#e4e9e3] bg-[#fbfcfa]/95 shadow-[0_5px_24px_-22px_rgba(18,42,29,0.5)] backdrop-blur-xl dark:border-zinc-800 dark:bg-[#101813]/95">
      <div className="mx-auto flex max-w-[1440px] items-center gap-2 px-4 py-3 sm:gap-4 sm:px-6 lg:px-10">
        <a href="/admin" className="flex shrink-0 items-center gap-2.5 rounded-xl pr-2 transition-opacity hover:opacity-80" aria-label="HYUK, ir al resumen">
          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#1d3827] text-white shadow-sm dark:bg-emerald-300 dark:text-[#122017]">
            <span className="text-sm font-black tracking-[-0.08em]">H.</span>
          </span>
          <span className="hidden min-[420px]:block">
            <span className="block text-[13px] font-extrabold leading-none tracking-[0.12em] text-[#1b2a20] dark:text-white">HYUK</span>
            <span className="mt-1 block text-[9px] font-semibold uppercase tracking-[0.16em] text-[#849087] dark:text-zinc-500">Workspace</span>
          </span>
        </a>
        <span className="hidden h-8 w-px bg-[#e3e9e2] dark:bg-zinc-800 sm:block" />
        {/* Breadcrumb */}
        <div className="flex min-w-0 items-center gap-1.5 text-xs text-[#87938a] dark:text-zinc-500">
          <Home className="w-4 h-4 shrink-0 hover:text-gray-700 dark:hover:text-gray-200" />
          <ChevronRight className="w-3 h-3 shrink-0 opacity-40" />
          <span className="truncate font-semibold capitalize text-[#27362c] dark:text-zinc-200">
            {isRoot ? 'Panel' : label}
          </span>
        </div>

        {/* Acciones */}
        <div className="ml-auto flex items-center gap-1.5 shrink-0">
          {trialActive && (
            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-black uppercase tracking-wide">
              ✨ Prueba Pro
            </span>
          )}
          {plan === 'free' && !trialActive && (
            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-100 dark:bg-amber-900/30 text-amber-700 dark:text-amber-300 text-[11px] font-black uppercase tracking-wide">
              ⚡ Plan Gratuito
            </span>
          )}
          {plan === 'free' && !trialActive && (
            <a
              href="/admin/settings"
              className="hidden md:inline-flex items-center px-2.5 py-2 rounded-lg text-amber-600 dark:text-amber-400 text-xs font-bold hover:bg-amber-500/10 transition-colors"
              title="Mejorar a Pro"
            >
              Mejorar a Pro
            </a>
          )}
          {plan === 'pro' && !trialActive && (
            <span className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-100 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-black uppercase tracking-wide">
              ✦ Plan Pro
            </span>
          )}
          {slug ? (
            <a
              href={typeof window !== 'undefined' && window.location.hostname.includes('localhost')
                ? `/${slug}`
                : `https://${slug}.hyuk.app`}
              target={typeof window !== 'undefined' && window.location.hostname.includes('localhost') ? undefined : '_blank'}
              rel="noopener noreferrer"
              title="Ver mi tienda"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500 text-white text-sm font-semibold hover:bg-emerald-600 transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span className="hidden md:inline">Ver mi tienda</span>
            </a>
          ) : (
            <a
              href="/admin/settings"
              title="Configura el slug de tu tienda para poder publicarla"
              className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-500/90 text-white text-sm font-semibold hover:bg-emerald-600 transition-colors"
            >
              <ExternalLink className="w-4 h-4" />
              <span className="hidden md:inline">Configurar tienda</span>
            </a>
          )}
          {/* Menú de usuario: Ajustes + Cerrar sesión (único lugar) */}
          <div className="relative">
            <button
              onClick={() => setMenuOpen((v) => !v)}
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              title="Menú de usuario"
              className="w-9 h-9 rounded-full bg-zinc-200 dark:bg-zinc-800 text-zinc-700 dark:text-zinc-200 text-xs font-bold flex items-center justify-center hover:bg-zinc-300 dark:hover:bg-zinc-700 transition-colors"
            >
              {userInitials}
            </button>
            {menuOpen && (
              <div role="menu" className="absolute right-0 top-11 z-50 w-44 rounded-xl bg-white dark:bg-zinc-900 border border-gray-200 dark:border-zinc-800 shadow-xl p-1.5">
                <a
                  href="/admin/settings"
                  role="menuitem"
                  onClick={() => setMenuOpen(false)}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-zinc-800 transition-colors"
                >
                  <Settings className="w-4 h-4" /> Ajustes
                </a>
                <button
                  onClick={() => { setMenuOpen(false); handleLogout(); }}
                  type="button"
                  role="menuitem"
                  className="w-full flex items-center gap-2 px-3 py-2 rounded-lg text-sm text-red-500 hover:bg-red-500/10 transition-colors"
                >
                  <LogOut className="w-4 h-4" /> Cerrar sesión
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
      <nav aria-label="Navegación del panel" className="border-t border-[#edf0ec] dark:border-zinc-800/80">
        <div className="mx-auto flex max-w-[1440px] gap-1 overflow-x-auto px-4 py-2 [scrollbar-width:none] sm:px-6 lg:px-10">
          {Object.entries(ROUTE_LABELS).map(([href, name]) => {
            const active = href === '/admin' ? pathname === href : pathname?.startsWith(href);
            return (
              <a
                key={href}
                href={href}
                aria-current={active ? 'page' : undefined}
                className={`relative shrink-0 rounded-lg px-3.5 py-2 text-[11px] font-semibold tracking-wide transition-colors ${active
                  ? 'bg-[#eaf3ec] text-[#245333] dark:bg-emerald-400/10 dark:text-emerald-300'
                  : 'text-[#78857c] hover:bg-[#f0f4ef] hover:text-[#24382a] dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-white'}`}
              >
                {name}
              </a>
            );
          })}
        </div>
      </nav>
    </header>
  );
}