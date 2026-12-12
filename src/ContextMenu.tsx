import { useEffect, useState, type MouseEvent, type ReactNode } from "react";

/** A right-click menu for one `target`. A click, Escape or leaving the window closes it. */
export function useContextMenu<T>() {
  const [menu, setMenu] = useState<{ x: number; y: number; target: T } | null>(null);
  const close = () => setMenu(null);

  useEffect(() => {
    if (!menu) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") close();
    }
    window.addEventListener("click", close);
    window.addEventListener("blur", close);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", close);
      window.removeEventListener("blur", close);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menu]);

  function open(e: MouseEvent, target: T) {
    e.preventDefault();
    e.stopPropagation();
    setMenu({ x: e.clientX, y: e.clientY, target });
  }

  return { menu, open, close };
}

export default function ContextMenu({ x, y, children }: { x: number; y: number; children: ReactNode }) {
  return (
    <div className="context-menu" style={{ top: y, left: x }} onClick={(e) => e.stopPropagation()}>
      {children}
    </div>
  );
}
