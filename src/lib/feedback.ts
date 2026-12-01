import { reactive, shallowReactive } from 'vue';
import { toast } from 'vue-sonner';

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
export async function confirmDialog(text: string, title: string, { confirmText = '确定', cancelText = '取消', dismissible = true }: DialogOptions = {}) {
  return await open({ kind: 'confirm', title, message: text, confirmText, cancelText, inputValue: '', dismissible }) !== null;
}

/** 返回输入的内容，取消或关闭时为 null */
export function promptDialog(title: string, { message: text, inputValue = '', inputPlaceholder, confirmText = '确定', cancelText = '取消' }:
  DialogOptions & { message?: string, inputValue?: string, inputPlaceholder?: string } = {}) {
  return open({ kind: 'prompt', title, message: text, confirmText, cancelText, inputValue, inputPlaceholder, dismissible: true });
}

export async function alertDialog(text: string, title: string) {
  await open({ kind: 'alert', title, message: text, confirmText: '确定', cancelText: '', inputValue: '', dismissible: true });
}

export const loadingState = reactive<{ tasks: { id: number, text: string }[] }>({ tasks: [] });
let loadingId = 0;

/** 全屏遮罩，挡住编辑操作直到 close */
export function showLoading(text: string) {
  const id = ++loadingId;
  loadingState.tasks.push({ id, text });
  return {
    close() {
      const index = loadingState.tasks.findIndex(task => task.id === id);
      if (index !== -1) loadingState.tasks.splice(index, 1);
    }
  };
}
