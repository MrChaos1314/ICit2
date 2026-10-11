import { ChevronDown } from 'lucide-react';

export default function SidebarGroup({ id, title, badge, children, collapsed, onToggle }) {
  return (
    <section className="sidebar-group">
      <h2>
        <button
          className="sidebar-group-toggle"
          aria-expanded={!collapsed}
          aria-controls={`sidebar-${id}`}
          onClick={onToggle}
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
