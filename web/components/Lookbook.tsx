'use client';

import { useEffect, useId, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  garmentTone,
  planTotem,
  planValet,
  type AccessoryKind,
  type BottomKind,
  type OuterKind,
  type ShoeKind,
  type TopKind,
} from '@/lib/lay';
import { BODY_ORDER, capitalize, type Piece } from '@/lib/piece';

export type TotemPiece = Pick<Piece, 'id' | 'name' | 'category' | 'subcategory' | 'pattern' | 'swatches'> & {
  photo?: string | null;
};

function cleanSvgId(raw: string): string {
  return `ootd-${raw.replace(/[^a-zA-Z0-9_-]/g, '')}`;
}

function pinkedPath(w: number, h: number, tooth = 6): string {
  let d = 'M 0 0';
  for (let x = 0; x < w; x += tooth) {
    const nx = Math.min(w, x + tooth);
    d += ` L ${((x + nx) / 2).toFixed(1)} ${(-tooth * 0.38).toFixed(1)} L ${nx} 0`;
  }
  for (let y = 0; y < h; y += tooth) {
    const ny = Math.min(h, y + tooth);
    d += ` L ${(w + tooth * 0.38).toFixed(1)} ${((y + ny) / 2).toFixed(1)} L ${w} ${ny}`;
  }
  for (let x = w; x > 0; x -= tooth) {
    const nx = Math.max(0, x - tooth);
    d += ` L ${((x + nx) / 2).toFixed(1)} ${(h + tooth * 0.38).toFixed(1)} L ${nx} ${h}`;
  }
  for (let y = h; y > 0; y -= tooth) {
    const ny = Math.max(0, y - tooth);
    d += ` L ${(-tooth * 0.38).toFixed(1)} ${((y + ny) / 2).toFixed(1)} L 0 ${ny}`;
  }
  return `${d} Z`;
}

function FabricPattern({
  id,
  piece,
  scale = 1,
  photoUrl,
}: {
  id: string;
  piece: TotemPiece;
  scale?: number;
  photoUrl?: string | null;
}) {
  const tone = garmentTone(piece.swatches);
  if (photoUrl) {
    // Zero-cutout interior fabric sample: zooms into the middle ~52% of the photo so border backgrounds stay clipped out.
    return (
      <pattern id={id} width="1" height="1" patternUnits="objectBoundingBox" patternContentUnits="objectBoundingBox">
        <rect width="1" height="1" fill={tone.primary} />
        <image href={photoUrl} x="-0.45" y="-0.45" width="1.9" height="1.9" preserveAspectRatio="xMidYMid slice" />
      </pattern>
    );
  }

  const thread = tone.isLight ? '#000000' : '#ffffff';
  if (piece.pattern === 'stripe') {
    const w = 10 * scale;
    return (
      <pattern id={id} width={w} height={w} patternUnits="userSpaceOnUse">
        <rect width={w} height={w} fill={tone.primary} />
        <rect x={0} y={0} width={3.2 * scale} height={w} fill={tone.secondary} fillOpacity={0.78} />
        <line x1={0} y1={3 * scale} x2={w} y2={3 * scale} stroke={thread} strokeOpacity={0.05} strokeWidth={0.7 * scale} />
      </pattern>
    );
  }
  if (piece.pattern === 'check') {
    const w = 14 * scale;
    return (
      <pattern id={id} width={w} height={w} patternUnits="userSpaceOnUse">
        <rect width={w} height={w} fill={tone.primary} />
        <rect x={0} y={0} width={4.5 * scale} height={w} fill={tone.secondary} fillOpacity={0.34} />
        <rect x={0} y={0} width={w} height={4.5 * scale} fill={tone.secondary} fillOpacity={0.34} />
        <line x1={9.5 * scale} y1={0} x2={9.5 * scale} y2={w} stroke={tone.secondary} strokeOpacity={0.44} strokeWidth={0.9 * scale} />
        <line x1={0} y1={9.5 * scale} x2={w} y2={9.5 * scale} stroke={tone.secondary} strokeOpacity={0.44} strokeWidth={0.9 * scale} />
      </pattern>
    );
  }
  if (piece.pattern === 'texture') {
    const w = 8 * scale;
    return (
      <pattern id={id} width={w} height={w} patternUnits="userSpaceOnUse">
        <rect width={w} height={w} fill={tone.primary} />
        <path
          d={`M0 ${4 * scale} L${4 * scale} 0 L${8 * scale} ${4 * scale} M0 ${8 * scale} L${4 * scale} ${4 * scale} L${8 * scale} ${8 * scale}`}
          fill="none"
          stroke={thread}
          strokeOpacity={0.11}
          strokeWidth={0.95 * scale}
        />
      </pattern>
    );
  }
  if (piece.pattern === 'print') {
    const w = 12 * scale;
    return (
      <pattern id={id} width={w} height={w} patternUnits="userSpaceOnUse">
        <rect width={w} height={w} fill={tone.primary} />
        <circle cx={3 * scale} cy={3 * scale} r={1.35 * scale} fill={tone.secondary} fillOpacity={0.72} />
        <circle cx={9 * scale} cy={9 * scale} r={1.1 * scale} fill={tone.secondary} fillOpacity={0.54} />
      </pattern>
    );
  }
  const w = 12 * scale;
  return (
    <pattern id={id} width={w} height={w} patternUnits="userSpaceOnUse">
      <rect width={w} height={w} fill={tone.primary} />
      <path
        d={`M0 ${2 * scale}h${w}M0 ${6 * scale}h${w}M0 ${10 * scale}h${w}`}
        stroke={thread}
        strokeOpacity={0.042}
        strokeWidth={0.65 * scale}
      />
      <path
        d={`M${2 * scale} 0v${w}M${6 * scale} 0v${w}M${10 * scale} 0v${w}`}
        stroke={thread}
        strokeOpacity={0.032}
        strokeWidth={0.65 * scale}
      />
    </pattern>
  );
}

/**
 * #1 · Folded Valet Table — Today's main outfit preview and live "Pick your own" builder.
 * Renders retail-folded garments with measured OKLab palettes, fabric patterns, threaded waist belts,
 * paired top-down shoes, and an optional zero-cutout interior photo weave toggle.
 */
export function Lookbook({
  pieces,
  live = false,
  focusedId = null,
  onFocusPiece,
}: {
  pieces: Piece[];
  live?: boolean;
  focusedId?: number | null;
  onFocusPiece?: (id: number | null) => void;
}) {
  const ns = cleanSvgId(useId());
  const [localHover, setLocalHover] = useState<number | null>(null);
  const [photoWeave, setPhotoWeave] = useState(false);

  const activeId = focusedId ?? localHover;
  const valet = planValet(pieces);
  const names = pieces.map((p) => p.name);
  const hasAnyPhoto = pieces.some((p) => Boolean(p.photo));

  const patId = (pieceId: number) => `${ns}-p-${pieceId}`;
  const dropFilter = `url(#${ns}-drop)`;
  const lapelFilter = `url(#${ns}-lapel)`;
  const sheenFill = `url(#${ns}-sheen)`;

  const hoverProps = (id: number) => ({
    className: activeId === null ? 'valet-piece' : activeId === id ? 'valet-piece is-focused' : 'valet-piece is-dimmed',
    onPointerEnter: () => {
      setLocalHover(id);
      onFocusPiece?.(id);
    },
    onPointerLeave: () => {
      setLocalHover(null);
      onFocusPiece?.(null);
    },
  });

  const hasOuter = Boolean(valet.outerwear);

  return (
    <div
      className="lookbook"
      role="group"
      aria-label={names.length ? `Outfit valet preview: ${names.join(', ')}` : 'Outfit valet preview, nothing chosen yet'}
      aria-live={live ? 'polite' : undefined}
    >
      <div className="valet-stage">
      <svg viewBox="0 0 400 456" className="valet-svg" aria-hidden="true">
        <defs>
          {pieces.map((p) => (
            <FabricPattern key={p.id} id={patId(p.id)} piece={p} photoUrl={photoWeave ? p.photo : null} />
          ))}
          <filter id={`${ns}-drop`} x="-15%" y="-12%" width="135%" height="135%">
            <feDropShadow dx="0" dy="6" stdDeviation="5.5" floodColor="#121110" floodOpacity="0.18" />
            <feDropShadow dx="0" dy="1.5" stdDeviation="1.4" floodColor="#121110" floodOpacity="0.11" />
          </filter>
          <filter id={`${ns}-lapel`} x="-20%" y="-20%" width="150%" height="150%">
            <feDropShadow dx="0" dy="2.5" stdDeviation="2.5" floodColor="#000000" floodOpacity="0.22" />
          </filter>
          <linearGradient id={`${ns}-sheen`} x1="0" y1="0" x2="1" y2="0.38">
            <stop offset="0%" stopColor="#ffffff" stopOpacity="0.11" />
            <stop offset="48%" stopColor="#ffffff" stopOpacity="0" />
            <stop offset="100%" stopColor="#000000" stopOpacity="0.13" />
          </linearGradient>
        </defs>

        {/* Subtle stitched valet mat border */}
        <rect
          x="14"
          y="14"
          width="372"
          height="428"
          rx="16"
          fill="none"
          stroke="currentColor"
          strokeOpacity="0.11"
          strokeDasharray="3 3"
        />

        {/* Ghost guides in "Pick your own" for slots not chosen yet */}
        {live &&
          valet.missingSlots.map((slot) => {
            if (slot === 'top') {
              return (
                <g key="ghost-top" className="valet-ghost" transform={`translate(${hasOuter ? 112 : 66}, ${hasOuter ? 54 : 36})`}>
                  <rect x="8" y="8" width="154" height="164" rx="14" />
                  <text x="85" y="94" textAnchor="middle">
                    Top
                  </text>
                </g>
              );
            }
            if (slot === 'bottom') {
              return (
                <g key="ghost-bottom" className="valet-ghost" transform="translate(46, 236)">
                  <rect x="6" y="4" width="124" height="176" rx="8" />
                  <text x="68" y="96" textAnchor="middle">
                    Bottom
                  </text>
                </g>
              );
            }
            return (
              <g key="ghost-shoes" className="valet-ghost" transform="translate(236, 276)">
                <rect x="6" y="6" width="50" height="140" rx="22" />
                <rect x="64" y="6" width="50" height="140" rx="22" />
                <text x="60" y="80" textAnchor="middle">
                  Shoes
                </text>
              </g>
            );
          })}

        {/* 1. Outerwear folded & draped behind-left */}
        {valet.outerwear && (
          <g
            {...hoverProps(valet.outerwear.piece.id)}
            filter={dropFilter}
            transform="translate(24, 24) rotate(-3.5 88 100)"
          >
            <ValetOuter
              piece={valet.outerwear.piece}
              kind={valet.outerwear.kind}
              fill={`url(#${patId(valet.outerwear.piece.id)})`}
              sheen={sheenFill}
              lapelFilter={lapelFilter}
            />
          </g>
        )}

        {/* 2. Bottom folded lengthwise lower-left (with threaded waist belt if present) */}
        {valet.bottom && (
          <g {...hoverProps(valet.bottom.piece.id)} filter={dropFilter} transform="translate(46, 236) rotate(1.1 70 90)">
            <ValetBottom
              piece={valet.bottom.piece}
              kind={valet.bottom.kind}
              fill={`url(#${patId(valet.bottom.piece.id)})`}
              sheen={sheenFill}
            />
            {valet.waistBelt && (
              <g
                {...hoverProps(valet.waistBelt.id)}
                onPointerEnter={(e) => {
                  e.stopPropagation();
                  setLocalHover(valet.waistBelt!.id);
                  onFocusPiece?.(valet.waistBelt!.id);
                }}
              >
                <ValetWaistBelt
                  belt={valet.waistBelt}
                  beltFill={`url(#${patId(valet.waistBelt.id)})`}
                  loopFill={`url(#${patId(valet.bottom.piece.id)})`}
                  loopStroke={garmentTone(valet.bottom.piece.swatches).stroke}
                  y={6}
                  width={129}
                />
              </g>
            )}
          </g>
        )}

        {/* 3. Folded One-Piece (Dress / Jumpsuit) OR Retail-Folded Top */}
        {valet.onePiece ? (
          <g
            {...hoverProps(valet.onePiece.piece.id)}
            filter={dropFilter}
            transform={`translate(${hasOuter ? 96 : 56}, ${hasOuter ? 48 : 32})`}
          >
            <ValetOnePiece
              piece={valet.onePiece.piece}
              kind={valet.onePiece.kind}
              fill={`url(#${patId(valet.onePiece.piece.id)})`}
              sheen={sheenFill}
            />
            {valet.waistBelt && (
              <g
                {...hoverProps(valet.waistBelt.id)}
                onPointerEnter={(e) => {
                  e.stopPropagation();
                  setLocalHover(valet.waistBelt!.id);
                  onFocusPiece?.(valet.waistBelt!.id);
                }}
              >
                <ValetWaistBelt
                  belt={valet.waistBelt}
                  beltFill={`url(#${patId(valet.waistBelt.id)})`}
                  loopFill={`url(#${patId(valet.onePiece.piece.id)})`}
                  loopStroke={garmentTone(valet.onePiece.piece.swatches).stroke}
                  y={136}
                  width={142}
                  x={15}
                />
              </g>
            )}
          </g>
        ) : (
          valet.top && (
            <g
              {...hoverProps(valet.top.piece.id)}
              filter={dropFilter}
              transform={`translate(${hasOuter ? 112 : 66}, ${hasOuter ? 54 : 36})`}
            >
              <ValetTop
                piece={valet.top.piece}
                kind={valet.top.kind}
                fill={`url(#${patId(valet.top.piece.id)})`}
                sheen={sheenFill}
                lapelFilter={lapelFilter}
              />
            </g>
          )
        )}

        {/* 4. Paired Top-Down Shoes lower-right */}
        {valet.shoes && (
          <g {...hoverProps(valet.shoes.piece.id)} filter={dropFilter} transform="translate(234, 278) rotate(-2.8 58 76)">
            <ValetShoes piece={valet.shoes.piece} kind={valet.shoes.kind} fill={`url(#${patId(valet.shoes.piece.id)})`} />
          </g>
        )}

        {/* 5. Side Valet Tray items (watch, bag, cap, unmounted belt, or pinked cloth swatches) */}
        {valet.trays.map((tray, idx) => (
          <g
            key={tray.piece.id}
            {...hoverProps(tray.piece.id)}
            filter={dropFilter}
            transform={`translate(304, ${30 + idx * 62})`}
          >
            <ValetTrayAccessory
              piece={tray.piece}
              kind={tray.kind}
              fill={`url(#${patId(tray.piece.id)})`}
              sheen={sheenFill}
            />
          </g>
        ))}
      </svg>

      {pieces.length === 0 && <p className="lay-empty">Tap pieces below to lay out your outfit.</p>}

      {hasAnyPhoto && (
        <button
          type="button"
          className="lay-toggle"
          aria-pressed={photoWeave}
          onClick={() => setPhotoWeave((v) => !v)}
          title="Fill garments with interior fabric samples from your uploaded photos"
        >
          {photoWeave ? 'Photo weave' : 'Color weave'}
        </button>
      )}
      </div>
      {pieces.length > 0 && <RealPhotos pieces={pieces} />}
    </div>
  );
}

/** The uploaded photo for each piece, in body order, labeled so the drawing can be matched to the closet. */
export function RealPhotos({
  pieces,
  enlarge = true,
  compact = false,
}: {
  pieces: TotemPiece[];
  /** False when this strip sits inside another button (a collapsed preview). */
  enlarge?: boolean;
  compact?: boolean;
}) {
  const ordered = pieces.toSorted((a, b) => BODY_ORDER.indexOf(a.category) - BODY_ORDER.indexOf(b.category) || a.id - b.id);
  const [zoom, setZoom] = useState<number | null>(null);
  const open = ordered.find((p) => p.id === zoom);

  useEffect(() => {
    if (zoom == null) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setZoom(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [zoom]);

  return (
    <div className={compact ? 'real-photos real-photos-compact' : 'real-photos'}>
      <p className="real-photos-label">The pieces</p>
      <ul>
        {ordered.map((p) => {
          const label = `#${p.id} ${capitalize(p.name)}`;
          const frame = (
            <>
              <span className="real-photo-frame">
                {p.photo ? <img src={p.photo} alt="" /> : <span className="real-photo-empty">No photo</span>}
              </span>
              <span className="real-photo-id">#{p.id}</span>
              <span className="real-photo-name">{capitalize(p.name)}</span>
            </>
          );
          return (
            <li key={p.id}>
              {enlarge && p.photo ? (
                <button type="button" className="real-photo" onClick={() => setZoom(p.id)} aria-label={`Enlarge ${label}`}>
                  {frame}
                </button>
              ) : (
                <div className="real-photo" aria-label={label}>
                  {frame}
                </div>
              )}
            </li>
          );
        })}
      </ul>
      {enlarge &&
        open?.photo &&
        createPortal(
          <div className="photo-zoom" role="dialog" aria-modal="true" aria-label={`#${open.id} ${capitalize(open.name)}`} onClick={() => setZoom(null)}>
            <button type="button" className="photo-zoom-close" onClick={() => setZoom(null)}>
              Close
            </button>
            <img src={open.photo} alt="" />
            <p>
              #{open.id} {capitalize(open.name)}
            </p>
          </div>,
          document.body,
        )}
    </div>
  );
}

function ValetOuter({
  piece,
  kind,
  fill,
  sheen,
  lapelFilter,
}: {
  piece: Piece;
  kind: OuterKind;
  fill: string;
  sheen: string;
  lapelFilter: string;
}) {
  const tone = garmentTone(piece.swatches);
  const h = kind === 'coat' ? 234 : 194;
  const body = `M26 16 C42 8 64 6 88 6 C112 6 134 8 150 16 C158 20 162 28 162 40 L160 ${h} C160 ${h + 6} 155 ${h + 10} 148 ${h + 10} L28 ${h + 10} C21 ${h + 10} 16 ${h + 6} 16 ${h} L14 40 C14 28 18 20 26 16 Z`;
  return (
    <>
      <path d={body} fill={fill} stroke={tone.stroke} strokeWidth={1.4} />
      <path d={body} fill={sheen} pointerEvents="none" />
      {/* Folded sleeve tucked diagonally */}
      <path d="M16 32 L54 128 L20 136 L14 42 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.2} filter={lapelFilter} />
      {kind === 'coat' || kind === 'blazer' ? (
        <>
          <path
            d="M62 8 L46 48 L58 55 L50 64 L88 122 L88 22 Z"
            fill={tone.shadow}
            fillOpacity={0.24}
            stroke={tone.stroke}
            strokeWidth={1.2}
            filter={lapelFilter}
          />
          <path
            d="M114 8 L130 48 L118 55 L126 64 L88 122 L88 22 Z"
            fill={fill}
            stroke={tone.stroke}
            strokeWidth={1.2}
            filter={lapelFilter}
          />
        </>
      ) : kind === 'cardigan' ? (
        <>
          <path d="M60 8 L88 94 L116 8" fill="none" stroke={tone.stroke} strokeWidth={2.2} />
          <line x1={88} y1={94} x2={88} y2={h + 8} stroke={tone.stitch} strokeWidth={1.3} />
        </>
      ) : (
        <>
          <path d="M62 8 L50 32 L76 38 L88 20 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.2} />
          <path d="M114 8 L126 32 L100 38 L88 20 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.2} />
          <rect x={30} y={64} width={34} height={36} rx={3} fill="none" stroke={tone.stitch} strokeWidth={1.2} />
        </>
      )}
      <circle cx={84} cy={140} r={3.2} fill={tone.shadow} stroke={tone.stitch} strokeWidth={1} />
      <circle cx={84} cy={166} r={3.2} fill={tone.shadow} stroke={tone.stitch} strokeWidth={1} />
    </>
  );
}

function ValetTop({
  piece,
  kind,
  fill,
  sheen,
  lapelFilter,
}: {
  piece: Piece;
  kind: TopKind;
  fill: string;
  sheen: string;
  lapelFilter: string;
}) {
  const tone = garmentTone(piece.swatches);
  const body =
    'M22 18 C40 10 62 8 86 8 C110 8 132 10 150 18 C160 22 164 30 164 42 L162 166 C162 173 157 177 150 177 L22 177 C15 177 10 173 10 166 L8 42 C8 30 12 22 22 18 Z';
  const btnColor = tone.isLight ? '#7c7e82' : '#f3f0e8';

  return (
    <>
      <path d={body} fill={fill} stroke={tone.stroke} strokeWidth={1.4} />
      <path d={body} fill={sheen} pointerEvents="none" />
      <path d="M22 24 C28 68 26 122 24 174 M150 24 C144 68 146 122 148 174" fill="none" stroke={tone.stitch} strokeWidth={0.9} />

      {(kind === 'shirt' || kind === 'polo') && (
        <>
          <ellipse cx={86} cy={18} rx={28} ry={11} fill={tone.shadow} stroke={tone.stroke} strokeWidth={1.2} />
          <path d="M56 14 C52 26 48 38 46 46 L78 34 L86 24 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.3} filter={lapelFilter} />
          <path d="M116 14 C120 26 124 38 126 46 L94 34 L86 24 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.3} filter={lapelFilter} />
          <rect x={81} y={26} width={10} height={kind === 'polo' ? 56 : 150} fill={fill} stroke={tone.stitch} strokeWidth={1} />
          {(kind === 'polo' ? [42, 62] : [46, 76, 106, 136, 162]).map((y) => (
            <circle key={y} cx={86} cy={y} r={2.1} fill={btnColor} stroke={tone.stroke} strokeWidth={0.6} />
          ))}
        </>
      )}

      {kind === 'blouse' && (
        <>
          <path d="M54 14 C66 34 106 34 118 14 C104 8 68 8 54 14 Z" fill={tone.shadow} stroke={tone.stroke} strokeWidth={1.2} />
          <path d="M86 28 L82 62 L86 68 L90 62 Z" fill={tone.shadow} fillOpacity={0.35} stroke={tone.stitch} strokeWidth={1} />
        </>
      )}

      {kind === 'quarter-zip' && (
        <>
          <path d="M56 18 C56 6 116 6 116 18 L118 32 C98 38 74 38 54 32 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.3} filter={lapelFilter} />
          <ellipse cx={86} cy={15} rx={24} ry={6} fill={tone.shadow} stroke={tone.stroke} strokeWidth={1} />
          <line x1={86} y1={21} x2={86} y2={88} stroke="#b5bac2" strokeWidth={2.6} strokeLinecap="round" />
          <rect x={83} y={82} width={6} height={11} rx={2} fill="#d4d8de" stroke="#333539" strokeWidth={0.9} />
        </>
      )}

      {kind === 'hoodie' && (
        <>
          <path d="M46 22 C44 2 128 2 126 22 C110 34 62 34 46 22 Z" fill={tone.shadow} fillOpacity={0.45} stroke={tone.stroke} strokeWidth={1.3} />
          <path d="M77 28 L75 70 M95 28 L97 70" stroke={tone.stitch} strokeWidth={1.8} strokeLinecap="round" />
          <path d="M38 118 L134 118 L142 164 L30 164 Z" fill="none" stroke={tone.stitch} strokeWidth={1.1} />
        </>
      )}

      {kind === 'tank' && (
        <path d="M54 10 C60 44 112 44 118 10" fill={tone.shadow} fillOpacity={0.3} stroke={tone.stroke} strokeWidth={1.4} />
      )}

      {(kind === 'sweater' || kind === 't-shirt') && (
        <>
          <path d="M56 14 C66 32 106 32 116 14 C104 8 68 8 56 14 Z" fill={tone.shadow} stroke={tone.stroke} strokeWidth={1.2} />
          <path
            d="M51 16 C64 38 108 38 121 16"
            fill="none"
            stroke={tone.stitch}
            strokeWidth={2.8}
            strokeDasharray={kind === 'sweater' ? '2.5 2' : undefined}
          />
        </>
      )}
    </>
  );
}

function ValetOnePiece({
  piece,
  kind,
  fill,
  sheen,
}: {
  piece: Piece;
  kind: 'dress' | 'jumpsuit';
  fill: string;
  sheen: string;
}) {
  const tone = garmentTone(piece.swatches);
  const body =
    kind === 'jumpsuit'
      ? 'M32 16 C52 8 120 8 140 16 L152 142 L156 302 L92 302 L86 190 L80 302 L16 302 L20 142 Z'
      : 'M34 16 C54 8 118 8 138 16 L146 138 L164 304 C122 312 50 312 8 304 L26 138 Z';
  return (
    <>
      <path d={body} fill={fill} stroke={tone.stroke} strokeWidth={1.4} strokeLinejoin="round" />
      <path d={body} fill={sheen} pointerEvents="none" />
      <path d="M58 14 C72 34 100 34 114 14" fill={tone.shadow} fillOpacity={0.35} stroke={tone.stroke} strokeWidth={1.3} />
      <line x1={26} y1={142} x2={146} y2={142} stroke={tone.stitch} strokeWidth={1.2} />
    </>
  );
}

function ValetBottom({
  piece,
  kind,
  fill,
  sheen,
}: {
  piece: Piece;
  kind: BottomKind;
  fill: string;
  sheen: string;
}) {
  const isJeans = kind === 'jeans';
  const tone = garmentTone(piece.swatches, isJeans);
  if (kind === 'skirt') {
    const skirt = 'M14 4 L124 4 L140 156 C100 164 38 164 -2 156 Z';
    return (
      <>
        <path d={skirt} fill={fill} stroke={tone.stroke} strokeWidth={1.4} strokeLinejoin="round" />
        <path d={skirt} fill={sheen} pointerEvents="none" />
        <line x1={12} y1={22} x2={126} y2={22} stroke={tone.stitch} strokeWidth={1.2} />
        <line x1={52} y1={24} x2={44} y2={156} stroke={tone.stitch} strokeWidth={0.95} />
        <line x1={86} y1={24} x2={94} y2={156} stroke={tone.stitch} strokeWidth={0.95} />
      </>
    );
  }

  const legH = kind === 'shorts' ? 128 : 192;
  const front = `M6 4 L132 4 L128 ${legH} C128 ${legH + 4} 124 ${legH + 7} 119 ${legH + 7} L15 ${legH + 7} C10 ${legH + 7} 6 ${legH + 4} 6 ${legH} Z`;
  return (
    <>
      <rect x={14} y={8} width={124} height={legH} rx={6} fill={tone.shadow} stroke={tone.stroke} strokeWidth={1.2} />
      <path d={front} fill={fill} stroke={tone.stroke} strokeWidth={1.4} />
      <rect x={6} y={4} width={124} height={legH} rx={5} fill={sheen} pointerEvents="none" />
      <line x1={6} y1={22} x2={131} y2={22} stroke={tone.stitch} strokeWidth={1.2} />
      <path d="M18 24 C22 52 36 66 56 68" fill="none" stroke={tone.stitch} strokeWidth={1.3} />
      {isJeans && <path d="M24 32 L46 34 L44 48 L22 46 Z" fill="none" stroke={tone.stitch} strokeWidth={1} />}
      {kind === 'trousers' && <line x1={68} y1={28} x2={66} y2={legH} stroke={tone.stitch} strokeWidth={1} />}
      <line
        x1={8}
        y1={legH - 12}
        x2={127}
        y2={legH - 12}
        stroke={tone.stitch}
        strokeWidth={1.2}
        strokeDasharray={isJeans ? '3 2' : undefined}
      />
    </>
  );
}

function ValetWaistBelt({
  belt,
  beltFill,
  loopFill,
  loopStroke,
  x = 4,
  y = 6,
  width = 129,
}: {
  belt: Piece;
  beltFill: string;
  loopFill: string;
  loopStroke: string;
  x?: number;
  y?: number;
  width?: number;
}) {
  const tone = garmentTone(belt.swatches);
  const mid = x + width / 2;
  return (
    <>
      <rect x={x} y={y} width={width} height={14} rx={2.5} fill={beltFill} stroke={tone.stroke} strokeWidth={1} />
      <rect x={x + 22} y={y - 2} width={6} height={18} rx={1.5} fill={loopFill} stroke={loopStroke} strokeWidth={0.9} />
      <rect x={x + width - 28} y={y - 2} width={6} height={18} rx={1.5} fill={loopFill} stroke={loopStroke} strokeWidth={0.9} />
      <rect x={mid - 9} y={y - 1.5} width={18} height={17} rx={3} fill="none" stroke="#cfd3d9" strokeWidth={2.4} />
      <line x1={mid - 2} y1={y + 7} x2={mid + 6} y2={y + 7} stroke="#cfd3d9" strokeWidth={1.8} />
    </>
  );
}

function ValetShoes({ piece, kind, fill }: { piece: Piece; kind: ShoeKind; fill: string }) {
  const tone = garmentTone(piece.swatches);
  const insole = kind === 'sneakers' ? '#eae6dc' : '#c9ae8c';
  const soleEdge = kind === 'sneakers' ? (tone.isLight ? '#dcd8ce' : '#f3f0e8') : '#2b211a';

  const renderShoe = (key: string, xOffset: number, mirror: boolean) => (
    <g key={key} transform={`translate(${xOffset}, 0)${mirror ? ' scale(-1, 1) translate(-56, 0)' : ''}`}>
      <path
        d="M28 4 C43 4 51 18 50 46 C49 70 46 92 47 118 C48 138 42 150 28 150 C14 150 9 138 11 118 C13 92 10 70 8 46 C7 18 14 4 28 4 Z"
        fill={soleEdge}
        stroke={tone.stroke}
        strokeWidth={1.1}
      />
      <path
        d="M28 7 C41 7 48 20 47 46 C46 70 43 92 44 117 C45 135 40 146 28 146 C16 146 12 135 14 117 C16 92 13 70 11 46 C10 20 16 7 28 7 Z"
        fill={kind === 'sandals' ? insole : fill}
        stroke={tone.stroke}
        strokeWidth={1.2}
      />

      {kind === 'boots' ? (
        <>
          <ellipse cx={28} cy={112} rx={13} ry={22} fill={tone.shadow} stroke={tone.stroke} strokeWidth={1.2} />
          <rect x={11} y={102} width={4} height={20} rx={1.5} fill="#181716" />
          <rect x={42} y={102} width={4} height={20} rx={1.5} fill="#181716" />
          <rect x={25} y={134} width={6} height={10} rx={1.5} fill={tone.shadow} stroke={tone.stroke} strokeWidth={0.8} />
        </>
      ) : kind === 'sandals' ? (
        <>
          <rect x={11} y={32} width={34} height={14} rx={3} fill={fill} stroke={tone.stroke} strokeWidth={1.1} />
          <rect x={12} y={58} width={32} height={14} rx={3} fill={fill} stroke={tone.stroke} strokeWidth={1.1} />
        </>
      ) : (
        <>
          <path
            d="M28 68 C37 68 41 84 40 114 C39 132 35 140 28 140 C21 140 17 132 16 114 C15 84 19 68 28 68 Z"
            fill={insole}
            stroke={tone.stroke}
            strokeWidth={1.1}
          />
          <ellipse cx={28} cy={122} rx={6} ry={10} fill="none" stroke="rgb(26 25 23 / 0.18)" strokeWidth={0.8} />
        </>
      )}

      {kind === 'loafers' && (
        <>
          <path d="M16 48 C16 20 40 20 40 48" fill="none" stroke={tone.stitch} strokeWidth={1.2} strokeDasharray="2.5 1.8" />
          <path d="M13 56 C22 51 34 51 43 56 L42 66 C34 62 22 62 14 66 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.1} />
          <rect x={23} y={56.5} width={10} height={4} rx={2} fill={tone.shadow} />
        </>
      )}

      {kind === 'sneakers' && (
        <>
          <path d="M16 32 C22 27 34 27 40 32" fill="none" stroke={tone.stitch} strokeWidth={1.1} />
          {[42, 50, 58, 66].map((ly) => (
            <g key={ly}>
              <line x1={18} y1={ly} x2={38} y2={ly} stroke="#f3f0e8" strokeWidth={2.2} strokeLinecap="round" />
              <line x1={18} y1={ly} x2={38} y2={ly} stroke="rgb(0 0 0 / 0.22)" strokeWidth={0.6} />
            </g>
          ))}
        </>
      )}
    </g>
  );

  return (
    <>
      {renderShoe('left', 0, false)}
      {renderShoe('right', 60, true)}
    </>
  );
}

function ValetTrayAccessory({
  piece,
  kind,
  fill,
  sheen,
}: {
  piece: Piece;
  kind: AccessoryKind;
  fill: string;
  sheen: string;
}) {
  const tone = garmentTone(piece.swatches);
  if (kind === 'watch') {
    return (
      <g transform="translate(14, 0) rotate(4 20 28)">
        <rect x={13} y={0} width={14} height={18} rx={2.5} fill={fill} stroke={tone.stroke} strokeWidth={1} />
        <rect x={13} y={36} width={14} height={18} rx={2.5} fill={fill} stroke={tone.stroke} strokeWidth={1} />
        <circle cx={20} cy={27} r={13} fill="#d8dce2" stroke="#6e737b" strokeWidth={1.1} />
        <circle cx={20} cy={27} r={10.5} fill="#f5f2ea" stroke="#888a8e" strokeWidth={0.8} />
        <line x1={20} y1={27} x2={20} y2={20} stroke="#1b1c1f" strokeWidth={1.4} strokeLinecap="round" />
        <line x1={20} y1={27} x2={25} y2={29} stroke="#1b1c1f" strokeWidth={1.2} strokeLinecap="round" />
      </g>
    );
  }
  if (kind === 'bag') {
    return (
      <g transform="translate(8, 2)">
        <path d="M17 12 C17 1 39 1 39 12" fill="none" stroke={tone.primary} strokeWidth={2.4} strokeLinecap="round" />
        <path d="M6 12 L50 12 L53 48 C53 51 50 53 47 53 L9 53 C6 53 3 51 3 48 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.2} />
        <line x1={10} y1={20} x2={46} y2={20} stroke={tone.stitch} strokeWidth={1} />
      </g>
    );
  }
  if (kind === 'hat') {
    return (
      <g transform="translate(6, 6)">
        <path d="M8 28 C8 8 48 8 48 28 Z" fill={fill} stroke={tone.stroke} strokeWidth={1.2} />
        <path d="M4 28 C20 34 44 34 58 27 C48 39 18 39 4 28 Z" fill={tone.shadow} stroke={tone.stroke} strokeWidth={1.1} />
      </g>
    );
  }
  if (kind === 'belt') {
    return (
      <g transform="translate(6, 12)">
        <rect x={2} y={8} width={56} height={14} rx={7} fill={fill} stroke={tone.stroke} strokeWidth={1.2} />
        <rect x={22} y={6} width={16} height={18} rx={3} fill="none" stroke="#cfd3d9" strokeWidth={2.2} />
      </g>
    );
  }
  // Pinking-shears folded cloth swatch fallback (scarf, tie, pocket square, or extra layer)
  const swatchD = pinkedPath(64, 46, 5);
  return (
    <g transform="translate(4, 4) rotate(-2 32 23)">
      <path d={swatchD} fill={fill} stroke={tone.stroke} strokeWidth={1.1} />
      <path d={swatchD} fill={sheen} pointerEvents="none" />
      <title>{capitalize(piece.name)}</title>
    </g>
  );
}

/**
 * Mini-#2 · Albers Proportion Totem — compact vertical color-and-proportion mark
 * for logged moments (`WornMoment`), later-moment previews (`DayView`), and Insights (`WearCalendar`).
 */
export function MiniTotem({ pieces, size = 'md' }: { pieces: TotemPiece[]; size?: 'sm' | 'md' }) {
  const ns = cleanSvgId(useId());
  const plan = planTotem(pieces);
  const uniquePieces = [...new Map(pieces.map((p) => [p.id, p])).values()];
  const patId = (pieceId: number) => `${ns}-tp-${pieceId}`;

  return (
    <svg
      viewBox="0 0 100 132"
      className={size === 'sm' ? 'mini-totem mini-totem-sm' : 'mini-totem'}
      aria-hidden="true"
    >
      <defs>
        {uniquePieces.map((p) => (
          <FabricPattern key={p.id} id={patId(p.id)} piece={p} scale={0.75} />
        ))}
      </defs>
      {plan.blocks.map(({ piece, block }, idx) => {
        const tone = garmentTone(piece.swatches, plan.bottomKind === 'jeans' && block.role.startsWith('leg'));
        const fill = `url(#${patId(piece.id)})`;

        if (block.role === 'skirt') {
          const d = `M${block.x + 6} ${block.y} L${block.x + block.w - 6} ${block.y} L${block.x + block.w} ${block.y + block.h} L${block.x} ${block.y + block.h} Z`;
          return <path key={`${block.role}-${idx}`} d={d} fill={fill} stroke={tone.stroke} strokeWidth={1.4} strokeLinejoin="round" />;
        }

        return (
          <g key={`${block.role}-${idx}`}>
            <rect
              x={block.x}
              y={block.y}
              width={block.w}
              height={block.h}
              rx={block.rx}
              fill={fill}
              stroke={tone.stroke}
              strokeWidth={1.35}
            />
            {block.role === 'belt' && (
              <rect x={45} y={block.y - 0.8} width={10} height={block.h + 1.6} rx={1.5} fill="none" stroke="#cfd3d9" strokeWidth={1.8} />
            )}
            {(block.role === 'shoe-left' || block.role === 'shoe-right') && (
              <rect
                x={block.x + 2}
                y={block.y + block.h - 3.5}
                width={block.w - 4}
                height={2.5}
                rx={1}
                fill={plan.shoeKind === 'sneakers' ? '#f3f0e8' : '#241c17'}
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}
