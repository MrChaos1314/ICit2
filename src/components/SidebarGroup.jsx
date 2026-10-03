import { useState } from 'react';
import { ChevronDown } from 'lucide-react';

export default function SidebarGroup({ id, title, badge, children }) {
  const key = `icit2-nav-${id}`;
  const [collapsed, setCollapsed] = useState(() => {
    try {
      return localStorage.getItem(key) === 'collapsed';
    } catch {
      return false;
    }
  });
  return (
    <section className="sidebar-group">
      <h2>
        <button
          className="sidebar-group-toggle"
          aria-expanded={!collapsed}
          aria-controls={`sidebar-${id}`}
          onClick={() => {
            const next = !collapsed;
            setCollapsed(next);
            try {
              localStorage.setItem(key, next ? 'collapsed' : 'expanded');
            } catch {
              /* This preference is optional when device storage is unavailable. */
            }
          }}
        >
          <ChevronDown size={14} className={collapsed ? 'collapsed' : ''} />
          <span className="sidebar-group-title">{title}</span>{' '}
          {badge && <span className="sidebar-group-badge">{badge}</span>}
        </button>
      </h2>
      <div id={`sidebar-${id}`} hidden={collapsed}>
        {children}
      </div>
    </section>
  );
}
