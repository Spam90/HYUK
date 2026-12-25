/**
 * BLOQUEADO INTENCIONALMENTE.
 *
 * El historial de migraciones local no coincide con el historial registrado
 * en el proyecto Supabase remoto. La lista histórica que utilizaba este script
 * no es una fuente fiable de migraciones pendientes y no debe ejecutarse.
 *
 * Antes de volver a habilitar cambios de esquema:
 * 1. Recuperar/reconstruir los SQL de todas las migraciones remotas faltantes.
 * 2. Comparar cada SQL con el esquema y las políticas actuales de producción.
 * 3. Reconciliar el historial con Supabase CLI en una rama/base de pruebas.
 * 4. Revisar el diff y obtener aprobación explícita antes de producción.
 *
 * Este archivo no realiza llamadas de red ni modifica la base de datos.
 */
console.error(
  '[HYUK] Migraciones bloqueadas: el historial local/remoto está desalineado. ' +
  'No se aplicará ningún SQL automáticamente. Reconciliar el historial primero.'
);
process.exitCode = 1;
