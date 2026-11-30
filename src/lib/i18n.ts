import { ref, watch } from 'vue';
import en from '@/locales/en';

export type Locale = 'zh-CN' | 'en';

const storageKey = 'flycut.locale';

function initialLocale(): Locale {
  const saved = localStorage.getItem(storageKey);
  if (saved === 'zh-CN' || saved === 'en') return saved;
  return navigator.language.toLowerCase().startsWith('zh') ? 'zh-CN' : 'en';
}

export const locale = ref<Locale>(initialLocale());

watch(locale, value => {
  localStorage.setItem(storageKey, value);
  document.documentElement.lang = value;
}, { immediate: true });

const dictionaries: Record<Locale, Record<string, string>> = { 'zh-CN': {}, en };

/**
 * 界面文字直接用中文原文作为键，英文界面查 locales/en.ts，查不到时显示原文。
 * `{name}` 会被 params 中的同名值替换。
 */
export function t(text: string, params?: Record<string, string | number>) {
  const template = dictionaries[locale.value][text] ?? text;
  return params ? template.replace(/\{(\w+)\}/g, (match, key: string) => (key in params ? String(params[key]) : match)) : template;
}
