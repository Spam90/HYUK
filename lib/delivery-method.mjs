/**
 * Keep the public cart, database checkout trigger and Stripe verification
 * aligned when identifying home-delivery methods configured by a store.
 */
export function isHomeDeliveryMethod(method) {
  const normalized = String(method ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

  return ['domicilio', 'delivery', 'envio'].some((term) => normalized.includes(term));
}
