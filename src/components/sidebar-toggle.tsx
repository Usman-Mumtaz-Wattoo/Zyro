import { PanelLeftClose, PanelLeftOpen } from "lucide-react";
import styles from "./sidebar-toggle.module.css";

export function SidebarToggle({ expanded, controls, onClick, className }: {
  expanded: boolean;
  controls: string;
  onClick: () => void;
  className: string;
}) {
  const label = expanded ? "Collapse sidebar" : "Expand sidebar";
  const Icon = expanded ? PanelLeftClose : PanelLeftOpen;

  return <button
    type="button"
    className={`${styles.toggle} ${className}`}
    aria-label={label}
    title={label}
    aria-expanded={expanded}
    aria-controls={controls}
    onClick={onClick}
  >
    <Icon size={17} aria-hidden="true" />
  </button>;
}
