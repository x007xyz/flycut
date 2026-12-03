import { ref } from 'vue';
import chineseFonts from '@/data/chineseFonts.json';
import { clearTextCache, fontOf } from '@/render/text';
import type { TextEffect } from '@/render/textEffect';
import { effectTextures, loadTexture } from '@/render/textures';

export interface WebFont {
  name: string,
  family: string,
  package: string,
  css: string[]
}

// 中文网字计划 @chinese-fonts/* 经 jsDelivr 提供的字体，清单由 script/chinese-fonts.mjs 生成
export const webFonts: WebFont[] = chineseFonts;
const fontsByFamily = new Map(webFonts.map(font => [font.family, font]));

// 每个字体包自带用该字体字形绘制的 preview.svg，下拉选项直接展示，不必先加载字体
const previewOf = ({ css }: WebFont) => (css.find(url => !/Italic\/[^/]+$/.test(url)) ?? css[0]).replace(/[^/]+$/, 'preview.svg');
export const fontOptions = [{ label: 'Arial', value: 'Arial' }, ...webFonts.map(font => ({ label: font.name, value: font.family, preview: previewOf(font) }))];

// 有字形加载完成时自增；文字尺寸和画面据此重新测量、重绘
export const fontVersion = ref(0);

const stylesheets = new Map<string, Promise<void>>();
function loadStylesheet(href: string) {
  let loading = stylesheets.get(href);
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const link = document.createElement('link');
      link.rel = 'stylesheet';
      link.href = href;
      link.onload = () => resolve();
      link.onerror = () => {
        stylesheets.delete(href);
        link.remove();
        reject(new Error(`Failed to load ${href}`));
      };
      document.head.append(link);
    });
    stylesheets.set(href, loading);
  }
  return loading;
}

interface FontRequest {
  fontFamily: string,
  content: string,
  bold?: boolean,
  italic?: boolean
}

// 字体按字符分包，按文字内容加载需要的分包；画布绘制不会触发加载，要在绘制前等待。加载失败时抛出，导出据此中止
export async function loadFont({ fontFamily, content, bold, italic }: FontRequest) {
  const font = fontsByFamily.get(fontFamily);
  if (!font || typeof document === 'undefined' || !document.fonts) return;
  const spec = fontOf({ fontSize: 16, fontFamily, bold, italic });
  try {
    await Promise.all(font.css.map(loadStylesheet));
    if (document.fonts.check(spec, content)) return;
    await document.fonts.load(spec, content);
  } catch (error) {
    throw new Error(`Failed to load font ${font.name}`, { cause: error });
  }
  clearTextCache();
  fontVersion.value++;
}

// 字体和纹理填充用到的图片都要在绘制前加载好
export function loadTextAssets(tracks: readonly { type: string }[]) {
  const texts = tracks.filter((track): track is FontRequest & { type: 'text', effect: TextEffect } => track.type === 'text');
  return Promise.all([
    ...texts.map(loadFont),
    ...[...new Set(texts.flatMap(({ effect }) => effectTextures(effect)))].map(loadTexture)
  ]);
}
