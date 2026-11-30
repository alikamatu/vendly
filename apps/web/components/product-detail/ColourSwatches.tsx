'use client';

const SWATCH: Record<string, string> = {
  black: '#171717',
  white: '#f4f4f5',
  blue: '#2563eb',
  red: '#dc2626',
  green: '#16a34a',
  yellow: '#eab308',
  brown: '#92400e',
  grey: '#6b7280',
  gray: '#6b7280',
  pink: '#ec4899',
  beige: '#d6c4a8',
  navy: '#1e3a8a',
  orange: '#ea580c',
  purple: '#7c3aed',
  gold: '#d4a017',
  silver: '#c0c0c0',
  cream: '#f5efe6',
};

export function swatchBackground(name: string) {
  const key = name.trim().toLowerCase();
  if (key === 'multicolour' || key === 'multicolor') {
    return 'conic-gradient(red, yellow, lime, cyan, blue, magenta, red)';
  }
  return SWATCH[key] || null;
}

export default function ColourSwatches({
  colours,
  selected,
  onSelect,
}: {
  colours: string[];
  selected?: string | null;
  onSelect: (colour: string) => void;
}) {
  if (colours.length === 0) return null;

  return (
    <div>
      <p className="mb-1.5 text-[10px] uppercase tracking-wider text-neutral-500">
        Colour
        {selected ? (
          <span className="ml-2 normal-case text-neutral-900 dark:text-white">{selected}</span>
        ) : null}
      </p>
      <div className="flex flex-wrap gap-1.5">
        {colours.map((colour) => {
          const active = selected === colour;
          const background = swatchBackground(colour);
          return (
            <button
              key={colour}
              type="button"
              aria-label={colour}
              aria-pressed={active}
              title={colour}
              onClick={() => onSelect(colour)}
              className={`flex items-center gap-1.5 rounded-full border px-1.5 py-1 text-[11px] transition ${
                active
                  ? 'border-neutral-950 bg-neutral-950 text-white dark:border-white dark:bg-white dark:text-neutral-950'
                  : 'border-neutral-200 dark:border-white/15'
              }`}
            >
              <span
                className="h-4 w-4 shrink-0 rounded-full border border-black/10"
                style={{ background: background || '#e5e5e5' }}
              />
              <span className="pr-1">{colour}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
