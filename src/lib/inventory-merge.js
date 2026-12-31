import { mergePlan, resolveConflict } from './model';

export function reviewMerge(db, incoming) {
  const local = db.records(undefined, true);
  return {
    ...mergePlan(local, incoming.records(undefined, true)),
    revisions: new Map(local.map((r) => [r.id, r.revision])),
  };
}

export function applyReviewedMerge(db, incoming, plan, choices) {
  return db.transaction(() => {
    // Includes tombstones and absence: additions must not overwrite newly created records.
    const current = new Map(db.records(undefined, true).map((r) => [r.id, r.revision]));
    if (current.size !== plan.revisions.size) return false;
    for (const [id, revision] of plan.revisions) if (current.get(id) !== revision) return false;
    const resolved = plan.conflicts.map(({ local, incoming }) => {
      const choice = choices[local.id];
      if (!['local', 'incoming'].includes(choice))
        throw new Error('Review every conflict before merging.');
      return resolveConflict(local, incoming, choice);
    });
    incoming.attachments().forEach((a) => db.attach(a));
    for (const record of [...plan.updates, ...resolved]) db.put(record, true);
    return true;
  });
}
