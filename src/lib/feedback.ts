import { reactive, shallowReactive } from 'vue';
import { toast } from 'vue-sonner';
import { t } from '@/lib/i18n';

export const message = {
  success: (text: string) => toast.success(text),
  info: (text: string) => toast.info(text),
  warning: (text: string, options?: { duration?: number }) => toast.warning(text, options),
  error: (text: string) => toast.error(text)
};

export interface DialogRequest {
  kind: 'alert' | 'confirm' | 'prompt';
  title: string;
  message?: string;
  confirmText: string;
  cancelText: string;
  inputValue: string;
  inputPlaceholder?: string;
  /** 为 false 时点遮罩不会关闭，只能通过按钮选择 */
  dismissible: boolean;
  resolve: (value: string | null) => void;
}

export const dialogState = shallowReactive<{ current: DialogRequest | null }>({ current: null });

function open(request: Omit<DialogRequest, 'resolve'>) {
  dialogState.current?.resolve(null);
  return new Promise<string | null>(resolve => {
    const entry: DialogRequest = {
      ...request,
      resolve: value => {
        if (dialogState.current === entry) dialogState.current = null;
        resolve(value);
      }
    };
    dialogState.current = entry;
  });
}

interface DialogOptions { confirmText?: string, cancelText?: string, dismissible?: boolean }

/** 用户点确认时为 true，取消或关闭时为 false */
export async function confirmDialog(text: string, title: string, { confirmText = t('确定'), cancelText = t('取消'), dismissible = true }: DialogOptions = {}) {
  return await open({ kind: 'confirm', title, message: text, confirmText, cancelText, inputValue: '', dismissible }) !== null;
}

/** 返回输入的内容，取消或关闭时为 null */
export function promptDialog(title: string, { message: text, inputValue = '', inputPlaceholder, confirmText = t('确定'), cancelText = t('取消') }:
  DialogOptions & { message?: string, inputValue?: string, inputPlaceholder?: string } = {}) {
  return open({ kind: 'prompt', title, message: text, confirmText, cancelText, inputValue, inputPlaceholder, dismissible: true });
}

export async function alertDialog(text: string, title: string) {
  await open({ kind: 'alert', title, message: text, confirmText: t('确定'), cancelText: '', inputValue: '', dismissible: true });
}

export interface LoadingTask {
  id: number;
  text: string;
  /** 0 到 1，未知进度时为 undefined */
  progress?: number;
  detail?: string;
  onCancel?: () => void;
}

export const loadingState = reactive<{ tasks: LoadingTask[] }>({ tasks: [] });
let loadingId = 0;

/** 全屏遮罩，挡住编辑操作直到 close；传入 onCancel 时显示取消按钮 */
export function showLoading(text: string, { onCancel }: { onCancel?: () => void } = {}) {
  const id = ++loadingId;
  loadingState.tasks.push({ id, text, onCancel });
  const task = () => loadingState.tasks.find(item => item.id === id);
  return {
    update(progress: number, detail?: string) {
      const current = task();
      if (current) Object.assign(current, { progress, detail });
    },
    close() {
      const index = loadingState.tasks.findIndex(item => item.id === id);
      if (index !== -1) loadingState.tasks.splice(index, 1);
    }
  };
}

/** 根据已用时间和完成比例估算剩余时间，例如“约 1 分 05 秒” */
export function formatRemaining(elapsedMs: number, progress: number) {
  if (progress <= 0 || progress >= 1 || elapsedMs < 1000) return '';
  const seconds = Math.ceil(elapsedMs / progress * (1 - progress) / 1000);
  if (seconds < 60) return t('约 {s} 秒', { s: seconds });
  return t('约 {m} 分 {s} 秒', { m: Math.floor(seconds / 60), s: String(seconds % 60).padStart(2, '0') });
}

/** 把逐帧进度转换成遮罩上的百分比和剩余时间，最多每 200ms 刷新一次 */
export function renderProgress(loading: { update(progress: number, detail?: string): void }, now = () => performance.now()) {
  const start = now();
  let last = -Infinity;
  return (done: number, total: number) => {
    const time = now();
    if (done < total && time - last < 200) return;
    last = time;
    const progress = total ? done / total : 1;
    loading.update(progress, formatRemaining(time - start, progress));
  };
}
