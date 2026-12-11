import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Copy, Pencil, Download, Clock } from 'lucide-react';
import { TopBar } from '../components/TopBar/TopBar';
import { Canvas } from '../components/Canvas/Canvas';
import { ZoomControls } from '../components/ZoomControls/ZoomControls';
import { ToastContainer } from '../components/Toast/Toast';
import { SiteCredit } from '../components/SiteCredit/SiteCredit';
import { DrawingProvider, useDrawing } from '../context/DrawingContext';
import {
  createEditableCopy,
  exportDrawingJson,
  loadDrawingWithStatus,
} from '../lib/storage';
import { getShareUrl } from '../lib/id';
import type { DrawingDocument } from '../types';
import styles from './ViewerPage.module.css';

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

function ViewerContent() {
  const navigate = useNavigate();
  const { state, addToast } = useDrawing();
  const formattedExpiry = formatExpiry(state.document.metadata.expiresAt);

  const handleCopy = async () => {
    const url = getShareUrl(window.location.pathname.split('/').pop() || '');
    try {
      await navigator.clipboard.writeText(url);
      addToast({ type: 'success', title: 'Link copied', duration: 2000 });
    } catch {
      addToast({ type: 'error', title: 'Failed to copy', duration: 3000 });
    }
  };

  const handleDownload = () => {
    exportDrawingJson(state.document);
    addToast({ type: 'success', title: 'Downloaded .sketchd.json', duration: 2500 });
  };

  const handleEdit = () => {
    const doc = createEditableCopy(state.document);
    sessionStorage.setItem('sketchd:pending-doc', JSON.stringify(doc));
    navigate('/');
    addToast({
      type: 'info',
      title: 'Editable copy created',
      description: 'Save it as a new drawing.',
      duration: 4000,
    });
  };

  return (
    <div className={styles.viewer}>
      <TopBar readOnly />
      <div className={styles.actions}>
        {formattedExpiry && (
          <span className={styles.expiryBadge} title={`Expires ${formattedExpiry}`}>
            <Clock size={13} aria-hidden="true" />
            Expires {formattedExpiry}
          </span>
        )}
        <button className={styles.actionButton} onClick={handleDownload}>
          <Download size={14} aria-hidden="true" />
          Download
        </button>
        <button className={styles.actionButton} onClick={handleCopy}>
          <Copy size={14} aria-hidden="true" />
          Copy
        </button>
        <button className={`${styles.actionButton} ${styles.primary}`} onClick={handleEdit}>
          <Pencil size={14} aria-hidden="true" />
          Open & Edit
        </button>
      </div>
      <Canvas readOnly />
      <ZoomControls />
      <SiteCredit />
      <ToastContainer />
    </div>
  );
}

export function ViewerPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [loading, setLoading] = useState(true);
  const [doc, setDoc] = useState<DrawingDocument | null>(null);
  const [expiredInfo, setExpiredInfo] = useState<{ expired: boolean; expiresAt?: string }>({
    expired: false,
  });

  useEffect(() => {
    if (!id) {
      navigate('/');
      return;
    }
    let cancelled = false;
    setLoading(true);
    setExpiredInfo({ expired: false });

    loadDrawingWithStatus(id, { preferRemote: true }).then((result) => {
      if (cancelled) return;
      if (result.status === 'expired') {
        setExpiredInfo({ expired: true, expiresAt: result.expiresAt });
        setLoading(false);
        return;
      }
      if (result.status === 'not_found') {
        navigate('/404');
        return;
      }
      setDoc(result.document);
      setLoading(false);
    });

    return () => {
      cancelled = true;
    };
  }, [id, navigate]);

  if (loading) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} aria-label="Loading drawing..." />
        <p>Loading drawing...</p>
      </div>
    );
  }

  if (expiredInfo.expired) {
    const expiredAt = formatExpiry(expiredInfo.expiresAt);
    return (
      <div className={styles.expiredState}>
        <div className={styles.expiredCard}>
          <Clock size={32} className={styles.expiredIcon} aria-hidden="true" />
          <h1 className={styles.expiredTitle}>This shared drawing has expired</h1>
          <p className={styles.expiredDescription}>
            Temporary share links are retained for up to 48 hours without an account.
            {expiredAt ? ` This link expired on ${expiredAt}.` : ''}
          </p>
          <Link to="/" className={`${styles.actionButton} ${styles.primary}`}>
            Create a new drawing
          </Link>
        </div>
      </div>
    );
  }

  return (
    <DrawingProvider initialDoc={doc ?? undefined}>
      <ViewerContent />
    </DrawingProvider>
  );
}
