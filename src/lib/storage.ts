import type {
  DrawingDocument,
  DrawingMetadata,
  RetentionHours,
  SaveResult,
} from '../types';
import { DEFAULT_APP_STATE, FORMAT_VERSION } from '../types';
import { generateDrawingId, getShareUrl } from './id';

export type { SaveResult };

export type LoadDrawingResult =
  | { status: 'ok'; document: DrawingDocument }
  | { status: 'expired'; expiresAt?: string }
  | { status: 'not_found' };

export type DrawingUpdateResult =
  | { status: 'unchanged' }
  | { status: 'updated'; document: DrawingDocument }
  | { status: 'expired'; expiresAt?: string }
  | { status: 'error' };

const STORAGE_PREFIX = 'sketchd:';
const DRAWINGS_INDEX_KEY = `${STORAGE_PREFIX}index`;

function getDrawingKey(id: string): string {
  return `${STORAGE_PREFIX}drawing:${id}`;
}

function apiBase(): string {
  const configured = import.meta.env.VITE_API_URL as string | undefined;
  return configured ? configured.replace(/\/$/, '') : '';
}

function rawDrawingsBase(): string {
  const configured = import.meta.env.VITE_DRAWINGS_RAW_BASE as string | undefined;
  return (
    configured ||
    'https://raw.githubusercontent.com/shubhransh-gupta/sketchd-drawings/main/drawings'
  );
}

export function getDrawingsIndex(): string[] {
  try {
    const raw = localStorage.getItem(DRAWINGS_INDEX_KEY);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function updateIndex(id: string): void {
  const index = getDrawingsIndex();
  if (!index.includes(id)) {
    index.unshift(id);
    localStorage.setItem(DRAWINGS_INDEX_KEY, JSON.stringify(index.slice(0, 100)));
  }
}

export function saveDrawingLocally(doc: DrawingDocument, bumpVersion = true): void {
  if (bumpVersion) {
    doc.metadata.updatedAt = new Date().toISOString();
    doc.metadata.version += 1;
  }
  localStorage.setItem(getDrawingKey(doc.metadata.id), JSON.stringify(doc));
  updateIndex(doc.metadata.id);
}

export function loadDrawingLocally(id: string): DrawingDocument | null {
  try {
    const raw = localStorage.getItem(getDrawingKey(id));
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

export function createNewDrawing(title = 'Untitled drawing'): DrawingDocument {
  const now = new Date().toISOString();
  const metadata: DrawingMetadata = {
    id: generateDrawingId(),
    title,
    createdAt: now,
    updatedAt: now,
    version: 1,
    formatVersion: FORMAT_VERSION,
  };

  return {
    metadata,
    elements: [],
    appState: {
      zoom: 1,
      scrollX: 0,
      scrollY: 0,
      selectedElementIds: [],
      currentTool: 'select',
      showGrid: false,
      snapToGrid: false,
      gridSize: 20,
    },
  };
}

export function createEditableCopy(source: DrawingDocument): DrawingDocument {
  const now = new Date().toISOString();
  return {
    metadata: {
      id: generateDrawingId(),
      title: `${source.metadata.title} (copy)`,
      createdAt: now,
      updatedAt: now,
      version: 1,
      formatVersion: FORMAT_VERSION,
    },
    elements: JSON.parse(JSON.stringify(source.elements)),
    appState: {
      ...source.appState,
      selectedElementIds: [],
    },
  };
}

async function loadFromRawGitHub(id: string): Promise<DrawingDocument | null> {
  const safeId = id.replace(/[^a-z0-9-]/gi, '');
  const response = await fetch(`${rawDrawingsBase()}/${safeId}.json`, {
    cache: 'no-cache',
  });
  if (!response.ok) return null;
  return (await response.json()) as DrawingDocument;
}

function saveEndpoint(): string {
  const base = apiBase();
  return base ? `${base}/api/save` : '/api/save';
}

function loadEndpoint(id: string): string {
  const base = apiBase();
  const path = `/api/drawings/${encodeURIComponent(id)}`;
  return base ? `${base}${path}` : path;
}

function healthEndpoint(): string {
  const base = apiBase();
  return base ? `${base}/api/health` : '/api/health';
}

async function saveToApi(
  doc: DrawingDocument,
  ttlHours: RetentionHours = 48,
): Promise<SaveResult | null> {
  try {
    const response = await fetch(saveEndpoint(), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ document: doc, ttlHours }),
    });

    if (response.ok) {
      const data = await response.json();
      const updatedDoc: DrawingDocument = data.expiresAt
        ? {
            ...doc,
            metadata: { ...doc.metadata, expiresAt: data.expiresAt },
          }
        : doc;
      saveDrawingLocally(updatedDoc, false);
      return {
        source: 'cloud',
        id: data.id ?? doc.metadata.id,
        url: data.url ?? getShareUrl(doc.metadata.id),
        expiresAt: data.expiresAt,
        ttlHours: data.ttlHours ?? ttlHours,
        storage: data.storage,
      };
    }

    const err = await response.json().catch(() => ({}));
    console.warn('[save]', err.error ?? response.status);
  } catch (error) {
    console.warn('[save]', error);
  }
  return null;
}

export async function saveToCloud(
  doc: DrawingDocument,
  ttlHours: RetentionHours = 48,
): Promise<SaveResult> {
  const url = getShareUrl(doc.metadata.id);
  const apiResult = await saveToApi(doc, ttlHours);

  if (apiResult) return apiResult;

  return {
    source: 'local',
    id: doc.metadata.id,
    url,
    warning:
      'Saved locally only. Cloud save is currently unavailable — download .sketchd.json to move across devices.',
  };
}

export const saveToGitHub = saveToCloud;

export async function loadDrawingWithStatus(
  id: string,
  options: { preferRemote?: boolean } = {},
): Promise<LoadDrawingResult> {
  const { preferRemote = false } = options;

  if (!preferRemote) {
    const local = loadDrawingLocally(id);
    if (local) return { status: 'ok', document: local };
  }

  // 1. Cloud / API load endpoint
  try {
    const response = await fetch(loadEndpoint(id), { cache: 'no-store' });
    if (response.ok) {
      const doc = (await response.json()) as DrawingDocument;
      saveDrawingLocally(doc, false);
      return { status: 'ok', document: doc };
    }
    if (response.status === 410) {
      const data = await response.json().catch(() => ({}));
      return { status: 'expired', expiresAt: data?.expiresAt };
    }
  } catch {
    // fall through
  }

  // 2. Raw GitHub JSON (legacy public CDN fallback)
  try {
    const doc = await loadFromRawGitHub(id);
    if (doc) {
      saveDrawingLocally(doc, false);
      return { status: 'ok', document: doc };
    }
  } catch {
    // fall through
  }

  // 3. Local fallback (for same-device reopen when cloud is unavailable)
  if (preferRemote) {
    const local = loadDrawingLocally(id);
    if (local) return { status: 'ok', document: local };
  }

  return { status: 'not_found' };
}

export async function loadFromGitHub(
  id: string,
  options: { preferRemote?: boolean } = {},
): Promise<DrawingDocument | null> {
  const result = await loadDrawingWithStatus(id, options);
  return result.status === 'ok' ? result.document : null;
}

export async function checkDrawingUpdate(
  id: string,
  sinceUpdatedAt: string,
): Promise<DrawingUpdateResult> {
  try {
    const url = `${loadEndpoint(id)}?since=${encodeURIComponent(sinceUpdatedAt)}`;
    const response = await fetch(url, { cache: 'no-store' });
    if (response.status === 204) {
      return { status: 'unchanged' };
    }
    if (response.ok) {
      const doc = (await response.json()) as DrawingDocument;
      saveDrawingLocally(doc, false);
      return { status: 'updated', document: doc };
    }
    if (response.status === 410) {
      const data = await response.json().catch(() => ({}));
      return { status: 'expired', expiresAt: data?.expiresAt };
    }
    return { status: 'error' };
  } catch {
    return { status: 'error' };
  }
}

export function isValidDrawingTitle(title?: string): boolean {
  if (typeof title !== 'string') return false;
  const normalized = title.trim().toLowerCase();
  if (!normalized) return false;
  if (normalized === 'untitled' || normalized === 'untitled drawing') return false;
  return true;
}

export function saveTitleLocally(id: string, title: string): void {
  const doc = loadDrawingLocally(id);
  if (doc) {
    doc.metadata.title = title;
    saveDrawingLocally(doc);
  }
}

export function getCurrentDrawingId(): string | null {
  return sessionStorage.getItem(`${STORAGE_PREFIX}current`);
}

export function setCurrentDrawingId(id: string): void {
  sessionStorage.setItem(`${STORAGE_PREFIX}current`, id);
}

export function loadPendingDocument(): DrawingDocument | null {
  try {
    const raw = sessionStorage.getItem(`${STORAGE_PREFIX}pending-doc`);
    if (!raw) return null;
    sessionStorage.removeItem(`${STORAGE_PREFIX}pending-doc`);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

export async function checkSaveApiHealth(): Promise<boolean> {
  try {
    const res = await fetch(healthEndpoint(), { cache: 'no-store' });
    if (!res.ok) return false;
    const data = await res.json().catch(() => null);
    if (data && data.storage === 'none') return false;
    return true;
  } catch {
    return false;
  }
}

export function exportDrawingJson(doc: DrawingDocument): void {
  const safeName =
    doc.metadata.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || doc.metadata.id;
  const blob = new Blob([JSON.stringify(doc, null, 2)], {
    type: 'application/json',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${safeName}.sketchd.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function parseImportedDrawing(raw: string): DrawingDocument {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Invalid JSON file.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Invalid drawing file format.');
  }

  const record = parsed as Record<string, unknown>;
  if (!Array.isArray(record.elements)) {
    throw new Error('Drawing file is missing elements.');
  }

  const rawMeta =
    record.metadata && typeof record.metadata === 'object'
      ? (record.metadata as Record<string, unknown>)
      : null;
  if (!rawMeta) {
    throw new Error('Drawing file is missing metadata.');
  }

  const now = new Date().toISOString();
  const title =
    typeof rawMeta.title === 'string' && rawMeta.title.trim()
      ? rawMeta.title.trim()
      : 'Imported drawing';

  const rawAppState =
    record.appState && typeof record.appState === 'object'
      ? (record.appState as Partial<DrawingDocument['appState']>)
      : {};

  return {
    metadata: {
      id: generateDrawingId(),
      title,
      createdAt: typeof rawMeta.createdAt === 'string' ? rawMeta.createdAt : now,
      updatedAt: now,
      version: 1,
      formatVersion:
        typeof rawMeta.formatVersion === 'number'
          ? rawMeta.formatVersion
          : FORMAT_VERSION,
    },
    elements: JSON.parse(JSON.stringify(record.elements)),
    appState: {
      ...DEFAULT_APP_STATE,
      ...rawAppState,
      selectedElementIds: [],
    },
  };
}
