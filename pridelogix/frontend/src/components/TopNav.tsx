import { CalendarPlus, Clock, LayoutDashboard, WifiOff, Warehouse } from "lucide-react";
import type { RuntimeChangesResponse } from "../lib/schemas";

interface TopNavProps {
  currentPath: "/" | "/booking";
  onNavigate: (path: "/" | "/booking") => void;
  changes?: RuntimeChangesResponse;
  backendOffline: boolean;
}

function formatMytClock(iso?: string): string {
  if (!iso) return "MYT —";
  const m = iso.match(/^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/);
  if (!m) return iso;
  return `${m[1]} ${m[2]} MYT`;
}

export function TopNav({ currentPath, onNavigate, changes, backendOffline }: TopNavProps) {
  const handleLink = (e: React.MouseEvent<HTMLAnchorElement>, target: "/" | "/booking") => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    onNavigate(target);
  };

  return (
    <header className="masthead">
      <div className="masthead-inner">
        <a
          href="/"
          className="brand-block"
          onClick={(e) => handleLink(e, "/")}
          aria-label="PrideLogix home"
        >
          <span className="brand-mark" aria-hidden="true">
            <Warehouse size={18} strokeWidth={2.2} />
          </span>
          <span className="brand-name">PRIDELOGIX</span>
        </a>

        <nav className="nav-links" aria-label="Primary navigation">
          <a
            href="/"
            className="nav-link"
            aria-current={currentPath === "/" ? "page" : undefined}
            onClick={(e) => handleLink(e, "/")}
          >
            <LayoutDashboard size={15} aria-hidden="true" />
            Manager workspace
          </a>
          <a
            href="/booking"
            className="nav-link"
            aria-current={currentPath === "/booking" ? "page" : undefined}
            onClick={(e) => handleLink(e, "/booking")}
          >
            <CalendarPlus size={15} aria-hidden="true" />
            New booking
          </a>
        </nav>

        <div className="masthead-meta">
          <span className="meta-pill demo">Local warehouse system</span>
          {backendOffline ? (
            <span className="meta-pill offline" role="status">
              <WifiOff size={14} aria-hidden="true" />
              Local server offline
            </span>
          ) : (
            <span className="meta-pill tabular" title="Current Malaysia business time from local backend">
              <Clock size={14} aria-hidden="true" />
              {formatMytClock(changes?.as_of)}
            </span>
          )}
        </div>
      </div>
    </header>
  );
}
