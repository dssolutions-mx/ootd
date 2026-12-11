'use client';
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { CameraIcon, ImageIcon, TorchIcon } from './icons';
import { coverCrop, decodeFile, toPhoto, type Photo } from './photo';
import s from './scan.module.css';

const FRAME = 4 / 5; // the viewfinder and the captured photo: the closet's tile shape
type TorchCaps = MediaTrackCapabilities & { torch?: boolean };
const torchConstraint = (on: boolean) => ({ advanced: [{ torch: on } as MediaTrackConstraintSet] });

function cameraProblem(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'Camera access is off for this site. Allow it in your browser’s settings, or use a photo instead.';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No camera found on this device. Use a photo instead.';
  if (name === 'NotReadableError') return 'Another app is using the camera. Close it and reload, or use a photo instead.';
  return 'The camera didn’t start. Use a photo instead.';
}

/**
 * Live rear camera with a 4:5 framing guide, plus photo upload (the fallback when there's no camera, no permission or no https).
 * The stream opens once and stays warm while `active` toggles between scans; it stops when the page is left.
 */
export function Camera({ active, onPhoto, onCancel }: { active: boolean; onPhoto: (p: Photo) => void; onCancel?: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [track, setTrack] = useState<MediaStreamTrack | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [torch, setTorch] = useState<boolean | null>(null); // null: this camera has no torch
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState(0);

  useEffect(() => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setFailed(window.isSecureContext ? 'This browser can’t use the camera. Use a photo instead.' : 'The live camera needs a secure (https) address. Use a photo instead.');
      return;
    }
    let stream: MediaStream | null = null;
    let cancelled = false;
    navigator.mediaDevices
      .getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 1920 } } })
      .then((st) => {
        stream = st;
        if (cancelled) return st.getTracks().forEach((t) => t.stop());
        const t = st.getVideoTracks()[0]!;
        video.current!.srcObject = st;
        setTrack(t);
        setTorch((t.getCapabilities?.() as TorchCaps | undefined)?.torch ? false : null);
      })
      .catch((err) => !cancelled && setFailed(cameraProblem(err)));
    return () => {
      cancelled = true;
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, []);

  // While the owner labels a piece, frames stop (lighter on the battery) and the torch goes off; both resume instantly.
  useEffect(() => {
    if (!track) return;
    track.enabled = active;
    if (active) video.current?.play().catch(() => {});
    else if (torch) track.applyConstraints(torchConstraint(false)).then(() => setTorch(false), () => {});
  }, [active, track, torch]);

  function shoot() {
    const v = video.current;
    if (!v?.videoWidth) return;
    setFlash((n) => n + 1);
    onPhoto(toPhoto(v, coverCrop(v.videoWidth, v.videoHeight, FRAME)));
  }

  async function upload(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ''; // so choosing the same file again still counts
    if (!file) return;
    setBusy(true);
    setError(null);
    try {
      onPhoto(await decodeFile(file));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const fileInput = (capture?: boolean) => (
    <input type="file" accept="image/*" capture={capture ? 'environment' : undefined} className="visually-hidden" onChange={upload} disabled={busy} />
  );

  return (
    <section className={s.capture} hidden={!active} aria-label="Camera">
      <div className={s.viewfinder}>
        <video ref={video} className={s.video} autoPlay muted playsInline aria-hidden="true" />
        {track && <div className={s.guide} aria-hidden="true" />}
        {!track && (
          <div className={s.finderNote}>
            {failed ? (
              <>
                <p role="status">{failed}</p>
                <div className={s.finderActions}>
                  {/* capture= opens the phone's own camera app; plain upload also offers the photo library. */}
                  <label className={`btn btn-ink ${s.fileBtn} ${s.touchOnly}`}>
                    <CameraIcon />
                    Take photo
                    {fileInput(true)}
                  </label>
                  <label className={`btn ${s.fileBtn}`}>
                    <ImageIcon />
                    Upload photo
                    {fileInput()}
                  </label>
                </div>
              </>
            ) : (
              <p role="status">Starting the camera…</p>
            )}
          </div>
        )}
        {busy && (
          <p className={s.busy} role="status">
            Opening the photo…
          </p>
        )}
        {flash > 0 && <span key={flash} className={s.flash} aria-hidden="true" />}
      </div>

      <p className={s.coach}>
        {/* Each phrase keeps its separator, so a narrow screen never starts a line with one. */}
        <span>Lay it flat on a plain, light surface ·</span> <span>fill the frame ·</span> <span>daylight if you can</span>
      </p>

      {!failed && (
        <div className={s.controls}>
          <label className={`${s.side} ${s.fileBtn}`}>
            <span className={s.round}>
              <ImageIcon />
            </span>
            Upload photo
            {fileInput()}
          </label>
          <button type="button" className={s.shutter} onClick={shoot} disabled={!track || busy} aria-label="Take the photo" />
          {torch === null ? (
            <span className={s.side} aria-hidden="true" />
          ) : (
            <button
              type="button"
              className={s.side}
              aria-pressed={torch}
              onClick={() => track!.applyConstraints(torchConstraint(!torch)).then(() => setTorch(!torch), () => setTorch(null))}
            >
              <span className={s.round}>
                <TorchIcon />
              </span>
              Torch
            </button>
          )}
        </div>
      )}

      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {onCancel && (
        <button type="button" className="text-btn" onClick={onCancel}>
          Keep the current photo
        </button>
      )}
    </section>
  );
}
