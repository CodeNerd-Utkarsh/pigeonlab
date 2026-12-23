/** App shell layout (FR-UI-1): sidebar width, request/response split and its orientation. */

export type Orientation = 'below' | 'beside';

export interface Layout {
  /** Sidebar width in px. */
  sidebarWidth: number;
  /** Share of the main area given to the request editor, 0–1. */
  requestShare: number;
  /** Response panel below the editor, or beside it. */
  orientation: Orientation;
}

/** `min` fits the three sidebar tabs with room for wider fonts (they need about 264 px on macOS). */
export const SIDEBAR = { min: 280, max: 480, default: 280, step: 16 } as const;
export const SPLIT = { min: 0.2, max: 0.8, default: 0.5, step: 0.02 } as const;

export const DEFAULT_LAYOUT: Layout = {
  sidebarWidth: SIDEBAR.default,
  requestShare: SPLIT.default,
  orientation: 'below',
};

const STORAGE_KEY = 'pigeonlab.layout';

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function clampSidebar(width: number): number {
  return Math.round(clamp(width, SIDEBAR.min, SIDEBAR.max));
}

export function clampShare(share: number): number {
  return clamp(share, SPLIT.min, SPLIT.max);
}

/** Keeps only valid fields from stored JSON, so a corrupt or old value can't break the app. */
export function parseLayout(raw: string | null | undefined): Layout {
  if (!raw) return DEFAULT_LAYOUT;
  try {
    const data: unknown = JSON.parse(raw);
    if (typeof data !== 'object' || data === null) return DEFAULT_LAYOUT;
    const d = data as Record<string, unknown>;
    return {
      sidebarWidth:
        typeof d.sidebarWidth === 'number' && Number.isFinite(d.sidebarWidth)
          ? clampSidebar(d.sidebarWidth)
          : DEFAULT_LAYOUT.sidebarWidth,
      requestShare:
        typeof d.requestShare === 'number' && Number.isFinite(d.requestShare)
          ? clampShare(d.requestShare)
          : DEFAULT_LAYOUT.requestShare,
      orientation: d.orientation === 'beside' ? 'beside' : 'below',
    };
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function loadLayout(storage: Pick<Storage, 'getItem'> | undefined): Layout {
  try {
    return parseLayout(storage?.getItem(STORAGE_KEY));
  } catch {
    return DEFAULT_LAYOUT;
  }
}

export function saveLayout(storage: Pick<Storage, 'setItem'> | undefined, layout: Layout): void {
  try {
    storage?.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // Not remembered if storage is unavailable; the layout still works.
  }
}

/** Keyboard control for a splitter: arrows move one step, Home/End jump to the limits. */
export function keyToValue(
  key: string,
  value: number,
  limits: { min: number; max: number; step: number },
): number | null {
  switch (key) {
    case 'ArrowLeft':
    case 'ArrowUp':
      return clamp(value - limits.step, limits.min, limits.max);
    case 'ArrowRight':
    case 'ArrowDown':
      return clamp(value + limits.step, limits.min, limits.max);
    case 'Home':
      return limits.min;
    case 'End':
      return limits.max;
    default:
      return null;
  }
}
