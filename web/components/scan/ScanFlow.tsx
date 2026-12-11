'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState, useTransition, type FormEvent } from 'react';
import { washLimitFor } from '@ootd/core/rules.ts';
import type { Category, Item, Settings, Swatch } from '@ootd/types.ts';
import { SwatchDots } from '@/components/Swatches';
import { useToast } from '@/components/Toast';
import { capitalize } from '@/lib/piece';
import { saveEdit, saveScan } from '@/lib/scan-actions';
import { Camera } from './Camera';
import { ColorTools, type WhiteRef } from './ColorTools';
import { LabelFields, type Draft } from './LabelFields';
import { decodeFile, jpegBlob, type Photo } from './photo';
import { colorNames, measure, type Measurement } from './sample';
import s from './scan.module.css';

export type EditableItem = Pick<
  Item,
  'id' | 'name' | 'category' | 'subcategory' | 'pattern' | 'formality' | 'warmth' | 'seasons' | 'wears_before_wash' | 'notes' | 'palette'
> & { photo: string | null };

type Shot = { photo: Photo; m: Measurement; ref: WhiteRef | null; fresh: boolean }; // fresh: taken here, to upload on save

const blank = (category: Category | null): Draft => ({ category, subcategory: '', pattern: 'solid', formality: null, warmth: null, seasons: [], notes: '' });

/** Scan (photograph → measure → fix colors → label → save) and, with `item`, Edit of an existing piece using the same tools. */
export function ScanFlow({ settings, item }: { settings: Settings; item?: EditableItem }) {
  const router = useRouter();
  const toast = useToast();
  const [view, setView] = useState<'capture' | 'review' | 'saved'>(item ? 'review' : 'capture');
  const [cameraOn, setCameraOn] = useState(!item); // once on, the camera stays mounted (and warm) for the next scan
  const [shot, setShot] = useState<Shot | null>(null);
  const [palette, setPalette] = useState<Swatch[]>(item?.palette ?? []);
  const [draft, setDraft] = useState<Draft>(() =>
    item
      ? {
          category: item.category,
          subcategory: item.subcategory,
          name: item.name,
          pattern: item.pattern,
          formality: item.formality,
          warmth: item.warmth,
          seasons: item.seasons,
          wash: item.wears_before_wash === null ? null : String(item.wears_before_wash),
          notes: item.notes ?? '',
        }
      : blank(null),
  );
  const [storedPhoto] = useState(item?.photo ?? null); // the photo the page opened with; a save re-renders with the new one
  const [loading, setLoading] = useState(storedPhoto !== null);
  const [saved, setSaved] = useState<{ id: number; name: string; thumb: string | null; warning?: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const heading = useRef<HTMLHeadingElement>(null);
  const shownView = useRef(view);

  // Edit: load the stored photo through the authenticated route so the color tools can work on it.
  useEffect(() => {
    if (!storedPhoto) return;
    let cancelled = false;
    fetch(storedPhoto)
      .then((res) => (res.ok ? res.blob() : Promise.reject(new Error(`HTTP ${res.status}`))))
      .then(decodeFile)
      .then((photo) => {
        if (cancelled) return;
        const m = measure(photo.analysis, null);
        setShot({ photo, m, ref: null, fresh: false });
        setPalette((p) => (p.length ? p : m.palette)); // keep the saved palette; measure one if it never had one
      })
      .catch(() => {})
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, [storedPhoto]);

  // Moving between capture and review replaces what had focus: start keyboard and screen-reader users at the top.
  useEffect(() => {
    if (shownView.current === view) return;
    shownView.current = view;
    if (view !== 'saved') heading.current?.focus();
  }, [view]);

  const autoName = [palette[0]?.name, draft.subcategory.trim().toLowerCase()].filter(Boolean).join(' ');
  const name = draft.name ?? autoName;
  const autoWash = draft.category ? washLimitFor(draft.subcategory, draft.category, settings) : undefined;
  const wash = draft.wash !== undefined ? draft.wash : autoWash === undefined ? '' : autoWash === null ? null : String(autoWash);

  function takePhoto(photo: Photo) {
    const m = measure(photo.analysis, null);
    setShot({ photo, m, ref: null, fresh: true });
    setPalette(m.palette);
    setError(null);
    setView('review');
  }

  function calibrate(ref: WhiteRef | null) {
    if (!shot) return;
    const m = measure(shot.photo.analysis, ref?.rgb ?? null);
    setShot({ ...shot, m, ref });
    setPalette(m.palette);
  }

  function retake() {
    setCameraOn(true);
    setView('capture');
  }

  function scanNext() {
    setShot(null);
    setPalette([]);
    setDraft(blank(draft.category)); // batch scanning: the next piece is likely the same kind
    if (saved?.thumb) URL.revokeObjectURL(saved.thumb);
    setSaved(null);
    setError(null);
    setView('capture');
  }

  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!palette.length && (shot || !item)) return setError('Add at least one color: choose Pick color, then tap the piece.');
    const data = {
      name: name.trim(),
      category: draft.category,
      subcategory: draft.subcategory.trim().toLowerCase(),
      pattern: draft.pattern,
      formality: draft.formality,
      warmth: draft.warmth,
      seasons: draft.seasons,
      wears_before_wash: wash === null ? null : Number(wash),
      notes: draft.notes.trim() || null,
      ...(palette.length ? { palette, colors: colorNames(palette) } : {}),
    };
    setError(null);
    start(async () => {
      try {
        const form = new FormData();
        form.set('item', JSON.stringify(data));
        const jpeg = shot?.fresh ? await jpegBlob(shot.photo.canvas) : null;
        if (jpeg) form.set('photo', jpeg, 'photo.jpg');
        if (item) {
          const res = await saveEdit(item.id, form);
          if (!res.ok) return setError(res.error);
          toast({ message: 'Changes saved.' });
          router.push(`/closet/${item.id}`);
          return;
        }
        const res = await saveScan(form);
        if (!res.ok && !res.id) return setError(res.error);
        // Saved, possibly without its photo (then the warning says so and no thumbnail suggests otherwise).
        setSaved(res.ok ? { id: res.id, name: data.name, thumb: jpeg && URL.createObjectURL(jpeg) } : { id: res.id!, name: data.name, thumb: null, warning: res.error });
        setView('saved');
      } catch {
        setError('Couldn’t reach ootd to save. Check the connection and try again.');
      }
    });
  }

  return (
    <div className={s.flow}>
      <h1 ref={heading} tabIndex={-1} className={`title ${s.heading}`}>
        {item ? `Edit ${item.name}` : 'Scan a piece'}
      </h1>

      {cameraOn && <Camera active={view === 'capture'} onPhoto={takePhoto} onCancel={shot || item ? () => setView('review') : undefined} />}

      {view === 'review' && (
        <form className={s.review} onSubmit={submit}>
          <ColorTools
            photo={shot?.photo ?? null}
            placeholder={loading ? 'Loading the photo…' : storedPhoto ? 'The saved photo didn’t load. Replace it, or edit the details without it.' : 'No photo yet.'}
            m={shot?.m ?? null}
            whiteRef={shot?.ref ?? null}
            palette={palette}
            onPalette={setPalette}
            onCalibrate={calibrate}
            onRetake={retake}
            retakeLabel={item ? (shot || storedPhoto ? 'Replace photo' : 'Add a photo') : 'Retake'}
          />
          <div className={s.fields}>
            <LabelFields draft={draft} set={(patch) => setDraft((d) => ({ ...d, ...patch }))} name={name} wash={wash} washSuggested={draft.wash === undefined} />
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            <div className="action-bar">
              {item && (
                <Link href={`/closet/${item.id}`} className="btn">
                  Cancel
                </Link>
              )}
              <button type="submit" className="btn btn-ink" disabled={pending}>
                {pending ? 'Saving…' : item ? 'Save changes' : 'Save to closet'}
              </button>
            </div>
          </div>
        </form>
      )}

      {view === 'saved' && saved && (
        <div className="message">
          {saved.thumb && (
            <div className={`garment ${s.thumb}`}>
              <img src={saved.thumb} alt={`Photo of the ${saved.name}`} />
            </div>
          )}
          <h2 className="title">{capitalize(saved.name)} is in your closet.</h2>
          <SwatchDots swatches={palette} />
          {saved.warning && (
            <p className="error-text" role="alert">
              {saved.warning}
            </p>
          )}
          <div className="actions">
            <button type="button" className="btn btn-ink" onClick={scanNext} autoFocus>
              Scan next
            </button>
            <Link href={`/closet/${saved.id}`} className="btn">
              View item
            </Link>
          </div>
        </div>
      )}
    </div>
  );
}
