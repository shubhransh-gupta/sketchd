import { useState, useRef, useEffect, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Check, Loader2, AlertCircle, Trash2, Download, Upload } from 'lucide-react';
import { useDrawing } from '../../context/drawing-context-value';
import { exportDrawingJson, isValidDrawingTitle, parseImportedDrawing } from '../../lib/storage';
import { Logo } from '../Logo/Logo';
import { ThemeSwitcher } from '../ThemeSwitcher/ThemeSwitcher';
import { ShareDialog } from '../ShareDialog/ShareDialog';
import { ClearAllDialog } from '../ClearAllDialog/ClearAllDialog';
import styles from './TopBar.module.css';

export function TopBar({ readOnly = false }: { readOnly?: boolean }) {
  const { state, setTitle, save, clearAll, loadDocument, addToast } = useDrawing();
  const { metadata } = state.document;
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleValue, setTitleValue] = useState(metadata.title);
  const [showShare, setShowShare] = useState(false);
  const [showClearAll, setShowClearAll] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setTitleValue(metadata.title);
  }, [metadata.title]);

  useEffect(() => {
    if (editingTitle && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingTitle]);

  const handleShare = async () => {
    if (!readOnly && !isValidDrawingTitle(metadata.title)) {
      setShowShare(true);
      return;
    }
    if (!readOnly) {
      await save();
    }
    setShowShare(true);
  };

  const handleExport = () => {
    exportDrawingJson(state.document);
    addToast({ type: 'success', title: 'Downloaded .sketchd.json', duration: 2500 });
  };

  const handleImportFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const text = await file.text();
      const imported = parseImportedDrawing(text);
      loadDocument(imported);
      addToast({
        type: 'success',
        title: 'Drawing imported',
        description: `Loaded "${imported.metadata.title}".`,
        duration: 3000,
      });
    } catch (err) {
      addToast({
        type: 'error',
        title: 'Import failed',
        description: err instanceof Error ? err.message : 'Invalid .sketchd.json file.',
        duration: 4000,
      });
    }
  };

  const handleTitleSubmit = () => {
    const trimmed = titleValue.trim() || 'Untitled drawing';
    setTitle(trimmed);
    setTitleValue(trimmed);
    setEditingTitle(false);
  };

  const saveLabel = () => {
    switch (state.saveStatus) {
      case 'saving':
        return (
          <>
            <Loader2 size={14} className={styles.spin} aria-hidden="true" />
            Saving...
          </>
        );
      case 'saved':
        return (
          <>
            <Check size={14} aria-hidden="true" />
            Saved
          </>
        );
      case 'error':
        return (
          <>
            <AlertCircle size={14} aria-hidden="true" />
            Retry
          </>
        );
      default:
        return 'Save';
    }
  };

  return (
    <>
      <header className={styles.bar} role="banner">
        <div className={styles.left}>
          <Link to="/" className={styles.logoLink} aria-label="Sketch'd home">
            <Logo size={22} />
          </Link>

          {!readOnly && (
            <div className={styles.titleArea}>
              {editingTitle ? (
                <input
                  ref={inputRef}
                  className={styles.titleInput}
                  value={titleValue}
                  onChange={(e) => setTitleValue(e.target.value)}
                  onBlur={handleTitleSubmit}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleTitleSubmit();
                    if (e.key === 'Escape') {
                      setTitleValue(metadata.title);
                      setEditingTitle(false);
                    }
                  }}
                  aria-label="Drawing title"
                />
              ) : (
                <button
                  className={styles.titleButton}
                  onClick={() => setEditingTitle(true)}
                  aria-label={`Edit title: ${metadata.title}`}
                >
                  {metadata.title}
                </button>
              )}
            </div>
          )}

          {readOnly && (
            <span className={styles.viewOnly}>View only</span>
          )}
        </div>

        <div className={styles.right}>
          {!readOnly && state.saveStatus === 'saved' && (
            <span className={styles.savedBadge} aria-live="polite">
              <Check size={12} aria-hidden="true" />
              Saved
            </span>
          )}

          {!readOnly && (
            <button
              className={`${styles.saveButton} ${state.saveStatus === 'saved' ? styles.saved : ''} ${state.saveStatus === 'error' ? styles.error : ''}`}
              onClick={() => save()}
              disabled={state.saveStatus === 'saving'}
              aria-label={state.saveStatus === 'error' ? 'Retry save' : 'Save drawing'}
            >
              {saveLabel()}
            </button>
          )}

          {!readOnly && (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.sketchd.json,application/json"
                onChange={handleImportFile}
                className={styles.hiddenInput}
                aria-label="Import .sketchd.json file"
              />
              <button
                className={styles.iconActionButton}
                onClick={() => fileInputRef.current?.click()}
                aria-label="Import .sketchd.json"
                title="Import .sketchd.json"
              >
                <Upload size={15} aria-hidden="true" />
                <span className={styles.actionLabel}>Import</span>
              </button>
              <button
                className={styles.iconActionButton}
                onClick={handleExport}
                aria-label="Download .sketchd.json"
                title="Download .sketchd.json"
              >
                <Download size={15} aria-hidden="true" />
                <span className={styles.actionLabel}>Export</span>
              </button>
            </>
          )}

          {!readOnly && (
            <button
              className={styles.clearButton}
              onClick={() => setShowClearAll(true)}
              disabled={state.document.elements.length === 0}
              aria-label="Clear all elements"
              title="Clear all"
            >
              <Trash2 size={15} aria-hidden="true" />
              <span className={styles.clearLabel}>Clear</span>
            </button>
          )}

          <button
            className={styles.shareButton}
            onClick={handleShare}
            disabled={state.saveStatus === 'saving'}
            aria-label="Share drawing"
          >
            Share
          </button>

          <ThemeSwitcher />
        </div>
      </header>

      {showShare && (
        <ShareDialog
          drawingId={metadata.id}
          readOnly={readOnly}
          onClose={() => setShowShare(false)}
        />
      )}

      {showClearAll && (
        <ClearAllDialog
          elementCount={state.document.elements.length}
          onClose={() => setShowClearAll(false)}
          onConfirm={() => {
            clearAll();
            addToast({ type: 'success', title: 'Canvas cleared', duration: 2500 });
          }}
        />
      )}
    </>
  );
}
