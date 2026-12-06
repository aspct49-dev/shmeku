'use client';

import { useRef, type ReactNode } from 'react';

import { InfoIcon } from './icons';

/** The "Leaderboard rules" button, and the rules it opens. */
export function RulesDialog({ children }: { children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);

  return (
    <>
      <button type="button" className="rules-button" onClick={() => dialog.current?.showModal()}>
        <InfoIcon />
        Leaderboard rules
      </button>

      <dialog
        ref={dialog}
        className="rules"
        aria-labelledby="rules-title"
        // A click on the backdrop lands on the dialog element itself.
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
      >
        <div className="rules-body">
          <h2 id="rules-title">Leaderboard Rules</h2>
          {children}
          <form method="dialog">
            <button className="btn btn-primary" type="submit">
              Close
            </button>
          </form>
        </div>
      </dialog>
    </>
  );
}
