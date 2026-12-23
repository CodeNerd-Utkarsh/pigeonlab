/** PigeonLab mark: a pigeon in profile, with the violet-green sheen on its neck (FR-UI-5). */
export const PIGEON_BODY =
  'M3 23 L8 20 C9 14 14 12 18 13 C18 9 20 6 23.5 6 C27 6 29 8.5 28.8 11 L31 12.2 L28.5 13 ' +
  'C28 17 26 21 21 24 C17 26.5 11 26.5 8 24.5 Z';
export const PIGEON_WING = 'M10.5 18.5 C13.5 16 18.5 16 21 19.5 C18 21.5 13.5 21.5 10.5 18.5 Z';
export const PIGEON_SHEEN = 'M19.4 13.6 C21.6 15.6 25.4 15.6 27.7 13.4';

interface LogoProps {
  size?: number;
  /** Accessible name. Pass `null` when a visible label already names it. */
  title?: string | null;
}

export function Logo({ size = 24, title = 'PigeonLab' }: LogoProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title ?? undefined}
    >
      {title ? <title>{title}</title> : null}
      <path d={PIGEON_BODY} fill="var(--color-accent)" />
      <path d={PIGEON_WING} fill="var(--color-accent-text)" opacity="0.35" />
      <path
        d={PIGEON_SHEEN}
        fill="none"
        stroke="var(--color-sheen)"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="25" cy="9.8" r="1.15" fill="var(--color-surface)" />
    </svg>
  );
}
