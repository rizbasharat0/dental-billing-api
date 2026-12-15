import type { ReactNode } from 'react';

export function ErrorNote({ children }: { children: ReactNode }) {
  return children ? (
    <p className="note note-error" role="alert">
      {children}
    </p>
  ) : null;
}

export function Loading({ what }: { what: string }) {
  return <p className="muted" aria-live="polite">Loading {what}…</p>;
}
