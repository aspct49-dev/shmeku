'use client';

import { useState } from 'react';

import { CopyIcon } from './icons';

/** The referral code as a gold pill: click to copy. */
export function CopyCode({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard is unavailable in insecure contexts and some browsers. The
      // code is on screen regardless, so failing quietly is the right outcome.
    }
  }

  return (
    <button type="button" className="code-pill" onClick={copy} aria-label={`Copy referral code ${code}`}>
      <CopyIcon />
      {code}
      <span className="code-pill-state" aria-live="polite">
        {copied ? 'Copied' : ''}
      </span>
    </button>
  );
}
