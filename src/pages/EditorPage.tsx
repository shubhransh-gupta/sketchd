import { useState, useEffect } from 'react';
import { useParams, useNavigate, Link } from 'react-router-dom';
import { Clock } from 'lucide-react';
import { TopBar } from '../components/TopBar/TopBar';
import { Toolbar } from '../components/Toolbar/Toolbar';
import { Canvas } from '../components/Canvas/Canvas';
import { PropertiesPanel } from '../components/PropertiesPanel/PropertiesPanel';
import { ZoomControls } from '../components/ZoomControls/ZoomControls';
import { ToastContainer } from '../components/Toast/Toast';
import { CommandPalette } from '../components/CommandPalette/CommandPalette';
import { MobileToolbar } from '../components/MobileToolbar/MobileToolbar';
import { SiteCredit } from '../components/SiteCredit/SiteCredit';
import { DrawingProvider, useDrawing } from '../context/DrawingContext';
import { useKeyboard } from '../hooks/useKeyboard';
import {
  loadDrawingWithStatus,
  loadDrawingLocally,
  loadPendingDocument,
} from '../lib/storage';
import styles from './EditorPage.module.css';

function EditorContent() {
  const [commandOpen, setCommandOpen] = useState(false);
  useKeyboard({ onCommandPalette: () => setCommandOpen(true) });

  return (
    <div className={styles.editor}>
      <TopBar />
      <Toolbar />
      <Canvas />
      <PropertiesPanel />
      <ZoomControls />
      <MobileToolbar />
      <SiteCredit />
      <ToastContainer />
      <CommandPalette open={commandOpen} onClose={() => setCommandOpen(false)} />
    </div>
  );
}

function EditorWithDoc({ drawingId }: { drawingId?: string }) {
  const { loadDocument } = useDrawing();
  const navigate = useNavigate();
  const [loaded, setLoaded] = useState(!drawingId);
  const [expiredInfo, setExpiredInfo] = useState<{ expired: boolean; expiresAt?: string }>({
    expired: false,
  });

  useEffect(() => {
    if (!drawingId) {
      setLoaded(true);
      return;
    }
    let cancelled = false;
    setLoaded(false);
    setExpiredInfo({ expired: false });

    loadDrawingWithStatus(drawingId, { preferRemote: true }).then((result) => {
      if (cancelled) return;
      if (result.status === 'expired') {
        setExpiredInfo({ expired: true, expiresAt: result.expiresAt });
        setLoaded(true);
        return;
      }
      if (result.status === 'not_found') {
        navigate('/404');
        return;
      }
      loadDocument(result.document, { cloudBacked: true });
      setLoaded(true);
    });

    return () => {
      cancelled = true;
    };
  }, [drawingId, loadDocument, navigate]);

  if (!loaded) {
    return (
      <div className={styles.loading}>
        <div className={styles.spinner} aria-label="Loading drawing..." />
        <p>Loading drawing...</p>
      </div>
    );
  }

  if (expiredInfo.expired) {
    const expiredAt = expiredInfo.expiresAt
      ? new Date(expiredInfo.expiresAt).toLocaleString(undefined, {
          month: 'short',
          day: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })
      : null;
    return (
      <div className={styles.expiredState}>
        <div className={styles.expiredCard}>
          <Clock size={32} className={styles.expiredIcon} aria-hidden="true" />
          <h1 className={styles.expiredTitle}>This shared drawing has expired</h1>
          <p className={styles.expiredDescription}>
            Temporary share links are retained for up to 48 hours without an account.
            {expiredAt ? ` This link expired on ${expiredAt}.` : ''}
          </p>
          <Link to="/" className={styles.expiredAction}>
            Create a new drawing
          </Link>
        </div>
      </div>
    );
  }

  return <EditorContent />;
}

export function EditorPage() {
  const { id } = useParams();

  return (
    <DrawingProvider
      initialDoc={id ? loadDrawingLocally(id) ?? undefined : undefined}
    >
      <EditorWithDoc drawingId={id} />
    </DrawingProvider>
  );
}

export function HomePage() {
  const pending = loadPendingDocument();
  return (
    <DrawingProvider initialDoc={pending ?? undefined}>
      <EditorContent />
    </DrawingProvider>
  );
}
