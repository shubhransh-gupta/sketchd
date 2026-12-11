import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { generateDrawingId, getShareUrl } from '../lib/id';

describe('id utilities', () => {
  it('generates human-readable drawing IDs', () => {
    const id = generateDrawingId();
    expect(id).toMatch(/^[a-z]+-[a-z]+-\d+$/);
  });

  it('generates share URLs for view and edit modes', () => {
    const viewUrl = getShareUrl('quiet-moon-42');
    expect(viewUrl).toContain('/d/quiet-moon-42');
    expect(viewUrl).not.toContain('mode=edit');

    const editUrl = getShareUrl('quiet-moon-42', 'edit');
    expect(editUrl).toContain('/d/quiet-moon-42?mode=edit');
  });
});

describe('storage', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    });
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('creates new drawings with metadata', async () => {
    const { createNewDrawing } = await import('../lib/storage');
    const doc = createNewDrawing();
    expect(doc.metadata.title).toBe('Untitled drawing');
    expect(doc.metadata.formatVersion).toBe(1);
    expect(doc.elements).toEqual([]);
  });

  it('saves to cloud with requested ttlHours and stores expiresAt', async () => {
    const { createNewDrawing, saveToCloud, loadDrawingLocally } = await import('../lib/storage');
    const doc = createNewDrawing('Cloud Test');
    const expiresAt = '2026-12-13T14:00:00.000Z';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        id: doc.metadata.id,
        url: `/d/${doc.metadata.id}`,
        expiresAt,
        ttlHours: 48,
        storage: 'blob',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await saveToCloud(doc, 48);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/save',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ document: doc, ttlHours: 48 }),
      }),
    );
    expect(result).toEqual({
      source: 'cloud',
      id: doc.metadata.id,
      url: `/d/${doc.metadata.id}`,
      expiresAt,
      ttlHours: 48,
      storage: 'blob',
    });
    expect(loadDrawingLocally(doc.metadata.id)?.metadata.expiresAt).toBe(expiresAt);
  });

  it('falls back to local result when cloud save fails', async () => {
    const { createNewDrawing, saveToCloud } = await import('../lib/storage');
    const doc = createNewDrawing('Offline Test');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 503,
        json: async () => ({ error: 'Storage not configured' }),
      }),
    );

    const result = await saveToCloud(doc, 24);
    expect(result.source).toBe('local');
    if (result.source === 'local') {
      expect(result.warning).toBeTruthy();
    }
  });

  it('distinguishes 410 expired from 404 not found in loadDrawingWithStatus', async () => {
    const { loadDrawingWithStatus } = await import('../lib/storage');
    const expiresAt = '2026-12-10T10:00:00.000Z';

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 410,
        json: async () => ({ error: 'Drawing expired', expired: true, expiresAt }),
      }),
    );

    const expiredResult = await loadDrawingWithStatus('old-drawing-1', { preferRemote: true });
    expect(expiredResult).toEqual({ status: 'expired', expiresAt });

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: false,
        status: 404,
      }),
    );

    const missingResult = await loadDrawingWithStatus('missing-drawing-2', { preferRemote: true });
    expect(missingResult).toEqual({ status: 'not_found' });
  });

  it('checks same-origin /api/health and detects storage availability', async () => {
    const { checkSaveApiHealth } = await import('../lib/storage');

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, storage: 'blob' }),
      }),
    );
    expect(await checkSaveApiHealth()).toBe(true);

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => ({ ok: true, storage: 'none' }),
      }),
    );
    expect(await checkSaveApiHealth()).toBe(false);
  });

  it('parses valid imported .sketchd.json and rejects invalid payloads', async () => {
    const { createNewDrawing, parseImportedDrawing } = await import('../lib/storage');
    const original = createNewDrawing('Architecture Diagram');
    original.metadata.expiresAt = '2026-12-12T00:00:00.000Z';

    const imported = parseImportedDrawing(JSON.stringify(original));
    expect(imported.metadata.title).toBe('Architecture Diagram');
    expect(imported.metadata.id).not.toBe(original.metadata.id);
    expect(imported.metadata.expiresAt).toBeUndefined();
    expect(imported.elements).toEqual([]);

    expect(() => parseImportedDrawing('not json')).toThrow('Invalid JSON file.');
    expect(() => parseImportedDrawing(JSON.stringify({ metadata: {} }))).toThrow(
      'Drawing file is missing elements.',
    );
  });

  it('saves an edited shared drawing back to the same drawing ID', async () => {
    const { loadDrawingWithStatus, saveToCloud } = await import('../lib/storage');
    const sharedDoc = {
      metadata: {
        id: 'shared-edit-99',
        title: 'Original Shared',
        createdAt: '2026-12-10T10:00:00.000Z',
        updatedAt: '2026-12-10T10:00:00.000Z',
        version: 1,
        formatVersion: 1,
        expiresAt: '2026-12-11T10:00:00.000Z',
      },
      elements: [],
      appState: {
        zoom: 1,
        scrollX: 0,
        scrollY: 0,
        selectedElementIds: [],
        currentTool: 'select' as const,
        showGrid: false,
        snapToGrid: false,
        gridSize: 20,
      },
    };

    const newExpiresAt = '2026-12-13T10:00:00.000Z';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => sharedDoc,
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          success: true,
          id: 'shared-edit-99',
          url: '/d/shared-edit-99',
          expiresAt: newExpiresAt,
          ttlHours: 48,
          storage: 'blob',
        }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const loaded = await loadDrawingWithStatus('shared-edit-99', { preferRemote: true });
    expect(loaded.status).toBe('ok');
    if (loaded.status !== 'ok') return;

    const editedDoc = {
      ...loaded.document,
      metadata: {
        ...loaded.document.metadata,
        title: 'Edited by Recipient',
      },
    };

    const saved = await saveToCloud(editedDoc, 48);
    expect(saved).toEqual({
      source: 'cloud',
      id: 'shared-edit-99',
      url: '/d/shared-edit-99',
      expiresAt: newExpiresAt,
      ttlHours: 48,
      storage: 'blob',
    });
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/save',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ document: editedDoc, ttlHours: 48 }),
      }),
    );
  });
});

describe('editable share UI & routing', () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
      clear: () => {
        store.clear();
      },
    });
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('toggles between View Only and Can Edit links in ShareDialog', async () => {
    const React = await import('react');
    const { render, screen, fireEvent } = await import('@testing-library/react');
    const { DrawingProvider } = await import('../context/DrawingContext');
    const { ShareDialog } = await import('../components/ShareDialog/ShareDialog');

    render(
      React.createElement(
        DrawingProvider,
        null,
        React.createElement(ShareDialog, {
          drawingId: 'calm-river-12',
          onClose: () => {},
        }),
      ),
    );

    expect(screen.getByText(/\/d\/calm-river-12$/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Can Edit' }));
    expect(screen.getByText(/\/d\/calm-river-12\?mode=edit$/)).toBeInTheDocument();
  });

  it('renders Edit Drawing button in view mode and opens editable editor for ?mode=edit', async () => {
    const React = await import('react');
    const { render, screen, waitFor } = await import('@testing-library/react');
    const { MemoryRouter, Routes, Route } = await import('react-router-dom');
    const { ThemeProvider } = await import('../context/ThemeContext');
    const { ViewerPage } = await import('../pages/ViewerPage');

    const sharedDoc = {
      metadata: {
        id: 'bright-star-7',
        title: 'Shared Canvas',
        createdAt: '2026-12-10T10:00:00.000Z',
        updatedAt: '2026-12-10T10:00:00.000Z',
        version: 1,
        formatVersion: 1,
      },
      elements: [],
      appState: {
        zoom: 1,
        scrollX: 0,
        scrollY: 0,
        selectedElementIds: [],
        currentTool: 'select' as const,
        showGrid: false,
        snapToGrid: false,
        gridSize: 20,
      },
    };

    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        json: async () => sharedDoc,
      }),
    );

    const { unmount } = render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/d/bright-star-7'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/d/:id',
              element: React.createElement(ViewerPage),
            }),
          ),
        ),
      ),
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Edit Drawing/i })).toBeInTheDocument();
    });
    expect(screen.getByText('View only')).toBeInTheDocument();
    unmount();

    render(
      React.createElement(
        ThemeProvider,
        null,
        React.createElement(
          MemoryRouter,
          { initialEntries: ['/d/bright-star-7?mode=edit'] },
          React.createElement(
            Routes,
            null,
            React.createElement(Route, {
              path: '/d/:id',
              element: React.createElement(ViewerPage),
            }),
          ),
        ),
      ),
    );

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Save drawing/i })).toBeInTheDocument();
    });
    expect(screen.queryByText('View only')).not.toBeInTheDocument();
  });
});
