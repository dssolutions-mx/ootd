'use client';
import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type PointerEvent } from 'react';
import { swatchFromRgb } from '@ootd/core/color.ts';
import type { Rgb } from '@ootd/core/color.ts';
import type { Swatch } from '@ootd/types.ts';
import { capitalize } from '@/lib/piece';
import { CalibrateIcon, CameraIcon, DropperIcon } from './icons';
import type { Photo } from './photo';
import { addSwatch, renormalize, sampleRgb, whiteRefProblem, type Measurement } from './sample';
import s from './scan.module.css';

export type WhiteRef = { x: number; y: number; rgb: Rgb };
type Mode = 'calibrate' | 'pick';
type Point = { x: number; y: number }; // in photo pixels
const MAX_COLORS = 6;

interface Props {
  photo: Photo | null;
  placeholder: string; // shown instead of the photo while it loads, or when there is none
  m: Measurement | null;
  whiteRef: WhiteRef | null;
  palette: Swatch[];
  onPalette: (palette: Swatch[]) => void;
  onCalibrate: (ref: WhiteRef | null) => void;
  onRetake: () => void;
  retakeLabel: string;
}

/** The photo with its measured palette, and the precision tools: white-balance calibration and an eyedropper with a loupe. */
export function ColorTools({ photo, placeholder, m, whiteRef, palette, onPalette, onCalibrate, onRetake, retakeLabel }: Props) {
  const [mode, setMode] = useState<Mode | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [note, setNote] = useState('');
  const canvas = useRef<HTMLCanvasElement>(null);
  const pressed = useRef(false);

  const W = photo?.canvas.width ?? 4;
  const H = photo?.canvas.height ?? 5;
  // Sample squares scale with the photo: ~9px across at 1600px for picking (one stripe), ~17px for the white reference (less noise).
  const radius = (mode: Mode) => Math.max(1, Math.round(W / (mode === 'pick' ? 400 : 200)));
  const sel = selected !== null ? palette[selected] : undefined;

  useEffect(() => {
    if (photo && canvas.current) canvas.current.getContext('2d')!.drawImage(photo.canvas, 0, 0);
  }, [photo]);
  useEffect(() => {
    if (mode) canvas.current?.focus({ preventScroll: true });
  }, [mode]);

  const sample = (p: Point, as: Mode) => sampleRgb(photo!.pixels, p.x, p.y, radius(as), as === 'pick' ? (m?.gains ?? null) : null);

  function toggle(next: Mode) {
    setMode(mode === next ? null : next);
    setCursor(null);
    setNote('');
  }

  function commit(p: Point) {
    if (!photo || !mode) return;
    if (mode === 'calibrate') {
      const rgb = sample(p, 'calibrate');
      const problem = whiteRefProblem(rgb);
      if (problem) return setNote(problem);
      onCalibrate({ x: p.x, y: p.y, rgb });
      setSelected(null);
      setNote('Colors measured again against that white.');
    } else {
      const picked = swatchFromRgb(...sample(p, 'pick'));
      if (sel) {
        onPalette(palette.map((x, i) => (i === selected ? { ...picked, share: x.share } : x)));
        setNote(`Replaced ${sel.name} with ${picked.name}, ${picked.hex.toUpperCase()}.`);
      } else {
        onPalette(addSwatch(palette, picked));
        setSelected(palette.length);
        setNote(`Added ${picked.name}, ${picked.hex.toUpperCase()}.`);
      }
    }
    setMode(null);
    setCursor(null);
  }

  const at = (e: PointerEvent<HTMLCanvasElement>): Point => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: clamp(((e.clientX - r.left) / r.width) * W, 0, W - 1), y: clamp(((e.clientY - r.top) / r.height) * H, 0, H - 1) };
  };

  // Touch: press, drag to fine-tune under the loupe, release to pick. Mouse: the loupe follows the pointer, click picks.
  const pointer = {
    onPointerDown(e: PointerEvent<HTMLCanvasElement>) {
      if (!mode) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      pressed.current = true;
      setCursor(at(e));
    },
    onPointerMove(e: PointerEvent<HTMLCanvasElement>) {
      if (mode && (pressed.current || e.pointerType === 'mouse')) setCursor(at(e));
    },
    onPointerUp(e: PointerEvent<HTMLCanvasElement>) {
      if (!mode || !pressed.current) return;
      pressed.current = false;
      commit(at(e));
    },
    onPointerCancel() {
      pressed.current = false;
      setCursor(null);
    },
    onPointerLeave(e: PointerEvent<HTMLCanvasElement>) {
      if (e.pointerType === 'mouse' && !pressed.current) setCursor(null);
    },
  };

  function onKeyDown(e: KeyboardEvent<HTMLCanvasElement>) {
    if (!mode) return;
    const step = ((e.shiftKey ? 0.2 : 1) * Math.max(W, H)) / 100;
    const move = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[e.key];
    const from = cursor ?? { x: W / 2, y: H / 2 };
    if (move) setCursor({ x: clamp(from.x + move[0]!, 0, W - 1), y: clamp(from.y + move[1]!, 0, H - 1) });
    else if (e.key === 'Enter' || e.key === ' ') commit(from);
    else if (e.key === 'Escape') toggle(mode);
    else return;
    e.preventDefault();
  }

  const hint =
    mode === 'calibrate'
      ? 'Tap something white or light grey: the sheet, or a sheet of paper. Drag to fine-tune, release to set.'
      : mode === 'pick'
        ? `Tap the piece to ${sel ? `replace ${sel.name}` : 'add a color'}. Drag to fine-tune, release to pick.`
        : null;

  const coverageTip = !m
    ? null
    : !m.background
      ? 'Plain background helps: nothing here read as background, so the whole photo counts as the piece.'
      : m.coverage < 0.1
        ? 'The piece is small in the photo. Move closer and fill the frame.'
        : null;

  return (
    <section className={s.media} aria-label="Photo and colors">
      <div className={s.stage} style={{ '--ar': W / H } as CSSProperties} data-mode={mode ?? undefined}>
        {photo ? (
          <canvas
            ref={canvas}
            width={W}
            height={H}
            className={s.photo}
            role="img"
            aria-label={mode ? `${hint} With a keyboard, arrow keys move the loupe, Enter picks, Escape cancels.` : 'Your photo'}
            tabIndex={mode ? 0 : -1}
            onKeyDown={onKeyDown}
            {...pointer}
          />
        ) : (
          <p className={s.placeholder}>{placeholder}</p>
        )}
        {whiteRef && <span className={s.marker} style={{ left: pct(whiteRef.x, W), top: pct(whiteRef.y, H) }} title="White reference" />}
        {photo && mode && cursor && (
          <Loupe photo={photo} at={cursor} r={radius(mode)} color={mode === 'pick' ? swatchFromRgb(...sample(cursor, 'pick')) : null} W={W} H={H} />
        )}
      </div>

      <div className={s.tools}>
        <button type="button" className={s.tool} aria-pressed={mode === 'calibrate'} disabled={!photo} onClick={() => toggle('calibrate')}>
          <CalibrateIcon />
          Calibrate
        </button>
        <button
          type="button"
          className={s.tool}
          aria-pressed={mode === 'pick'}
          disabled={!photo || (!sel && palette.length >= MAX_COLORS)}
          onClick={() => toggle('pick')}
        >
          <DropperIcon />
          {sel ? 'Re-pick color' : 'Pick color'}
        </button>
        <button type="button" className={`${s.tool} ${s.retake}`} onClick={onRetake}>
          <CameraIcon />
          {retakeLabel}
        </button>
      </div>
      <p className={s.hint} aria-live="polite">
        {hint ?? note}
      </p>

      <div className={s.colors}>
        <h2 className="subhead">Colors</h2>
        {m && (
          <p className={s.calib} data-on={m.calibration !== 'none' || undefined}>
            {m.calibration === 'manual' ? (
              <>
                White-balanced from the spot you picked.
                <button
                  type="button"
                  className="text-btn"
                  onClick={() => {
                    onCalibrate(null);
                    setSelected(null);
                    setNote('Back to the automatic white balance. The colors were measured again.');
                  }}
                >
                  Use automatic
                </button>
              </>
            ) : m.calibration === 'background' ? (
              'White-balanced from your sheet.'
            ) : (
              <>
                Not white-balanced.
                <button type="button" className="text-btn" onClick={() => toggle('calibrate')}>
                  Tap something white to calibrate
                </button>
              </>
            )}
          </p>
        )}
        {coverageTip && <p className={s.tip}>{coverageTip}</p>}

        {palette.length ? (
          <ul className={s.palette}>
            {palette.map((sw, i) => (
              <li key={`${sw.hex}-${i}`}>
                <button type="button" className={s.swatch} aria-pressed={selected === i} onClick={() => setSelected(selected === i ? null : i)}>
                  <span className={s.patch} style={{ background: sw.hex }} aria-hidden="true" />
                  <span>
                    <span className={s.swatchName}>{capitalize(sw.name)}</span>
                    <span className={s.swatchMeta}>{[i === 0 && 'Main color', selected === i && sw.hex.toUpperCase()].filter(Boolean).join(', ')}</span>
                  </span>
                  <span className={s.share}>{Math.round(sw.share * 100)}%</span>
                  <span className={s.bar} aria-hidden="true">
                    <i style={{ width: `${sw.share * 100}%` }} />
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className={s.tip}>{photo ? 'No colors yet. Choose Pick color, then tap the piece.' : 'No measured colors yet. Add a photo to measure them.'}</p>
        )}
        {sel && palette.length > 1 && (
          <div className={s.swatchActions}>
            {selected !== 0 && (
              <button
                type="button"
                className="text-btn"
                onClick={() => {
                  onPalette([sel, ...palette.filter((_, i) => i !== selected)]);
                  setSelected(0);
                  setNote(`${capitalize(sel.name)} is now the main color.`);
                }}
              >
                Make main color
              </button>
            )}
            <button
              type="button"
              className="text-btn danger"
              onClick={() => {
                onPalette(renormalize(palette.filter((_, i) => i !== selected)));
                setSelected(null);
                setNote(`Removed ${sel.name}.`);
              }}
            >
              Remove
            </button>
          </div>
        )}
      </div>
    </section>
  );
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const pct = (v: number, of: number) => `${(v / of) * 100}%`;

/** A magnifier above the finger: the photo's own pixels, the sample square, and the color it would pick (white-balanced). */
function Loupe({ photo, at, r, color, W, H }: { photo: Photo; at: Point; r: number; color: Swatch | null; W: number; H: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const n = 4 * r + 3; // source pixels across: the sample square fills about half the lens
  useEffect(() => {
    const img = photo.pixels;
    const tile = new ImageData(n, n); // transparent past the photo's edges
    const x0 = Math.round(at.x) - (n >> 1);
    const y0 = Math.round(at.y) - (n >> 1);
    for (let y = 0; y < n; y++) {
      const sy = y0 + y;
      if (sy < 0 || sy >= img.height) continue;
      for (let x = 0; x < n; x++) {
        const sx = x0 + x;
        if (sx < 0 || sx >= img.width) continue;
        const i = (sy * img.width + sx) * 4;
        tile.data.set(img.data.subarray(i, i + 4), (y * n + x) * 4);
      }
    }
    ref.current!.getContext('2d')!.putImageData(tile, 0, 0);
  }, [photo, at, n]);

  return (
    <>
      <span className={s.reticle} style={{ left: pct(at.x, W), top: pct(at.y, H) }} aria-hidden="true" />
      <div className={s.loupe} data-below={at.y / H < 0.3 || undefined} style={{ '--x': pct(at.x, W), top: pct(at.y, H) } as CSSProperties} aria-hidden="true">
        <div className={s.lens}>
          <canvas ref={ref} width={n} height={n} />
          <span className={s.target} style={{ width: pct(2 * r + 1, n), height: pct(2 * r + 1, n) }} />
        </div>
        {color && (
          <p className={s.readout}>
            <span className={s.dot} style={{ background: color.hex }} />
            {color.name} <span className={s.hex}>{color.hex.toUpperCase()}</span>
          </p>
        )}
      </div>
    </>
  );
}
