import { useTrackState } from '@/stores/trackState';
import { usePlayerState } from '@/stores/playerState';
import { useMarkerState } from '@/stores/markerState';
import { baseFps } from '@/data/trackConfig';

/** 焦点在输入框、滑块等自己处理按键的控件上时不处理快捷键 */
export function isTypingTarget(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false;
  return ['input', 'textarea', 'select'].includes(target.tagName.toLowerCase()) || target.isContentEditable
    || Boolean(target.closest('[role="slider"], [role="spinbutton"], [role="listbox"], [role="menu"]'));
}

/** 对话框或全屏加载（如合成视频）打开时，快捷键不能修改背后的时间轴 */
export function isEditorBlocked() {
  return Array.from(document.querySelectorAll('[data-slot="dialog-content"], .app-loading'))
    .some(element => element.getClientRects().length > 0);
}

export function shouldSkipShortcut(event: KeyboardEvent) {
  return isEditorBlocked() || isTypingTarget(document.activeElement) || isTypingTarget(event.target);
}

export const initHotKey = () => {
  const store = useTrackState();
  const player = usePlayerState();
  const markers = useMarkerState();
  function seek(frame: number) {
    player.isPause = true;
    player.playStartFrame = Math.max(0, Math.min(frame, store.frameCount));
  }
  function zoom(step: number) {
    store.trackScale = Math.max(0, Math.min(100, store.trackScale + step));
  }
  // 捕获阶段处理，先于时间轴自带的方向键处理，避免播放头移动两次
  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (shouldSkipShortcut(event)) return;
    const { ctrlKey, metaKey, shiftKey, altKey } = event;
    const key = event.key.toLowerCase();
    const mod = ctrlKey || metaKey;
    if (mod && (key === 'z' || key === 'y')) {
      event.preventDefault();
      if (key === 'y' || shiftKey) store.redo();
      else store.undo();
      return;
    }
    if (mod && key === 'b') {
      event.preventDefault();
      store.splitSelected(player.playStartFrame);
      return;
    }
    if (mod && !shiftKey && !altKey && (key === 'c' || key === 'v' || key === 'd')) {
      // 页面上有选中的文字时保留浏览器的复制
      if (key === 'c' && window.getSelection()?.toString()) return;
      event.preventDefault();
      if (key === 'c') store.copySelected();
      else if (key === 'v') store.pasteAt(player.playStartFrame);
      else store.duplicateSelected();
      return;
    }
    if (mod && (key === '=' || key === '+' || key === '-')) {
      event.preventDefault();
      zoom(key === '-' ? -10 : 10);
      return;
    }
    if (mod || altKey) return;
    switch (key) {
      case 'backspace':
      case 'delete':
        event.preventDefault();
        if (shiftKey) store.rippleRemoveSelected();
        else store.removeSelected();
        break;
      case 'arrowleft':
      case 'arrowright':
        event.preventDefault();
        event.stopPropagation();
        seek(player.playStartFrame + (key === 'arrowleft' ? -1 : 1) * (shiftKey ? baseFps : 1));
        break;
      case 'home':
        event.preventDefault();
        seek(0);
        break;
      case 'end':
        event.preventDefault();
        seek(store.frameCount);
        break;
      case '[':
      case ']': {
        const marker = markers.neighbor(player.playStartFrame, key === '[' ? -1 : 1);
        if (marker) seek(marker.frame);
        break;
      }
      case 'm':
        event.preventDefault();
        markers.toggle(player.playStartFrame);
        break;
      case 'escape':
        // 弹出层（取色器、下拉框等）打开时 Esc 只用来关闭它
        if (!document.querySelector('[data-dismissable-layer]')) store.clearSelection();
        break;
      default:
        break;
    }
  }, { capture: true });
};
