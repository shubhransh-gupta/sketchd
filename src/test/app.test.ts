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

  it('saves to cloud with requested ttlHours (default 48 and 168) and stores expiresAt', async () => {
    const { createNewDrawing, saveToCloud, loadDrawingLocally } = await import('../lib/storage');
    const doc = createNewDrawing('Cloud Test');
    const expiresAt = '2026-12-18T14:00:00.000Z';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        id: doc.metadata.id,
        url: `/d/${doc.metadata.id}`,
        expiresAt,
        ttlHours: 168,
        storage: 'blob',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    const result = await saveToCloud(doc, 168);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/save',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ document: doc, ttlHours: 168 }),
      }),
    );
    expect(result).toEqual({
      source: 'cloud',
      id: doc.metadata.id,
      url: `/d/${doc.metadata.id}`,
      expiresAt,
      ttlHours: 168,
      storage: 'blob',
    });
    expect(loadDrawingLocally(doc.metadata.id)?.metadata.expiresAt).toBe(expiresAt);

    // Default ttlHours is 48
    await saveToCloud(doc);
    expect(fetchMock).toHaveBeenLastCalledWith(
      '/api/save',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ document: doc, ttlHours: 48 }),
      }),
    );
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

    const result = await saveToCloud(doc, 48);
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

  it('validates drawing titles with isValidDrawingTitle', async () => {
    const { isValidDrawingTitle } = await import('../lib/storage');
    expect(isValidDrawingTitle(undefined)).toBe(false);
    expect(isValidDrawingTitle('')).toBe(false);
    expect(isValidDrawingTitle('   ')).toBe(false);
    expect(isValidDrawingTitle('Untitled')).toBe(false);
    expect(isValidDrawingTitle('untitled')).toBe(false);
    expect(isValidDrawingTitle('Untitled Drawing')).toBe(false);
    expect(isValidDrawingTitle('  Untitled drawing  ')).toBe(false);
    expect(isValidDrawingTitle('System Architecture')).toBe(true);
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

  it('toggles between View Only and Can Edit links and shows 48 hours / 7 days retention in ShareDialog', async () => {
    const React = await import('react');
    const { render, screen, fireEvent } = await import('@testing-library/react');
    const { DrawingProvider } = await import('../context/DrawingContext');
    const { ShareDialog } = await import('../components/ShareDialog/ShareDialog');
    const { createNewDrawing } = await import('../lib/storage');

    const namedDoc = createNewDrawing('Calm River');
    namedDoc.metadata.id = 'calm-river-12';

    render(
      React.createElement(DrawingProvider, {
        initialDoc: namedDoc,
        children: React.createElement(ShareDialog, {
          drawingId: 'calm-river-12',
          onClose: () => {},
        }),
      }),
    );

    expect(screen.getByText(/\/d\/calm-river-12$/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '48 hours' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '7 days' })).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(screen.getByRole('button', { name: 'Can Edit' }));
    expect(screen.getByText(/\/d\/calm-river-12\?mode=edit$/)).toBeInTheDocument();
  });

  it('blocks share link and prompts for a drawing name when title is Untitled Drawing', async () => {
    const React = await import('react');
    const { render, screen, fireEvent, waitFor } = await import('@testing-library/react');
    const { DrawingProvider } = await import('../context/DrawingContext');
    const { ShareDialog } = await import('../components/ShareDialog/ShareDialog');
    const { createNewDrawing } = await import('../lib/storage');

    const untitledDoc = createNewDrawing('Untitled Drawing');
    untitledDoc.metadata.id = 'swift-cloud-55';

    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        success: true,
        id: 'swift-cloud-55',
        url: '/d/swift-cloud-55',
        expiresAt: '2026-12-13T14:00:00.000Z',
        ttlHours: 48,
        storage: 'blob',
      }),
    });
    vi.stubGlobal('fetch', fetchMock);

    render(
      React.createElement(DrawingProvider, {
        initialDoc: untitledDoc,
        children: React.createElement(ShareDialog, {
          drawingId: 'swift-cloud-55',
          onClose: () => {},
        }),
      }),
    );

    expect(screen.getByText('Name your drawing before sharing')).toBeInTheDocument();
    expect(screen.queryByText(/\/d\/swift-cloud-55/)).not.toBeInTheDocument();

    const input = screen.getByLabelText('Drawing name');
    fireEvent.change(input, { target: { value: 'Untitled' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save & Create Share Link' }));
    expect(screen.getByRole('alert')).toHaveTextContent(/Please enter a drawing name/i);
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.change(input, { target: { value: 'System Architecture' } });
    fireEvent.click(screen.getByRole('button', { name: 'Save & Create Share Link' }));

    await waitFor(() => {
      expect(screen.getByText(/\/d\/swift-cloud-55$/)).toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const savedPayload = JSON.parse(fetchMock.mock.calls[0][1].body as string);
    expect(savedPayload.document.metadata.title).toBe('System Architecture');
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

describe('live save sync', () => {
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
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('checkDrawingUpdate handles 204 unchanged, 200 updated, and 410 expired', async () => {
    const { checkDrawingUpdate, createNewDrawing } = await import('../lib/storage');
    const updatedDoc = createNewDrawing('Synced Title');
    updatedDoc.metadata.id = 'sync-doc-1';
    updatedDoc.metadata.updatedAt = '2026-12-11T12:05:00.000Z';

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ status: 204, ok: false })
      .mockResolvedValueOnce({
        status: 200,
        ok: true,
        json: async () => updatedDoc,
      })
      .mockResolvedValueOnce({
        status: 410,
        ok: false,
        json: async () => ({ expiresAt: '2026-12-11T12:10:00.000Z' }),
      });
    vi.stubGlobal('fetch', fetchMock);

    const unchanged = await checkDrawingUpdate('sync-doc-1', '2026-12-11T12:00:00.000Z');
    expect(unchanged).toEqual({ status: 'unchanged' });
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/drawings/sync-doc-1?since=2026-12-11T12%3A00%3A00.000Z',
      { cache: 'no-store' },
    );

    const updated = await checkDrawingUpdate('sync-doc-1', '2026-12-11T12:00:00.000Z');
    expect(updated).toEqual({ status: 'updated', document: updatedDoc });

    const expired = await checkDrawingUpdate('sync-doc-1', '2026-12-11T12:05:00.000Z');
    expect(expired).toEqual({ status: 'expired', expiresAt: '2026-12-11T12:10:00.000Z' });
  });

  it('applies remote updates preserving viewport when clean and merging when dirty', async () => {
    const { applyRemoteDocumentUpdate } = await import('../context/DrawingContext');
    const { createNewDrawing } = await import('../lib/storage');

    const localEl = {
      id: 'el-local',
      type: 'rectangle' as const,
      x: 10,
      y: 10,
      width: 50,
      height: 50,
      angle: 0,
      strokeColor: '#1e1e1e',
      backgroundColor: 'transparent',
      fillStyle: 'none' as const,
      strokeWidth: 2,
      roughness: 1,
      opacity: 1,
      locked: false,
    };

    const remoteEl = {
      ...localEl,
      id: 'el-remote',
      x: 100,
    };

    const current = createNewDrawing('Local Title');
    current.appState = { ...current.appState, zoom: 1.5, scrollX: 120, scrollY: -40 };
    current.elements = [localEl];

    const remote = createNewDrawing('Remote Title');
    remote.metadata.id = current.metadata.id;
    remote.metadata.updatedAt = '2026-12-11T13:00:00.000Z';
    remote.elements = [remoteEl];

    // When clean (!isDirty): replaces elements & title, preserves local viewport appState
    const cleanApplied = applyRemoteDocumentUpdate(current, remote, false);
    expect(cleanApplied.metadata.title).toBe('Remote Title');
    expect(cleanApplied.elements).toEqual([remoteEl]);
    expect(cleanApplied.appState.zoom).toBe(1.5);
    expect(cleanApplied.appState.scrollX).toBe(120);
    expect(cleanApplied.appState.scrollY).toBe(-40);

    // When dirty (isDirty): keeps local elements and merges new remote elements
    const dirtyMerged = applyRemoteDocumentUpdate(current, remote, true);
    expect(dirtyMerged.metadata.title).toBe('Local Title');
    expect(dirtyMerged.metadata.updatedAt).toBe('2026-12-11T13:00:00.000Z');
    expect(dirtyMerged.elements.map((e) => e.id)).toEqual(['el-local', 'el-remote']);
  });
});

describe('theme defaults', () => {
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
    // Simulate OS/browser dark mode preference to verify app still defaults to light
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query === '(prefers-color-scheme: dark)',
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }));
  });

  afterEach(async () => {
    const { cleanup } = await import('@testing-library/react');
    cleanup();
    vi.unstubAllGlobals();
  });

  it('renders only Light and Dark buttons, defaults to light (even if localStorage has system), and toggles between Light and Dark', async () => {
    const React = await import('react');
    const { render, screen, fireEvent, cleanup } = await import('@testing-library/react');
    cleanup();
    const { ThemeProvider } = await import('../context/ThemeContext');
    const { ThemeSwitcher } = await import('../components/ThemeSwitcher/ThemeSwitcher');

    localStorage.setItem('sketchd:theme', 'system');

    render(
      React.createElement(ThemeProvider, {
        children: React.createElement(ThemeSwitcher),
      }),
    );

    expect(screen.queryByRole('button', { name: 'System theme' })).not.toBeInTheDocument();
    expect(screen.getAllByRole('button')).toHaveLength(2);
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(screen.getByRole('button', { name: 'Light theme' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Dark theme' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    expect(localStorage.getItem('sketchd:theme')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Dark theme' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    fireEvent.click(screen.getByRole('button', { name: 'Light theme' }));
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem('sketchd:theme')).toBe('light');
  });
});

describe('image upload & validation', () => {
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
  });

  afterEach(async () => {
    const { cleanup } = await import('@testing-library/react');
    cleanup();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('validates allowed image formats and 200 KB size limit', async () => {
    const {
      validateImageFile,
      MAX_IMAGE_SIZE_BYTES,
      INVALID_IMAGE_FORMAT_MESSAGE,
      IMAGE_TOO_LARGE_MESSAGE,
    } = await import('../lib/imageUpload');

    expect(MAX_IMAGE_SIZE_BYTES).toBe(204800);

    // Accepted formats <= 200 KB
    expect(validateImageFile({ name: 'diagram.png', type: 'image/png', size: 1024 })).toEqual({
      valid: true,
    });
    expect(validateImageFile({ name: 'photo.jpg', type: 'image/jpeg', size: 204800 })).toEqual({
      valid: true,
    });
    expect(validateImageFile({ name: 'photo.jpeg', type: 'image/jpeg', size: 50000 })).toEqual({
      valid: true,
    });
    expect(validateImageFile({ name: 'anim.gif', type: 'image/gif', size: 150000 })).toEqual({
      valid: true,
    });

    // Reject videos & unsupported formats
    expect(validateImageFile({ name: 'clip.mp4', type: 'video/mp4', size: 1024 })).toEqual({
      valid: false,
      error: INVALID_IMAGE_FORMAT_MESSAGE,
    });
    expect(validateImageFile({ name: 'vector.svg', type: 'image/svg+xml', size: 1024 })).toEqual({
      valid: false,
      error: INVALID_IMAGE_FORMAT_MESSAGE,
    });
    expect(validateImageFile({ name: 'pic.webp', type: 'image/webp', size: 1024 })).toEqual({
      valid: false,
      error: INVALID_IMAGE_FORMAT_MESSAGE,
    });
    expect(validateImageFile({ name: 'doc.pdf', type: 'application/pdf', size: 1024 })).toEqual({
      valid: false,
      error: INVALID_IMAGE_FORMAT_MESSAGE,
    });

    // Reject > 200 KB
    expect(validateImageFile({ name: 'huge.png', type: 'image/png', size: 204801 })).toEqual({
      valid: false,
      error: IMAGE_TOO_LARGE_MESSAGE,
    });
  });

  it('opens Finder file picker with strict accept attribute when Image tool is clicked', async () => {
    const React = await import('react');
    const { render, screen, fireEvent } = await import('@testing-library/react');
    const { DrawingProvider } = await import('../context/DrawingContext');
    const { Toolbar } = await import('../components/Toolbar/Toolbar');

    render(
      React.createElement(DrawingProvider, {
        children: React.createElement(Toolbar),
      }),
    );

    const fileInput = screen.getByTestId('toolbar-image-input') as HTMLInputElement;
    expect(fileInput).toHaveAttribute(
      'accept',
      '.png,.jpg,.jpeg,.gif,image/png,image/jpeg,image/gif',
    );

    const clickSpy = vi.spyOn(fileInput, 'click');
    fireEvent.click(screen.getByRole('button', { name: 'Image' }));
    expect(clickSpy).toHaveBeenCalledTimes(1);
  });
});
