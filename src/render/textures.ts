import { ref } from 'vue';
import type { TextEffect } from './textEffect';

// 有纹理加载完成时自增，画面据此重绘
export const textureVersion = ref(0);
const textures = new Map<string, ImageBitmap>();
const loading = new Map<string, Promise<void>>();

export const builtinTextures = ['gold.jpg', 'rainbow.jpg', 'marble.jpg', 'galaxy.jpg', 'candy.png'].map(name => `textures/${name}`);

export const textureOf = (url: string) => textures.get(url);

// 站内纹理按部署路径解析，内嵌图片原样使用
export const textureSrc = (url: string) => (url.startsWith('data:') ? url : new URL(url.replace(/^\//, ''), new URL(import.meta.env.BASE_URL, location.href)).href);

export function loadTexture(url: string) {
  let pending = loading.get(url);
  if (!pending) {
    pending = fetch(textureSrc(url))
      .then(response => {
        if (!response.ok) throw new Error(`Failed to load texture ${response.status}`);
        return response.blob();
      })
      .then(blob => createImageBitmap(blob))
      .then(bitmap => {
        textures.set(url, bitmap);
        textureVersion.value++;
      });
    pending.catch(() => loading.delete(url));
    loading.set(url, pending);
  }
  return pending;
}

export const effectTextures = (effect?: TextEffect) => (effect?.fill.type === 'image' ? [effect.fill.url] : []);
