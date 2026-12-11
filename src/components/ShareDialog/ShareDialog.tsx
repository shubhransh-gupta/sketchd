import { useState, useRef, useEffect, type FormEvent } from 'react';
import { X, Copy, Check, Share2, Download, Clock, AlertTriangle, Cloud } from 'lucide-react';
import { getShareUrl, type ShareMode } from '../../lib/id';
import { exportDrawingJson, isValidDrawingTitle } from '../../lib/storage';
import { useDrawing } from '../../context/drawing-context-value';
import type { RetentionHours } from '../../types';
import styles from './ShareDialog.module.css';

interface ShareDialogProps {
  drawingId: string;
  readOnly?: boolean;
  onClose: () => void;
}

function formatExpiry(expiresAt?: string): string | null {
  if (!expiresAt) return null;
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return null;
  return date.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

export function ShareDialog({ drawingId, readOnly = false, onClose }: ShareDialogProps) {
  const { state, setTitle, setTtlHours, save, addToast } = useDrawing();
  const [copied, setCopied] = useState(false);
  const [updatingTtl, setUpdatingTtl] = useState(false);
  const [shareMode, setShareMode] = useState<ShareMode>('view');

  const hasValidTitle = readOnly || isValidDrawingTitle(state.document.metadata.title);
  const [nameInput, setNameInput] = useState(() =>
    isValidDrawingTitle(state.document.metadata.title) ? state.document.metadata.title : '',
  );
  const [nameError, setNameError] = useState<string | null>(null);
  const [submittingName, setSubmittingName] = useState(false);
  const nameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!hasValidTitle) {
      nameInputRef.current?.focus();
    }
  }, [hasValidTitle]);

  const shareUrl = getShareUrl(drawingId, shareMode);

  const isLocalOnly = state.lastSaveResult?.source === 'local';
  const expiresAt =
    (state.lastSaveResult?.source === 'cloud' ? state.lastSaveResult.expiresAt : undefined) ??
    state.document.metadata.expiresAt;
  const formattedExpiry = formatExpiry(expiresAt);

  const handleNameSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = nameInput.trim();
    if (!isValidDrawingTitle(trimmed)) {
      setNameError('Please enter a drawing name (not empty or "Untitled").');
      nameInputRef.current?.focus();
      return;
    }
    setNameError(null);
    setSubmittingName(true);
    try {
      setTitle(trimmed);
      await save(state.ttlHours, trimmed);
    } finally {
      setSubmittingName(false);
    }
  };

  const handleRetentionChange = async (hours: RetentionHours) => {
    if (hours === state.ttlHours || updatingTtl) return;
    setTtlHours(hours);
    if (!hasValidTitle) return;
    setUpdatingTtl(true);
    try {
      await save(hours);
    } finally {
      setUpdatingTtl(false);
    }
  };

  const handleDownload = () => {
    exportDrawingJson(state.document);
    addToast({ type: 'success', title: 'Downloaded .sketchd.json', duration: 2500 });
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      addToast({ type: 'success', title: 'Link copied', duration: 2000 });
      setTimeout(() => setCopied(false), 2000);
    } catch {
      addToast({ type: 'error', title: 'Failed to copy link', duration: 3000 });
    }
  };

  const webShare = async () => {
    if (navigator.share) {
      try {
        await navigator.share({
          title: "Sketch'd drawing",
          text: 'Check out this drawing',
          url: shareUrl,
        });
      } catch {
        // User cancelled
      }
    }
  };

  return (
    <div className={styles.overlay} onClick={onClose} role="presentation">
      <div
        className={styles.dialog}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-labelledby="share-title"
        aria-modal="true"
      >
        <div className={styles.header}>
          <h2 id="share-title" className={styles.title}>
            {hasValidTitle ? 'Share drawing' : 'Name your drawing before sharing'}
          </h2>
          <button className={styles.close} onClick={onClose} aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {!hasValidTitle ? (
          <form onSubmit={handleNameSubmit} noValidate>
            <p className={styles.description}>
              Give your drawing a name before creating a shareable link.
            </p>

            <div className={styles.nameField}>
              <input
                ref={nameInputRef}
                type="text"
                className={`${styles.nameInput} ${nameError ? styles.nameInputError : ''}`}
                value={nameInput}
                onChange={(e) => {
                  setNameInput(e.target.value);
                  if (nameError) setNameError(null);
                }}
                placeholder="e.g. System Architecture"
                aria-label="Drawing name"
                aria-invalid={Boolean(nameError)}
                disabled={submittingName}
              />
              {nameError && (
                <p className={styles.errorText} role="alert">
                  {nameError}
                </p>
              )}
            </div>

            <div className={styles.retentionRow}>
              <span className={styles.retentionLabel}>Link retention</span>
              <div className={styles.retentionToggle} role="group" aria-label="Link retention duration">
                {([48, 168] as RetentionHours[]).map((hours) => (
                  <button
                    key={hours}
                    type="button"
                    className={`${styles.retentionOption} ${state.ttlHours === hours ? styles.retentionActive : ''}`}
                    onClick={() => handleRetentionChange(hours)}
                    disabled={submittingName}
                    aria-pressed={state.ttlHours === hours}
                  >
                    {hours === 168 ? '7 days' : '48 hours'}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="submit"
              className={styles.copyButton}
              disabled={submittingName}
            >
              {submittingName ? 'Saving...' : 'Save & Create Share Link'}
            </button>
          </form>
        ) : (
          <>
            {isLocalOnly ? (
              <div className={styles.warningBanner} role="alert">
                <AlertTriangle size={16} className={styles.bannerIcon} aria-hidden="true" />
                <div>
                  <strong>Saved locally only.</strong> Cloud persistence is unavailable, so this link only works in this browser. Download <code>.sketchd.json</code> below to move it to another device.
                </div>
              </div>
            ) : (
              <div className={styles.statusBanner}>
                <Cloud size={16} className={styles.bannerIcon} aria-hidden="true" />
                <div>
                  <strong>{shareMode === 'edit' ? 'Editable link active.' : 'Cloud link active.'}</strong>{' '}
                  {shareMode === 'edit'
                    ? 'Anyone with this link can edit and save changes to this drawing.'
                    : 'Anyone with this link can view or extract it on any device.'}
                  {formattedExpiry && (
                    <span className={styles.expiryText}>
                      <Clock size={12} aria-hidden="true" /> Expires {formattedExpiry}
                    </span>
                  )}
                </div>
              </div>
            )}

            <div className={styles.retentionRow}>
              <span className={styles.retentionLabel}>Link access</span>
              <div className={styles.retentionToggle} role="group" aria-label="Share link access mode">
                <button
                  type="button"
                  className={`${styles.retentionOption} ${shareMode === 'view' ? styles.retentionActive : ''}`}
                  onClick={() => setShareMode('view')}
                  aria-pressed={shareMode === 'view'}
                >
                  View Only
                </button>
                <button
                  type="button"
                  className={`${styles.retentionOption} ${shareMode === 'edit' ? styles.retentionActive : ''}`}
                  onClick={() => setShareMode('edit')}
                  aria-pressed={shareMode === 'edit'}
                >
                  Can Edit
                </button>
              </div>
            </div>

            {!readOnly && (
              <div className={styles.retentionRow}>
                <span className={styles.retentionLabel}>Link retention</span>
                <div className={styles.retentionToggle} role="group" aria-label="Link retention duration">
                  {([48, 168] as RetentionHours[]).map((hours) => (
                    <button
                      key={hours}
                      type="button"
                      className={`${styles.retentionOption} ${state.ttlHours === hours ? styles.retentionActive : ''}`}
                      onClick={() => handleRetentionChange(hours)}
                      disabled={updatingTtl}
                      aria-pressed={state.ttlHours === hours}
                    >
                      {hours === 168 ? '7 days' : '48 hours'}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className={styles.urlBox}>
              <span className={`mono ${styles.url}`}>{shareUrl.replace(/^https?:\/\//, '')}</span>
              <button className={styles.copyIcon} onClick={copyLink} aria-label="Copy link">
                {copied ? <Check size={16} /> : <Copy size={16} />}
              </button>
            </div>

            <button className={styles.copyButton} onClick={copyLink}>
              {copied ? (
                <>
                  <Check size={16} aria-hidden="true" />
                  Link copied
                </>
              ) : (
                <>
                  <Copy size={16} aria-hidden="true" />
                  Copy link
                </>
              )}
            </button>

            <button className={styles.shareNative} onClick={handleDownload}>
              <Download size={16} aria-hidden="true" />
              Download .sketchd.json
            </button>

            {typeof navigator !== 'undefined' && 'share' in navigator && (
              <button className={styles.shareNative} onClick={webShare}>
                <Share2 size={16} aria-hidden="true" />
                Share via...
              </button>
            )}

            <p className={styles.footer}>No account required. Expired links are automatically deleted.</p>
          </>
        )}
      </div>
    </div>
  );
}
