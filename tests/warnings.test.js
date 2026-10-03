import { describe, it, expect } from 'vitest';
import { newComponent } from '../src/lib/model';
import {
  localDate,
  stockWarning,
  supplierWarning,
  warningState,
  resolveWarning,
  needsRestock,
  reconcileWarningResolutions,
} from '../src/lib/warnings';

const lowPart = () => ({
  ...newComponent(),
  name: 'Low part',
  stock: { mode: 'exact', count: 2, lowAt: 5, level: 'Unknown' },
});
const unavailable = () => ({
  provider: 'LCSC',
  url: 'https://www.lcsc.com/product-detail/C1.html',
  availability: 'Out of stock',
  quantity: 0,
  checkedAt: '2026-10-03T12:00:00Z',
  error: '',
});
describe('warning preferences', () => {
  it('accepts exact and approximate stock warnings without changing stock', () => {
    for (const stock of [lowPart().stock, { mode: 'level', level: 'A few', count: 0, lowAt: 5 }]) {
      const c = { ...lowPart(), stock };
      expect(needsRestock(c)).toBe(true);
      c.warningResolutions = { stock: resolveWarning(stockWarning(c), { mode: 'accepted' }) };
      expect(needsRestock(c)).toBe(false);
      expect(c.stock).toEqual(stock);
      expect(needsRestock({ ...c, stock: { ...stock, count: 1, level: 'Empty' } })).toBe(true);
    }
  });
  it('pauses both warning types until the expected local calendar date, and allows clearing them', () => {
    for (const warning of [stockWarning(lowPart()), supplierWarning(unavailable())]) {
      const resolution = resolveWarning(
        warning,
        { mode: 'later', date: '2026-10-05' },
        '2026-10-03',
      );
      const resolutions = { [warning.key]: resolution };
      expect(warningState(warning, resolutions, '2026-10-04').status).toBe('later');
      expect(warningState(warning, resolutions, '2026-10-05')).toMatchObject({
        status: 'active',
        expired: true,
      });
      expect(warningState(warning, resolutions, '2026-10-06').status).toBe('active');
      expect(resolveWarning(warning, { mode: 'clear' })).toBeNull();
    }
    expect(localDate(new Date(2026, 9, 5, 0, 1))).toBe('2026-10-05');
  });
  it('rejects today, past dates, impossible dates and malformed dates', () => {
    for (const date of [
      '',
      '2026-10-03',
      '2026-10-02',
      '2027-02-30',
      '2026-13-02',
      '2026-1-5',
      'later',
    ]) {
      expect(() =>
        resolveWarning(stockWarning(lowPart()), { mode: 'later', date }, '2026-10-03'),
      ).toThrow('valid availability date');
    }
  });
  it('keeps identical checks acknowledged, but reports changed availability, quantity, source, or error', () => {
    const data = unavailable(),
      warning = supplierWarning(data);
    const resolutions = { [warning.key]: resolveWarning(warning, { mode: 'accepted' }) };
    expect(
      warningState(supplierWarning({ ...data, checkedAt: '2026-10-04T12:00:00Z' }), resolutions)
        .status,
    ).toBe('accepted');
    for (const patch of [
      { quantity: null },
      { availability: 'Backorder' },
      { url: `${data.url}?new-source` },
      { error: 'HTTP 403' },
    ]) {
      expect(warningState(supplierWarning({ ...data, ...patch }), resolutions).status).toBe(
        'active',
      );
    }
    expect(supplierWarning({ ...data, availability: 'In stock', quantity: 20 })).toBeNull();
    expect(
      supplierWarning({ ...data, availability: 'In stock', quantity: null }).messages.join(),
    ).toContain('unambiguous quantity');
    expect(supplierWarning({ provider: 'Mouser', error: 'HTTP 403' }).messages.join()).toContain(
      'HTTP 403',
    );
  });
  it('clears obsolete acknowledgments after recovery so a later recurrence is visible', () => {
    const c = lowPart(),
      data = unavailable();
    c.supplierData = { LCSC: data };
    c.warningResolutions = {
      stock: resolveWarning(stockWarning(c), { mode: 'accepted' }),
      'supplier:LCSC': resolveWarning(supplierWarning(data), { mode: 'accepted' }),
    };
    const recovered = reconcileWarningResolutions({
      ...c,
      stock: { ...c.stock, count: 20 },
      supplierData: { LCSC: { ...data, availability: 'In stock', quantity: 20 } },
    });
    expect(recovered.warningResolutions).toEqual({});
    expect(needsRestock({ ...c, warningResolutions: recovered.warningResolutions })).toBe(true);
    expect(warningState(supplierWarning(data), recovered.warningResolutions).status).toBe('active');
  });
});
