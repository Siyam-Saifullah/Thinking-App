export interface BranchAccentPalette {
  id: string;
  stroke: string;
  strokeDark: string;
  dotClass: string;
  markClass: string;
  markHoverClass: string;
  quoteBoxClass: string;
  quoteIconClass: string;
  quoteTextClass: string;
  selectedBorderClass: string;
  hoverBorderClass: string;
  labelClass: string;
}

export const EXCERPT_BRANCH_PALETTES: BranchAccentPalette[] = [
  {
    id: 'amber',
    stroke: '#D97706',
    strokeDark: '#FBBF24',
    dotClass: 'bg-amber-500 dark:bg-amber-400',
    markClass:
      'bg-amber-100/95 dark:bg-amber-500/20 border-amber-500/80 hover:bg-amber-200/90 dark:hover:bg-amber-500/35',
    markHoverClass:
      'bg-amber-200 dark:bg-amber-500/45 border-amber-600 dark:border-amber-300',
    quoteBoxClass:
      'border-amber-300/80 dark:border-amber-500/35 bg-amber-50/80 dark:bg-amber-950/30 hover:bg-amber-100/80 dark:hover:bg-amber-950/45',
    quoteIconClass: 'text-amber-700 dark:text-amber-400',
    quoteTextClass: 'text-amber-950 dark:text-amber-200',
    selectedBorderClass: 'border-amber-600 dark:border-amber-400 ring-2 ring-amber-500/20',
    hoverBorderClass: 'border-amber-500 dark:border-amber-400 ring-2 ring-amber-500/15',
    labelClass: 'text-amber-700 dark:text-amber-400',
  },
  {
    id: 'violet',
    stroke: '#7C3AED',
    strokeDark: '#A78BFA',
    dotClass: 'bg-violet-600 dark:bg-violet-400',
    markClass:
      'bg-violet-100/95 dark:bg-violet-500/20 border-violet-500/80 hover:bg-violet-200/90 dark:hover:bg-violet-500/35',
    markHoverClass:
      'bg-violet-200 dark:bg-violet-500/45 border-violet-600 dark:border-violet-300',
    quoteBoxClass:
      'border-violet-300/80 dark:border-violet-500/35 bg-violet-50/80 dark:bg-violet-950/30 hover:bg-violet-100/80 dark:hover:bg-violet-950/45',
    quoteIconClass: 'text-violet-700 dark:text-violet-400',
    quoteTextClass: 'text-violet-950 dark:text-violet-200',
    selectedBorderClass: 'border-violet-600 dark:border-violet-400 ring-2 ring-violet-500/20',
    hoverBorderClass: 'border-violet-500 dark:border-violet-400 ring-2 ring-violet-500/15',
    labelClass: 'text-violet-700 dark:text-violet-400',
  },
  {
    id: 'rose',
    stroke: '#E11D48',
    strokeDark: '#FB7185',
    dotClass: 'bg-rose-600 dark:bg-rose-400',
    markClass:
      'bg-rose-100/95 dark:bg-rose-500/20 border-rose-500/80 hover:bg-rose-200/90 dark:hover:bg-rose-500/35',
    markHoverClass:
      'bg-rose-200 dark:bg-rose-500/45 border-rose-600 dark:border-rose-300',
    quoteBoxClass:
      'border-rose-300/80 dark:border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/30 hover:bg-rose-100/80 dark:hover:bg-rose-950/45',
    quoteIconClass: 'text-rose-700 dark:text-rose-400',
    quoteTextClass: 'text-rose-950 dark:text-rose-200',
    selectedBorderClass: 'border-rose-600 dark:border-rose-400 ring-2 ring-rose-500/20',
    hoverBorderClass: 'border-rose-500 dark:border-rose-400 ring-2 ring-rose-500/15',
    labelClass: 'text-rose-700 dark:text-rose-400',
  },
  {
    id: 'sky',
    stroke: '#0284C7',
    strokeDark: '#38BDF8',
    dotClass: 'bg-sky-600 dark:bg-sky-400',
    markClass:
      'bg-sky-100/95 dark:bg-sky-500/20 border-sky-500/80 hover:bg-sky-200/90 dark:hover:bg-sky-500/35',
    markHoverClass:
      'bg-sky-200 dark:bg-sky-500/45 border-sky-600 dark:border-sky-300',
    quoteBoxClass:
      'border-sky-300/80 dark:border-sky-500/35 bg-sky-50/80 dark:bg-sky-950/30 hover:bg-sky-100/80 dark:hover:bg-sky-950/45',
    quoteIconClass: 'text-sky-700 dark:text-sky-400',
    quoteTextClass: 'text-sky-950 dark:text-sky-200',
    selectedBorderClass: 'border-sky-600 dark:border-sky-400 ring-2 ring-sky-500/20',
    hoverBorderClass: 'border-sky-500 dark:border-sky-400 ring-2 ring-sky-500/15',
    labelClass: 'text-sky-700 dark:text-sky-400',
  },
  {
    id: 'emerald',
    stroke: '#059669',
    strokeDark: '#34D399',
    dotClass: 'bg-emerald-600 dark:bg-emerald-400',
    markClass:
      'bg-emerald-100/95 dark:bg-emerald-500/20 border-emerald-500/80 hover:bg-emerald-200/90 dark:hover:bg-emerald-500/35',
    markHoverClass:
      'bg-emerald-200 dark:bg-emerald-500/45 border-emerald-600 dark:border-emerald-300',
    quoteBoxClass:
      'border-emerald-300/80 dark:border-emerald-500/35 bg-emerald-50/80 dark:bg-emerald-950/30 hover:bg-emerald-100/80 dark:hover:bg-emerald-950/45',
    quoteIconClass: 'text-emerald-700 dark:text-emerald-400',
    quoteTextClass: 'text-emerald-950 dark:text-emerald-200',
    selectedBorderClass: 'border-emerald-600 dark:border-emerald-400 ring-2 ring-emerald-500/20',
    hoverBorderClass: 'border-emerald-500 dark:border-emerald-400 ring-2 ring-emerald-500/15',
    labelClass: 'text-emerald-700 dark:text-emerald-400',
  },
  {
    id: 'indigo',
    stroke: '#4F46E5',
    strokeDark: '#818CF8',
    dotClass: 'bg-indigo-600 dark:bg-indigo-400',
    markClass:
      'bg-indigo-100/95 dark:bg-indigo-500/20 border-indigo-500/80 hover:bg-indigo-200/90 dark:hover:bg-indigo-500/35',
    markHoverClass:
      'bg-indigo-200 dark:bg-indigo-500/45 border-indigo-600 dark:border-indigo-300',
    quoteBoxClass:
      'border-indigo-300/80 dark:border-indigo-500/35 bg-indigo-50/80 dark:bg-indigo-950/30 hover:bg-indigo-100/80 dark:hover:bg-indigo-950/45',
    quoteIconClass: 'text-indigo-700 dark:text-indigo-400',
    quoteTextClass: 'text-indigo-950 dark:text-indigo-200',
    selectedBorderClass: 'border-indigo-600 dark:border-indigo-400 ring-2 ring-indigo-500/20',
    hoverBorderClass: 'border-indigo-500 dark:border-indigo-400 ring-2 ring-indigo-500/15',
    labelClass: 'text-indigo-700 dark:text-indigo-400',
  },
];

export function getExcerptPaletteByIndex(index: number): BranchAccentPalette {
  const safeIdx = Math.abs(index) % EXCERPT_BRANCH_PALETTES.length;
  return EXCERPT_BRANCH_PALETTES[safeIdx];
}
