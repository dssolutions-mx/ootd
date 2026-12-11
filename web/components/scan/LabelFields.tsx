'use client';
import { useId } from 'react';
import { CATEGORIES, PATTERNS, SEASONS } from '@ootd/types.ts';
import type { Category, Pattern, Season } from '@ootd/types.ts';
import { capitalize, CATEGORY_LABEL } from '@/lib/piece';
import s from './scan.module.css';

export interface Draft {
  category: Category | null;
  subcategory: string;
  name?: string; // undefined until typed: follows "<main color> <type>"
  pattern: Pattern;
  formality: number | null;
  warmth: number | null;
  seasons: Season[];
  wash?: string | null; // undefined until edited: follows settings.wash_defaults; null = never needs washing
  notes: string;
}

// The labeling rubric from skills/ootd/SKILL.md, so the owner and the agent label pieces the same way.
const CATEGORY_HELP: Record<Category, { help: string; types: string[] }> = {
  top: {
    help: 'Worn on the upper body, under any jacket.',
    types: ['t-shirt', 'shirt', 'blouse', 'polo', 'tank top', 'sweater', 'cardigan', 'hoodie', 'sweatshirt'],
  },
  bottom: {
    help: 'Trousers, jeans, shorts, skirts. A suit’s trousers go here; scan the jacket separately as outerwear.',
    types: ['trousers', 'chinos', 'jeans', 'shorts', 'skirt', 'leggings', 'joggers', 'suit trousers'],
  },
  one_piece: { help: 'Covers top and bottom on its own.', types: ['dress', 'jumpsuit', 'romper', 'overalls'] },
  outerwear: {
    help: 'What goes over everything. A suit jacket goes here; scan the trousers separately as a bottom.',
    types: ['jacket', 'coat', 'blazer', 'raincoat', 'parka', 'puffer', 'trench', 'denim jacket', 'suit jacket'],
  },
  shoes: { help: 'Anything on your feet.', types: ['sneakers', 'loafers', 'oxfords', 'derbies', 'boots', 'sandals', 'heels', 'flats'] },
  accessory: { help: 'Worn with an outfit, not as part of it.', types: ['belt', 'tie', 'scarf', 'hat', 'cap', 'bag', 'watch', 'sunglasses', 'jewelry'] },
};

const PATTERN_HELP: Record<Pattern, string> = {
  solid: 'One flat color.',
  stripe: 'Stripes of any width.',
  check: 'Plaid, gingham, tartan, houndstooth.',
  print: 'Florals, graphics, logos, polka dots, paisley, camo.',
  texture: 'One color with a visible surface: cable knit, corduroy, waffle, tweed, seersucker.',
  other: 'Anything else, like color-block or patchwork.',
};

type Level = [n: number, label: string, examples: string];
const FORMALITY: Level[] = [
  [1, 'Gym, lounge', 'gym shorts, sweatpants, running shoes, slides'],
  [2, 'Casual', 'a graphic tee, hoodie, denim shorts, canvas sneakers, a sundress'],
  [3, 'Smart casual', 'an oxford shirt, polo, knit sweater, chinos, dark jeans, leather sneakers, loafers'],
  [4, 'Business', 'a dress shirt, blouse, blazer, wool trousers, pencil skirt, oxfords, heels, a tie'],
  [5, 'Formal', 'a suit, tuxedo, evening gown, patent shoes, a bow tie'],
];
const WARMTH: Level[] = [
  [1, 'Very light', 'a tank top, linen shirt, shorts, sandals'],
  [2, 'Light', 'a t-shirt, cotton shirt, chinos, jeans, sneakers, loafers'],
  [3, 'Medium', 'a long-sleeve tee, light sweater, flannel shirt, denim jacket, ankle boots'],
  [4, 'Warm', 'a chunky wool sweater, fleece, leather jacket, lined boots'],
  [5, 'Heavy', 'a down parka, wool overcoat, insulated winter boots'],
];

// The line drawings Garment.tsx uses for color tiles (its GLYPHS aren't exported), so a category reads the same everywhere.
const GLYPHS: Record<Category, string> = {
  top: 'M17 8 9 12l3 7 3-1v22h18V18l3 1 3-7-8-4c-1 3-4 5-7 5s-6-2-7-5Z',
  bottom: 'M15 7h18l2 34h-8l-3-23-3 23h-8l2-34Z',
  one_piece: 'M19 7h10l-1 7 7 27H13l7-27-1-7Z',
  outerwear: 'M18 7 10 11 8 34l5 1v6h22v-6l5-1-2-23-8-4-6 8-6-8Zm6 8v26',
  shoes: 'M8 31v-9l10-1c3 4 8 6 16 7 4 .5 6 2 6 5v2H8v-4Z',
  accessory: 'M14 20h20l2 20H12l2-20Zm5 0v-3a5 5 0 0 1 10 0v3',
};

interface Props {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  name: string; // what the name field shows (typed, or the suggestion)
  wash: string | null; // what the washing field shows
  washSuggested: boolean;
}

export function LabelFields({ draft, set, name, wash, washSuggested }: Props) {
  const id = useId();
  const help = draft.category ? CATEGORY_HELP[draft.category] : null;
  const sub = draft.subcategory.trim().toLowerCase();

  return (
    <>
      <fieldset className={s.group}>
        <legend className={s.legend}>Category</legend>
        <div className={s.choices}>
          {CATEGORIES.map((c) => (
            <label key={c} className={s.choice}>
              <input type="radio" name="category" value={c} checked={draft.category === c} onChange={() => set({ category: c })} required className="visually-hidden" />
              <svg viewBox="0 0 48 48" aria-hidden="true">
                <path d={GLYPHS[c]} />
              </svg>
              {CATEGORY_LABEL[c].one}
            </label>
          ))}
        </div>
        <p className={s.help}>{help ? help.help : 'Pick one to see the usual types.'}</p>
      </fieldset>

      <div className={s.group}>
        <label htmlFor={`${id}-type`} className={s.legend}>
          Type
        </label>
        {help && (
          <div className={s.choices} role="group" aria-label="Common types">
            {help.types.map((t) => (
              <button key={t} type="button" className={s.choice} aria-pressed={sub === t} onClick={() => set({ subcategory: t })}>
                {t}
              </button>
            ))}
          </div>
        )}
        <input
          id={`${id}-type`}
          className={s.input}
          value={draft.subcategory}
          onChange={(e) => set({ subcategory: e.target.value })}
          placeholder="Or type your own, like “overshirt”"
          autoCapitalize="none"
          autoComplete="off"
          maxLength={40}
          required
        />
      </div>

      <div className={s.group}>
        <label htmlFor={`${id}-name`} className={s.legend}>
          Name
        </label>
        <input
          id={`${id}-name`}
          className={s.input}
          value={name}
          onChange={(e) => set({ name: e.target.value })}
          aria-describedby={`${id}-name-help`}
          autoComplete="off"
          maxLength={80}
          required
        />
        <p id={`${id}-name-help`} className={s.help}>
          Color, detail, type: the way you’d say it, like “navy oxford shirt”.
        </p>
      </div>

      <fieldset className={s.group}>
        <legend className={s.legend}>Pattern</legend>
        <div className={s.choices}>
          {PATTERNS.map((p) => (
            <label key={p} className={s.choice}>
              <input type="radio" name="pattern" value={p} checked={draft.pattern === p} onChange={() => set({ pattern: p })} className="visually-hidden" />
              {capitalize(p)}
              <span className="visually-hidden">: {PATTERN_HELP[p]}</span>
            </label>
          ))}
        </div>
        <p className={s.help} aria-hidden="true">
          {PATTERN_HELP[draft.pattern]}
        </p>
      </fieldset>

      <Scale name="formality" legend="Formality" levels={FORMALITY} value={draft.formality} onChange={(n) => set({ formality: n })} />
      <Scale name="warmth" legend="Warmth" levels={WARMTH} value={draft.warmth} onChange={(n) => set({ warmth: n })} />

      <fieldset className={s.group} aria-describedby={`${id}-seasons-help`}>
        <legend className={s.legend}>Seasons</legend>
        <div className={s.choices}>
          {SEASONS.map((x) => (
            <label key={x} className={s.choice}>
              <input
                type="checkbox"
                checked={draft.seasons.includes(x)}
                onChange={(e) => set({ seasons: e.target.checked ? SEASONS.filter((y) => y === x || draft.seasons.includes(y)) : draft.seasons.filter((y) => y !== x) })}
                className="visually-hidden"
              />
              {capitalize(x)}
            </label>
          ))}
        </div>
        <p id={`${id}-seasons-help`} className={s.help}>
          {draft.seasons.length === 0
            ? 'None picked: worn all year, like most pieces. Warmth already handles the weather; pick seasons only for things like linen or a heavy wool coat.'
            : `Only suggested in ${draft.seasons.join(' and ')}.`}
        </p>
      </fieldset>

      <fieldset className={s.group}>
        <legend className={s.legend}>Washing</legend>
        <div className={s.wash}>
          <label htmlFor={`${id}-wash`}>Needs a wash after</label>
          <input
            id={`${id}-wash`}
            className={s.input}
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            step={1}
            value={wash ?? ''}
            disabled={wash === null}
            required={wash !== null}
            onChange={(e) => set({ wash: e.target.value })}
            aria-describedby={`${id}-wash-help`}
          />
          <span aria-hidden="true">{wash === '1' ? 'wear' : 'wears'}</span>
          <label className={s.check}>
            <input type="checkbox" checked={wash === null} onChange={(e) => set({ wash: e.target.checked ? null : '' })} />
            Never needs washing
          </label>
        </div>
        <p id={`${id}-wash-help`} className={s.help}>
          {washSuggested && draft.category
            ? `From your washing defaults for ${sub || CATEGORY_LABEL[draft.category].one.toLowerCase()}.`
            : 'Shoes, belts and bags usually never need it.'}
        </p>
      </fieldset>

      <div className={s.group}>
        <label htmlFor={`${id}-notes`} className={s.legend}>
          Notes <span className={s.optional}>optional</span>
        </label>
        <textarea
          id={`${id}-notes`}
          className={s.input}
          value={draft.notes}
          onChange={(e) => set({ notes: e.target.value })}
          placeholder="Brand, fit, “needs ironing”"
          rows={3}
          maxLength={500}
        />
      </div>
    </>
  );
}

function Scale({ name, legend, levels, value, onChange }: { name: string; legend: string; levels: Level[]; value: number | null; onChange: (n: number) => void }) {
  const current = levels.find(([n]) => n === value);
  return (
    <fieldset className={s.group}>
      <legend className={s.legend}>{legend}</legend>
      <div className={s.segments}>
        {levels.map(([n, label, examples]) => (
          <label key={n} className={s.segment}>
            <input type="radio" name={name} value={n} checked={value === n} onChange={() => onChange(n)} required className="visually-hidden" />
            <span className={s.segNum}>{n}</span>
            <span className={s.segLabel}>{label}</span>
            <span className="visually-hidden">: like {examples}</span>
          </label>
        ))}
      </div>
      <p className={s.help} aria-hidden="true">
        {current ? `${current[1]}: like ${current[2]}.` : `Pick 1 to 5. Each step lists typical pieces.`}
      </p>
    </fieldset>
  );
}
