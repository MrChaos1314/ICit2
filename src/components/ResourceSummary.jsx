import { useMemo } from 'react';
import ResourceIcon from './ResourceIcon';
import { resourceGroups } from '../lib/resources';

export default function ResourceSummary({ component, db, onPreview, onFiles }) {
  const groups = useMemo(
    () => resourceGroups(component, (id) => db.attachmentInfo(id)),
    [component, db],
  );
  if (!groups.length) return <span className="muted small">No resources</span>;
  return (
    <div className="resource-icons" role="group" aria-label={`Resources for ${component.name}`}>
      {groups.map((g) => {
        const count = g.files.length + g.links.length;
        const info = [
          g.files.length
            ? `${g.files.length} embedded ${g.files.length === 1 ? 'file' : 'files'}`
            : '',
          g.links.length ? `${g.links.length} web ${g.links.length === 1 ? 'link' : 'links'}` : '',
        ]
          .filter(Boolean)
          .join(' · ');
        return (
          <button
            key={g.kind}
            type="button"
            className={`resource-badge resource-${g.tone}`}
            title={`${g.label} · ${info}`}
            aria-label={`${g.label} for ${component.name}: ${info}`}
            onClick={() => (g.files.length ? onPreview(g.files[0].id) : onFiles())}
          >
            <ResourceIcon kind={g.kind} />
            {count > 1 && (
              <span className="resource-badge-count" aria-hidden="true">
                {count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
