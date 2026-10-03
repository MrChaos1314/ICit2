import { isLow, stockLabel } from './model';

export function localDate(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}
export function stockWarning(component) {
  if (!isLow(component)) return null;
  const { mode, count, level, lowAt } = component.stock;
  return {
    key: 'stock',
    signature: JSON.stringify(['stock', mode, mode === 'exact' ? count : level, lowAt]),
    messages: [
      `Your stock is low: ${stockLabel(component)}${mode === 'exact' ? ` (warning threshold: ${lowAt})` : ''}.`,
    ],
  };
}
export function supplierWarning(data) {
  if (!data || (!data.checkedAt && !data.error)) return null;
  const messages = [];
  if (data.error) messages.push(`Refresh failed: ${data.error}`);
  if (data.image?.error) messages.push(`Image download failed: ${data.image.error}`);
  if (data.checkedAt) {
    if (
      data.quantity === 0 ||
      !['In stock', 'Online only', 'In-store only'].includes(data.availability)
    )
      messages.push(
        `Supplier availability: ${data.availability || 'Unknown'}${data.quantity === 0 ? ' · 0 available' : ''}.`,
      );
    if (data.quantity == null)
      messages.push('The supplier did not report an unambiguous quantity.');
  }
  if (!messages.length) return null;
  return {
    key: `supplier:${data.provider}`,
    // Rechecking identical data does not undo an acknowledgment; changed facts do.
    signature: JSON.stringify([
      data.provider,
      data.sourceKey || data.url,
      data.availability || '',
      data.quantity ?? null,
      data.error || '',
      ...(data.image?.error ? [data.image.url, data.image.error] : []),
    ]),
    messages,
  };
}
export function warningState(warning, resolutions = {}, today = localDate()) {
  const resolution = warning && resolutions?.[warning.key];
  if (!warning || !resolution || resolution.signature !== warning.signature)
    return { status: 'active' };
  if (resolution.mode === 'accepted') return { status: 'accepted', resolution };
  if (resolution.mode === 'later' && resolution.date > today)
    return { status: 'later', resolution };
  return { status: 'active', resolution, expired: resolution.mode === 'later' };
}
export function resolveWarning(warning, action, today = localDate()) {
  if (!warning) throw new Error('This warning no longer applies.');
  if (action.mode === 'clear') return null;
  if (!['accepted', 'later'].includes(action.mode))
    throw new Error('Choose Accept or an expected availability date.');
  if (action.mode === 'later') {
    const date = action.date;
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(date || '') ||
      localDate(new Date(`${date}T12:00:00`)) !== date ||
      date <= today
    )
      throw new Error('Choose a valid availability date after today.');
  }
  return {
    signature: warning.signature,
    mode: action.mode,
    ...(action.mode === 'later' ? { date: action.date } : {}),
    updatedAt: new Date().toISOString(),
  };
}
export function needsRestock(component, today = localDate()) {
  const warning = stockWarning(component);
  return (
    !!warning && warningState(warning, component.warningResolutions, today).status === 'active'
  );
}
export function reconcileWarningResolutions(record) {
  if (!record.warningResolutions) return record;
  const warnings = [
    stockWarning(record),
    ...Object.values(record.supplierData || {}).map(supplierWarning),
  ].filter(Boolean);
  return {
    ...record,
    warningResolutions: Object.fromEntries(
      Object.entries(record.warningResolutions).filter(
        ([key, resolution]) =>
          resolution && warnings.some((w) => w.key === key && w.signature === resolution.signature),
      ),
    ),
  };
}
