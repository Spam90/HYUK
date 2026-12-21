function safeNumber(value) {
  const number = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function publicItem(item) {
  if (!item || typeof item !== 'object' || Array.isArray(item)) return null;

  const name = item.product_name_snapshot ?? item.product_name ?? item.name;
  const quantity = safeNumber(item.quantity);
  const price = safeNumber(
    item.unit_price_snapshot ?? item.unit_price ?? item.price
  );

  if (
    typeof name !== 'string' ||
    !name.trim() ||
    quantity === null ||
    !Number.isInteger(quantity) ||
    quantity < 1 ||
    price === null
  ) {
    return null;
  }

  return {
    name: name.trim().slice(0, 200),
    quantity,
    price,
  };
}

/**
 * Exposes only the fields rendered by the public tracking page.
 * Prefer database snapshots; use legacy JSON only for old order formats.
 */
export function projectPublicOrderItems(orderItems, legacyItems) {
  if (Array.isArray(orderItems) && orderItems.length > 0) {
    return orderItems.map(publicItem).filter(Boolean);
  }

  if (!Array.isArray(legacyItems)) return [];
  return legacyItems.map(publicItem).filter(Boolean);
}
