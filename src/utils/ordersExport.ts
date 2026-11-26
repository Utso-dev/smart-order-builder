import type { StoredOrder } from '../types/domain';

export interface OrdersExportDocument {
  schemaVersion: 1;
  currency: 'BDT';
  exportedAt: string;
  orders: StoredOrder[];
}

export function buildOrdersExportPayload(
  orders: StoredOrder[],
  exportedAt: string,
): OrdersExportDocument {
  return {
    schemaVersion: 1,
    currency: 'BDT',
    exportedAt,
    orders,
  };
}

export function serializeOrdersExport(
  orders: StoredOrder[],
  exportedAt: string,
): string {
  return JSON.stringify(buildOrdersExportPayload(orders, exportedAt), null, 2);
}

export function downloadOrdersJson(
  orders: StoredOrder[],
  exportedAt: string,
): void {
  const json = serializeOrdersExport(orders, exportedAt);
  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = 'orders.json';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
