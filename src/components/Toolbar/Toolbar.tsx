import { useRef, type ChangeEvent } from 'react';
import {
  MousePointer2,
  Hand,
  Square,
  Diamond,
  Circle,
  ArrowRight,
  Minus,
  Pencil,
  Type,
  Image,
} from 'lucide-react';
import type { ToolType } from '../../types';
import { useDrawing } from '../../context/drawing-context-value';
import {
  IMAGE_ACCEPT_ATTR,
  placeImageElement,
  readFileAsDataUrl,
  validateImageFile,
} from '../../lib/imageUpload';
import { Tooltip } from '../Tooltip/Tooltip';
import styles from './Toolbar.module.css';

const TOOLS: { tool: ToolType; icon: typeof MousePointer2; label: string; shortcut: string }[] = [
  { tool: 'select', icon: MousePointer2, label: 'Remove', shortcut: 'V' },
  { tool: 'hand', icon: Hand, label: 'Hand', shortcut: 'H' },
  { tool: 'rectangle', icon: Square, label: 'Rectangle', shortcut: 'R' },
  { tool: 'diamond', icon: Diamond, label: 'Diamond', shortcut: 'D' },
  { tool: 'ellipse', icon: Circle, label: 'Ellipse', shortcut: 'O' },
  { tool: 'arrow', icon: ArrowRight, label: 'Arrow', shortcut: 'A' },
  { tool: 'line', icon: Minus, label: 'Line', shortcut: 'L' },
  { tool: 'freedraw', icon: Pencil, label: 'Draw', shortcut: 'P' },
  { tool: 'text', icon: Type, label: 'Text', shortcut: 'T' },
  { tool: 'image', icon: Image, label: 'Image', shortcut: 'I' },
];

export function Toolbar() {
  const { state, setTool, addElement, addToast } = useDrawing();
  const currentTool = state.document.appState.currentTool;
  const imageInputRef = useRef<HTMLInputElement>(null);

  const primaryTools = TOOLS.slice(0, 2);
  const shapeTools = TOOLS.slice(2, 9);
  const extraTools = TOOLS.slice(9);

  const handleToolClick = (tool: ToolType) => {
    if (tool === 'image') {
      imageInputRef.current?.click();
      return;
    }
    setTool(tool);
  };

  const handleImageSelect = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const validation = validateImageFile(file);
    if (!validation.valid) {
      addToast({ type: 'error', title: validation.error, duration: 4000 });
      return;
    }

    try {
      const dataUrl = await readFileAsDataUrl(file);
      const { scrollX, scrollY, zoom } = state.document.appState;
      const viewportW = typeof window !== 'undefined' ? window.innerWidth : 1024;
      const viewportH = typeof window !== 'undefined' ? window.innerHeight : 768;
      const centerPoint = {
        x: (viewportW / 2 - scrollX) / zoom,
        y: (viewportH / 2 - scrollY) / zoom,
      };
      placeImageElement(dataUrl, centerPoint, addElement, () => {
        addToast({ type: 'success', title: 'Image added', duration: 2000 });
      });
    } catch {
      addToast({ type: 'error', title: 'Failed to load image.', duration: 4000 });
    }
  };

  return (
    <nav className={styles.toolbar} aria-label="Drawing tools">
      <div className={styles.group}>
        {primaryTools.map(({ tool, icon: Icon, label, shortcut }) => (
          <Tooltip key={tool} content={label} shortcut={shortcut}>
            <button
              className={`${styles.tool} ${currentTool === tool ? styles.active : ''}`}
              onClick={() => handleToolClick(tool)}
              aria-label={label}
              aria-pressed={currentTool === tool}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </Tooltip>
        ))}
      </div>

      <div className={styles.divider} role="separator" />

      <div className={styles.group}>
        {shapeTools.map(({ tool, icon: Icon, label, shortcut }) => (
          <Tooltip key={tool} content={label} shortcut={shortcut}>
            <button
              className={`${styles.tool} ${currentTool === tool ? styles.active : ''}`}
              onClick={() => handleToolClick(tool)}
              aria-label={label}
              aria-pressed={currentTool === tool}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </Tooltip>
        ))}
      </div>

      <div className={styles.divider} role="separator" />

      <div className={styles.group}>
        {extraTools.map(({ tool, icon: Icon, label, shortcut }) => (
          <Tooltip key={tool} content={label} shortcut={shortcut}>
            <button
              className={`${styles.tool} ${currentTool === tool ? styles.active : ''}`}
              onClick={() => handleToolClick(tool)}
              aria-label={label}
              aria-pressed={currentTool === tool}
            >
              <Icon size={18} strokeWidth={1.75} aria-hidden="true" />
            </button>
          </Tooltip>
        ))}
      </div>

      <input
        ref={imageInputRef}
        type="file"
        accept={IMAGE_ACCEPT_ATTR}
        onChange={handleImageSelect}
        style={{ display: 'none' }}
        data-testid="toolbar-image-input"
        aria-hidden="true"
        tabIndex={-1}
      />
    </nav>
  );
}
