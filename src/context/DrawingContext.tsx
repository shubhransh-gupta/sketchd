import { useReducer, useCallback, useMemo, useEffect, useRef, type ReactNode } from 'react';
import type {
  DrawingElement,
  DrawingDocument,
  AppState,
  ToolType,
  SaveStatus,
  ToastMessage,
  RetentionHours,
  SaveResult,
} from '../types';
import { generateElementId } from '../lib/canvas';
import {
  checkDrawingUpdate,
  createNewDrawing,
  saveDrawingLocally,
  saveToCloud,
  setCurrentDrawingId,
} from '../lib/storage';
import {
  DrawingContext,
  type DrawingContextValue,
  type DrawingState,
} from './drawing-context-value';

type DrawingAction =
  | { type: 'SET_TOOL'; tool: ToolType }
  | { type: 'ADD_ELEMENT'; element: DrawingElement }
  | { type: 'UPDATE_ELEMENT'; id: string; updates: Partial<DrawingElement> }
  | { type: 'DELETE_ELEMENTS'; ids: string[] }
  | { type: 'SELECT_ELEMENTS'; ids: string[] }
  | { type: 'SET_APP_STATE'; state: Partial<AppState> }
  | { type: 'SET_TITLE'; title: string }
  | { type: 'SET_TTL_HOURS'; ttlHours: RetentionHours }
  | { type: 'SET_LAST_SAVE_RESULT'; result: SaveResult | null; expiresAt?: string }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'LOAD_DOCUMENT'; doc: DrawingDocument; cloudBacked?: boolean }
  | { type: 'APPLY_REMOTE_UPDATE'; remoteDoc: DrawingDocument }
  | { type: 'SET_CLOUD_BACKED'; value: boolean }
  | { type: 'DUPLICATE_ELEMENTS'; ids: string[] }
  | { type: 'CLEAR_ALL' }
  | { type: 'SET_SAVE_STATUS'; status: SaveStatus }
  | { type: 'SET_DIRTY'; isDirty: boolean }
  | { type: 'SET_INTERACTED' }
  | { type: 'SET_FIRST_SAVE'; value: boolean }
  | { type: 'SET_ONLINE'; isOnline: boolean }
  | { type: 'SET_DEVELOPER_MODE'; value: boolean }
  | { type: 'ADD_TOAST'; toast: ToastMessage }
  | { type: 'REMOVE_TOAST'; id: string };

const MAX_HISTORY = 50;

function createInitialState(doc?: DrawingDocument, cloudBacked = false): DrawingState {
  const document = doc ?? createNewDrawing();
  setCurrentDrawingId(document.metadata.id);
  return {
    document,
    saveStatus: 'idle',
    isDirty: false,
    history: [document.elements],
    historyIndex: 0,
    toasts: [],
    hasInteracted: false,
    isFirstSave: true,
    isOnline: typeof navigator !== 'undefined' ? navigator.onLine : true,
    developerMode: false,
    ttlHours: 48,
    lastSaveResult: null,
    isCloudBacked: cloudBacked || Boolean(document.metadata.expiresAt),
  };
}

export function applyRemoteDocumentUpdate(
  currentDoc: DrawingDocument,
  remoteDoc: DrawingDocument,
  isDirty: boolean,
): DrawingDocument {
  if (!isDirty) {
    return {
      ...remoteDoc,
      appState: currentDoc.appState,
    };
  }

  const localIds = new Set(currentDoc.elements.map((el) => el.id));
  const newRemoteElements = remoteDoc.elements.filter((el) => !localIds.has(el.id));
  return {
    ...currentDoc,
    metadata: {
      ...currentDoc.metadata,
      updatedAt: remoteDoc.metadata.updatedAt,
      expiresAt: remoteDoc.metadata.expiresAt ?? currentDoc.metadata.expiresAt,
      version: Math.max(currentDoc.metadata.version, remoteDoc.metadata.version),
    },
    elements: [...currentDoc.elements, ...newRemoteElements],
  };
}

function pushHistory(state: DrawingState, elements: DrawingElement[]): DrawingState {
  const newHistory = state.history.slice(0, state.historyIndex + 1);
  newHistory.push(elements);
  if (newHistory.length > MAX_HISTORY) newHistory.shift();
  return {
    ...state,
    history: newHistory,
    historyIndex: newHistory.length - 1,
    isDirty: true,
  };
}

function drawingReducer(state: DrawingState, action: DrawingAction): DrawingState {
  switch (action.type) {
    case 'SET_TOOL':
      return {
        ...state,
        document: {
          ...state.document,
          appState: { ...state.document.appState, currentTool: action.tool },
        },
      };

    case 'ADD_ELEMENT': {
      const elements = [...state.document.elements, action.element];
      return {
        ...pushHistory(state, elements),
        document: { ...state.document, elements },
        hasInteracted: true,
      };
    }

    case 'UPDATE_ELEMENT': {
      const elements = state.document.elements.map((el) =>
        el.id === action.id ? ({ ...el, ...action.updates } as DrawingElement) : el,
      );
      return {
        ...pushHistory(state, elements),
        document: { ...state.document, elements },
      };
    }

    case 'DELETE_ELEMENTS': {
      const elements = state.document.elements.filter((el) => !action.ids.includes(el.id));
      const withHistory = pushHistory(state, elements);
      return {
        ...withHistory,
        document: {
          ...withHistory.document,
          elements,
          appState: {
            ...withHistory.document.appState,
            selectedElementIds: withHistory.document.appState.selectedElementIds.filter(
              (id) => !action.ids.includes(id),
            ),
          },
        },
      };
    }

    case 'SELECT_ELEMENTS':
      return {
        ...state,
        document: {
          ...state.document,
          appState: { ...state.document.appState, selectedElementIds: action.ids },
        },
      };

    case 'SET_APP_STATE':
      return {
        ...state,
        document: {
          ...state.document,
          appState: { ...state.document.appState, ...action.state },
        },
      };

    case 'SET_TITLE':
      return {
        ...state,
        document: {
          ...state.document,
          metadata: { ...state.document.metadata, title: action.title },
        },
        isDirty: true,
      };

    case 'SET_TTL_HOURS':
      return { ...state, ttlHours: action.ttlHours };

    case 'SET_LAST_SAVE_RESULT':
      return {
        ...state,
        lastSaveResult: action.result,
        isCloudBacked: action.result?.source === 'cloud' ? true : state.isCloudBacked,
        document: action.expiresAt
          ? {
              ...state.document,
              metadata: { ...state.document.metadata, expiresAt: action.expiresAt },
            }
          : state.document,
      };

    case 'UNDO': {
      if (state.historyIndex <= 0) return state;
      const newIndex = state.historyIndex - 1;
      return {
        ...state,
        historyIndex: newIndex,
        document: { ...state.document, elements: state.history[newIndex] },
        isDirty: true,
      };
    }

    case 'REDO': {
      if (state.historyIndex >= state.history.length - 1) return state;
      const newIndex = state.historyIndex + 1;
      return {
        ...state,
        historyIndex: newIndex,
        document: { ...state.document, elements: state.history[newIndex] },
        isDirty: true,
      };
    }

    case 'LOAD_DOCUMENT':
      setCurrentDrawingId(action.doc.metadata.id);
      return {
        ...createInitialState(action.doc, action.cloudBacked),
        isFirstSave: false,
      };

    case 'APPLY_REMOTE_UPDATE': {
      const updatedDoc = applyRemoteDocumentUpdate(
        state.document,
        action.remoteDoc,
        state.isDirty,
      );
      if (state.isDirty) {
        return {
          ...state,
          document: updatedDoc,
        };
      }
      return {
        ...state,
        document: updatedDoc,
        history: [updatedDoc.elements],
        historyIndex: 0,
      };
    }

    case 'SET_CLOUD_BACKED':
      return { ...state, isCloudBacked: action.value };

    case 'DUPLICATE_ELEMENTS': {
      const toDuplicate = state.document.elements.filter((el) => action.ids.includes(el.id));
      const duplicates = toDuplicate.map((el) => ({
        ...JSON.parse(JSON.stringify(el)),
        id: generateElementId(),
        x: el.x + 20,
        y: el.y + 20,
      }));
      const elements = [...state.document.elements, ...duplicates];
      return {
        ...pushHistory(state, elements),
        document: {
          ...state.document,
          elements,
          appState: {
            ...state.document.appState,
            selectedElementIds: duplicates.map((d) => d.id),
          },
        },
      };
    }

    case 'CLEAR_ALL':
      return {
        ...pushHistory(state, []),
        document: {
          ...state.document,
          elements: [],
          appState: { ...state.document.appState, selectedElementIds: [] },
        },
        hasInteracted: true,
        isDirty: true,
      };

    case 'SET_SAVE_STATUS':
      return { ...state, saveStatus: action.status };
    case 'SET_DIRTY':
      return { ...state, isDirty: action.isDirty };
    case 'SET_INTERACTED':
      return { ...state, hasInteracted: true };
    case 'SET_FIRST_SAVE':
      return { ...state, isFirstSave: action.value };
    case 'SET_ONLINE':
      return { ...state, isOnline: action.isOnline };
    case 'SET_DEVELOPER_MODE':
      return { ...state, developerMode: action.value };
    case 'ADD_TOAST':
      return { ...state, toasts: [...state.toasts, action.toast] };
    case 'REMOVE_TOAST':
      return { ...state, toasts: state.toasts.filter((t) => t.id !== action.id) };
    default:
      return state;
  }
}

export function DrawingProvider({
  children,
  initialDoc,
  initialCloudBacked = false,
}: {
  children: ReactNode;
  initialDoc?: DrawingDocument;
  initialCloudBacked?: boolean;
}) {
  const [state, dispatch] = useReducer(
    drawingReducer,
    { doc: initialDoc, cloudBacked: initialCloudBacked },
    ({ doc, cloudBacked }) => createInitialState(doc, cloudBacked),
  );

  const stateRef = useRef(state);
  stateRef.current = state;

  const addToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `toast_${Date.now()}_${Math.random().toString(36).slice(2, 5)}`;
    dispatch({ type: 'ADD_TOAST', toast: { ...toast, id } });
    setTimeout(() => dispatch({ type: 'REMOVE_TOAST', id }), toast.duration ?? 3000);
  }, []);

  const removeToast = useCallback((id: string) => {
    dispatch({ type: 'REMOVE_TOAST', id });
  }, []);

  useEffect(() => {
    if (!state.isCloudBacked) return;

    let cancelled = false;
    let inFlight = false;

    const pollForUpdates = async () => {
      if (cancelled || inFlight) return;
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;

      const current = stateRef.current;
      if (!current.isCloudBacked || current.saveStatus === 'saving') return;

      const drawingId = current.document.metadata.id;
      const sinceUpdatedAt = current.document.metadata.updatedAt;
      if (!drawingId || !sinceUpdatedAt) return;

      inFlight = true;
      try {
        const result = await checkDrawingUpdate(drawingId, sinceUpdatedAt);
        if (cancelled) return;

        if (result.status === 'updated') {
          const latest = stateRef.current;
          if (
            latest.saveStatus !== 'saving' &&
            latest.document.metadata.id === drawingId &&
            result.document.metadata.updatedAt !== latest.document.metadata.updatedAt
          ) {
            dispatch({ type: 'APPLY_REMOTE_UPDATE', remoteDoc: result.document });
            addToast({
              type: 'info',
              title: 'Updated from cloud',
              duration: 2500,
            });
          }
        } else if (result.status === 'expired') {
          dispatch({ type: 'SET_CLOUD_BACKED', value: false });
        }
      } finally {
        inFlight = false;
      }
    };

    const intervalId = setInterval(pollForUpdates, 3000);
    const handleFocusOrVisibility = () => {
      if (typeof document === 'undefined' || document.visibilityState === 'visible') {
        void pollForUpdates();
      }
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('focus', handleFocusOrVisibility);
    }
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleFocusOrVisibility);
    }

    return () => {
      cancelled = true;
      clearInterval(intervalId);
      if (typeof window !== 'undefined') {
        window.removeEventListener('focus', handleFocusOrVisibility);
      }
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleFocusOrVisibility);
      }
    };
  }, [state.isCloudBacked, state.document.metadata.id, addToast]);

  const save = useCallback(
    async (
      overrideTtlHours?: RetentionHours,
      overrideTitle?: string,
    ): Promise<SaveResult | null> => {
      const ttl = overrideTtlHours ?? state.ttlHours;
      const docToSave: DrawingDocument =
        overrideTitle !== undefined
          ? {
              ...state.document,
              metadata: { ...state.document.metadata, title: overrideTitle },
            }
          : state.document;

      dispatch({ type: 'SET_SAVE_STATUS', status: 'saving' });
      try {
        saveDrawingLocally(docToSave);
        const result = await saveToCloud(docToSave, ttl);
        dispatch({ type: 'SET_SAVE_STATUS', status: 'saved' });
        dispatch({ type: 'SET_DIRTY', isDirty: false });
        dispatch({
          type: 'SET_LAST_SAVE_RESULT',
          result,
          expiresAt: result.source === 'cloud' ? result.expiresAt : undefined,
        });

        if (result.source === 'cloud') {
          const activeHours = result.ttlHours ?? ttl;
          const retentionLabel = activeHours >= 168 ? '7d' : `${activeHours}h`;
          if (state.isFirstSave) {
            dispatch({ type: 'SET_FIRST_SAVE', value: false });
            addToast({
              type: 'success',
              title: `Saved to cloud (${retentionLabel})`,
              description: 'Share link ready — no account required.',
              duration: 5000,
            });
          } else {
            addToast({
              type: 'success',
              title: `Saved to cloud (${retentionLabel})`,
              description: 'No account required.',
              duration: 3000,
            });
          }
        } else {
          addToast({
            type: 'warning',
            title: 'Saved locally only',
            description: result.warning ?? 'Cloud save unavailable.',
            duration: 4500,
          });
        }

        setTimeout(() => dispatch({ type: 'SET_SAVE_STATUS', status: 'idle' }), 2000);
        return result;
      } catch {
        dispatch({ type: 'SET_SAVE_STATUS', status: 'error' });
        addToast({ type: 'error', title: "Couldn't save", description: 'Try again', duration: 4000 });
        return null;
      }
    },
    [state.document, state.isFirstSave, state.ttlHours, addToast],
  );

  const loadDocument = useCallback(
    (doc: DrawingDocument, options?: { cloudBacked?: boolean }) => {
      dispatch({ type: 'LOAD_DOCUMENT', doc, cloudBacked: options?.cloudBacked });
    },
    [],
  );

  const value = useMemo<DrawingContextValue>(
    () => ({
      state,
      setTool: (tool) => dispatch({ type: 'SET_TOOL', tool }),
      addElement: (element) => dispatch({ type: 'ADD_ELEMENT', element }),
      updateElement: (id, updates) => dispatch({ type: 'UPDATE_ELEMENT', id, updates }),
      deleteSelected: () => {
        const ids = state.document.appState.selectedElementIds;
        if (ids.length) dispatch({ type: 'DELETE_ELEMENTS', ids });
      },
      deleteElements: (ids) => {
        if (ids.length) dispatch({ type: 'DELETE_ELEMENTS', ids });
      },
      selectElements: (ids) => dispatch({ type: 'SELECT_ELEMENTS', ids }),
      setAppState: (appState) => dispatch({ type: 'SET_APP_STATE', state: appState }),
      setTitle: (title) => dispatch({ type: 'SET_TITLE', title }),
      setTtlHours: (ttlHours) => dispatch({ type: 'SET_TTL_HOURS', ttlHours }),
      undo: () => dispatch({ type: 'UNDO' }),
      redo: () => dispatch({ type: 'REDO' }),
      save,
      addToast,
      removeToast,
      duplicateSelected: () => {
        const ids = state.document.appState.selectedElementIds;
        if (ids.length) dispatch({ type: 'DUPLICATE_ELEMENTS', ids });
      },
      loadDocument,
      clearAll: () => dispatch({ type: 'CLEAR_ALL' }),
    }),
    [state, save, addToast, removeToast, loadDocument],
  );

  return <DrawingContext.Provider value={value}>{children}</DrawingContext.Provider>;
}

export { useDrawing } from './drawing-context-value';
