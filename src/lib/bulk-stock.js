import { stockSnapshot } from './counting';

export function emptyStock(stock) {
  return { ...stock, count: 0, ...(stock.mode === 'level' ? { level: 'Empty' } : {}) };
}

export function markOutOfStock(db, reviewed) {
  if (!reviewed.length) throw new Error('Select at least one component.');
  const current = new Map(db.records('component').map((c) => [c.id, c]));
  const selected = [...new Map(reviewed.map((c) => [c.id, c])).values()].map((before) => {
    const now = current.get(before.id);
    if (
      !now ||
      JSON.stringify(stockSnapshot(now.stock)) !== JSON.stringify(stockSnapshot(before.stock))
    )
      throw new Error(
        'A selected component was removed or its stock changed. Close this review and select the parts again.',
      );
    return now;
  });
  return db.transaction(() => {
    let updated = 0;
    for (const c of selected) {
      const stock = emptyStock(c.stock);
      if (JSON.stringify(stock) !== JSON.stringify(c.stock)) {
        db.put({ ...c, stock });
        updated++;
      }
    }
    return updated;
  });
}
