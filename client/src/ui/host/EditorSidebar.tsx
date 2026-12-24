import { type ReactNode, useEffect, useRef, useState } from "react";

export interface EditorSidebarSection {
  id: string;
  label: string;
  badge?: string;
}

export interface EditorLayoutProps {
  title: string;
  sections: EditorSidebarSection[];
  children: ReactNode;
}

export function EditorLayout({ title, sections, children }: EditorLayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activeId, setActiveId] = useState<string>(() => sections[0]?.id ?? "");
  const dragStartYRef = useRef<number | null>(null);

  useEffect(() => {
    if (sections.length > 0 && !sections.some((s) => s.id === activeId)) {
      setActiveId(sections[0]!.id);
    }
  }, [sections, activeId]);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mobileOpen]);

  const scrollToSection = (id: string) => {
    setActiveId(id);
    setMobileOpen(false);
    const el = document.getElementById(id);
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const activeSection = sections.find((s) => s.id === activeId) ?? sections[0];

  const handleDragStart = (clientY: number) => {
    dragStartYRef.current = clientY;
  };

  const handleDragEnd = (clientY: number) => {
    if (dragStartYRef.current === null) return;
    const delta = clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    if (!mobileOpen && delta < -24) {
      setMobileOpen(true);
    } else if (mobileOpen && delta > 24) {
      setMobileOpen(false);
    }
  };

  return (
    <div className="editor-with-sidebar">
      <aside className="editor-sidebar" aria-label={title}>
        <div className="editor-sidebar-title">{title}</div>
        <nav className="editor-sidebar-nav">
          {sections.map((section) => (
            <button
              key={section.id}
              type="button"
              className={`editor-sidebar-link ${activeId === section.id ? "active" : ""}`}
              onClick={() => scrollToSection(section.id)}
            >
              <span className="editor-sidebar-label">{section.label}</span>
              {section.badge && <span className="editor-sidebar-badge">{section.badge}</span>}
            </button>
          ))}
        </nav>
      </aside>

      <div className="editor-main-pane">{children}</div>

      <div className="sidebar-drag-bar-wrap no-print">
        <button
          type="button"
          className="sidebar-drag-bar"
          aria-expanded={mobileOpen}
          aria-label="Toggle section navigator"
          onClick={() => setMobileOpen((prev) => !prev)}
          onPointerDown={(e) => handleDragStart(e.clientY)}
          onPointerUp={(e) => handleDragEnd(e.clientY)}
        >
          <span className="sidebar-drag-handle" aria-hidden="true" />
          <span className="sidebar-drag-text">
            <strong>Sections</strong>
            {activeSection ? ` · ${activeSection.label}` : ""}
          </span>
          <span className="sidebar-drag-chevron" aria-hidden="true">
            {mobileOpen ? "▾" : "▴"}
          </span>
        </button>
      </div>

      {mobileOpen && (
        <div
          className="sidebar-drawer-backdrop no-print"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMobileOpen(false);
          }}
        >
          <div
            className="sidebar-drawer"
            role="dialog"
            aria-label={`${title} sections`}
            onPointerDown={(e) => handleDragStart(e.clientY)}
            onPointerUp={(e) => handleDragEnd(e.clientY)}
          >
            <div className="sidebar-drawer-header">
              <span className="sidebar-drag-handle" aria-hidden="true" />
              <div className="row-between" style={{ width: "100%" }}>
                <strong>{title}</strong>
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setMobileOpen(false)}
                >
                  Close
                </button>
              </div>
            </div>
            <nav className="editor-sidebar-nav">
              {sections.map((section) => (
                <button
                  key={section.id}
                  type="button"
                  className={`editor-sidebar-link ${activeId === section.id ? "active" : ""}`}
                  onClick={() => scrollToSection(section.id)}
                >
                  <span className="editor-sidebar-label">{section.label}</span>
                  {section.badge && <span className="editor-sidebar-badge">{section.badge}</span>}
                </button>
              ))}
            </nav>
          </div>
        </div>
      )}
    </div>
  );
}
