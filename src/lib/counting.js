export function stockSnapshot(stock) {
  return stock.mode === 'exact'
    ? { mode: 'exact', count: stock.count }
    : { mode: 'level', level: stock.level };
}
const day = (date = new Date()) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
export function checkCount(component, date = day(), today = day(), estimated = false) {
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
    day(new Date(`${date}T12:00:00`)) !== date ||
    date > today
  )
    throw new Error('Choose a valid count date on or before today.');
  if (component.stock.mode === 'level' && component.stock.level === 'Unknown')
    throw new Error('Choose an observed stock level before confirming a check.');
  return {
    ...component,
    countCheck: {
      ...component.countCheck,
      id: crypto.randomUUID(),
      confidence: component.stock.mode === 'exact' && !estimated ? 'verified' : 'estimated',
      date,
      stock: stockSnapshot(component.stock),
      intervalDays: component.countCheck?.intervalDays ?? 90,
    },
  };
}
export function validateCountCheck(check) {
  if (!check) return;
  if (
    !['verified', 'estimated', 'unverified'].includes(check.confidence) ||
    !Number.isSafeInteger(check.intervalDays) ||
    check.intervalDays < 1 ||
    check.intervalDays > 3650
  )
    throw new Error('Count confidence needs a valid status and a recheck interval of 1–3650 days.');
  if (
    check.date &&
    (!/^\d{4}-\d{2}-\d{2}$/.test(check.date) ||
      day(new Date(`${check.date}T12:00:00`)) !== check.date)
  )
    throw new Error('Invalid physical count date.');
  if (check.confidence !== 'unverified' && (!check.date || !check.stock || !check.id))
    throw new Error('Confirm a physical count before marking it checked.');
}
// A quantity edit is not evidence that somebody physically counted the parts.
export function reconcileCountCheck(record, previous) {
  const changed =
    previous &&
    JSON.stringify(stockSnapshot(record.stock)) !== JSON.stringify(stockSnapshot(previous.stock));
  if (changed && record.countCheck?.id === previous.countCheck?.id && record.countCheck)
    return { ...record, countCheck: { ...record.countCheck, confidence: 'unverified' } };
  return record;
}
export function countStatus(component, today = day()) {
  const check = component.countCheck;
  if (!check?.date)
    return {
      label:
        component.stock.mode === 'level' && component.stock.level !== 'Unknown'
          ? 'Estimated · never checked'
          : 'Unverified count',
      needsCheck: true,
    };
  const age = Math.floor(
    (Date.parse(`${today}T12:00:00Z`) - Date.parse(`${check.date}T12:00:00Z`)) / 86400000,
  );
  const changed =
    check.confidence === 'unverified' ||
    JSON.stringify(stockSnapshot(component.stock)) !== JSON.stringify(check.stock);
  const overdue = age >= (check.intervalDays ?? 90);
  return {
    label: changed
      ? 'Changed since count'
      : overdue
        ? 'Count check overdue'
        : check.confidence === 'verified'
          ? 'Verified count'
          : component.stock.mode === 'exact'
            ? 'Estimated count'
            : 'Estimated level',
    needsCheck: changed || overdue,
    date: check.date,
    overdue,
    confidence: check.confidence,
  };
}
