import type { ReactNode } from 'react';

// Same drawing rules as components/icons.tsx (24 grid, 1.5 stroke, round joins).
const Icon = ({ children }: { children: ReactNode }) => (
  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {children}
  </svg>
);

/** A grey card: the white reference. */
export const CalibrateIcon = () => (
  <Icon>
    <rect x="4.5" y="4.5" width="15" height="15" rx="1.5" />
    <path d="M19.5 4.5v15h-15Z" fill="currentColor" fillOpacity={0.25} />
  </Icon>
);

export const DropperIcon = () => (
  <Icon>
    <path d="M19.4 4.6a2.1 2.1 0 0 0-3 0L14 7l-1-1-1.5 1.5 5 5L18 11l-1-1 2.4-2.4a2.1 2.1 0 0 0 0-3Z" />
    <path d="M12.5 8.5 5.6 15.4 5 19l3.6-.6 6.9-6.9" />
  </Icon>
);

export const CameraIcon = () => (
  <Icon>
    <path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2L9 5h6l1.5 2h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5Z" />
    <circle cx="12" cy="12.5" r="3.5" />
  </Icon>
);

export const ImageIcon = () => (
  <Icon>
    <rect x="4" y="5" width="16" height="14" rx="1.5" />
    <circle cx="9" cy="10" r="1.5" />
    <path d="m20 16-4.5-4.5L7 19" />
  </Icon>
);

export const TorchIcon = () => (
  <Icon>
    <path d="M13 3 6 13.5h5L10 21l7-10.5h-5L13 3Z" />
  </Icon>
);
