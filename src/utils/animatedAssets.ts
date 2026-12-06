import { strFromU8, unzipSync } from 'fflate';
import type { AnimationConfigWithData } from 'lottie-web';
import { encodeApng } from './apng';

/**
 * Lottie 和动画 SVG 导入时逐帧渲染成 APNG，之后按普通动图素材处理：
 * 预览、导出、工程包、剪映草稿都不需要额外支持，代价是导入后不能再编辑矢量内容。
 */
const maxSide = 512;
const maxFps = 30;
const maxSeconds = 10;
const defaultSeconds = 3;
const maxArchiveBytes = 100 * 1024 * 1024;

export const isLottieFile = (file: File) => /\.(json|lottie)$/i.test(file.name) || /json|lottie/.test(file.type);
export const isSvgFile = (file: File) => file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
export const isAnimatedSvg = (text: string) => /<(animate|animateTransform|animateMotion|set)\b|@keyframes|\banimation(-name)?\s*:/i.test(text);

const rename = (name: string) => `${name.replace(/\.[^./\\]*$/, '')}.png`;

function outputSize(width: number, height: number) {
  const scale = maxSide / Math.max(width, height);
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

async function canvasPng(canvas: HTMLCanvasElement) {
  const blob = await new Promise<Blob | null>(resolve => {
    canvas.toBlob(resolve, 'image/png');
  });
  if (!blob) throw new Error('Failed to encode frame');
  return new Uint8Array(await blob.arrayBuffer());
}

async function renderFrames(name: string, width: number, height: number, seconds: number, fps: number, draw: (time: number, context: CanvasRenderingContext2D) => Promise<void> | void, canvas = document.createElement('canvas')) {
  // 重设尺寸会清空 context 状态，Lottie 渲染器缓存的变换和填充色会失效
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable');
  const count = Math.max(1, Math.round(seconds * fps));
  const frames: Uint8Array[] = [];
  for (let index = 0; index < count; index++) {
    // eslint-disable-next-line no-await-in-loop -- 逐帧渲染，同一时刻只有一帧
    await draw(index / fps, context);
    // eslint-disable-next-line no-await-in-loop
    frames.push(await canvasPng(canvas));
  }
  return new File([encodeApng(frames, fps)], rename(name), { type: 'image/png' });
}

interface LottieAsset { id?: string, p?: string, u?: string, e?: number }
interface LottieData { w: number, h: number, ip: number, op: number, fr: number, layers: unknown[], assets?: LottieAsset[] }

function base64(bytes: Uint8Array) {
  let binary = '';
  for (let index = 0; index < bytes.length; index += 0x8000) binary += String.fromCharCode(...bytes.subarray(index, index + 0x8000));
  return btoa(binary);
}

const imageTypes: Record<string, string> = { jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml' };
const imageType = (name: string) => imageTypes[/\.(\w+)$/.exec(name)?.[1].toLowerCase() ?? ''] ?? 'image/png';

/** 读取 Lottie JSON 或 dotLottie（zip）；dotLottie 里的图片内嵌成 data URL */
export async function readLottie(file: Blob): Promise<LottieData> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let data: LottieData;
  try {
    if (bytes[0] === 0x50 && bytes[1] === 0x4B) {
      // 只解压需要的条目，并限制解压后的总大小，防止压缩炸弹卡死页面
      let total = 0;
      const files = unzipSync(bytes, {
        filter: entry => {
          if (!/^(manifest\.json|(animations|a)\/[^/]+\.json|(images|i)\/.+)$/.test(entry.name)) return false;
          total += entry.originalSize;
          if (total > maxArchiveBytes) throw new Error('Archive too large');
          return true;
        }
      });
      const manifest = files['manifest.json'] ? JSON.parse(strFromU8(files['manifest.json'])) : null;
      const id = manifest?.animations?.[0]?.id;
      const key = [`animations/${id}.json`, `a/${id}.json`].find(path => id && files[path]) ?? Object.keys(files).find(path => /^(animations|a)\/[^/]+\.json$/.test(path));
      if (!key) throw new Error('No animation');
      data = JSON.parse(strFromU8(files[key]));
      data.assets?.forEach(asset => {
        const path = asset.p && !asset.e ? `${asset.u ?? ''}${asset.p}`.replace(/^\/+/, '') : '';
        const image = path ? [path, `images/${asset.p}`, `i/${asset.p}`].map(name => files[name]).find(Boolean) : undefined;
        if (!image || !asset.p) return;
        asset.p = `data:${imageType(asset.p)};base64,${base64(image)}`;
        asset.u = '';
        asset.e = 1;
      });
    } else data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('Not a valid Lottie animation');
  }
  if (!(data?.w > 0 && data.h > 0 && data.fr > 0 && data.op > data.ip && Array.isArray(data.layers))) throw new Error('Not a valid Lottie animation');
  return data;
}

export async function renderLottie(file: File) {
  const data = await readLottie(file);
  // 不带表达式引擎的精简版：导入的文件里的表达式不会被当作脚本执行
  const { default: lottie } = await import('lottie-web/build/player/lottie_light_canvas');
  const { width, height } = outputSize(data.w, data.h);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas 2D is unavailable');
  // 不传 container，渲染器直接画到给定的 context 上
  const config: Omit<AnimationConfigWithData<'canvas'>, 'container'> = {
    renderer: 'canvas', loop: false, autoplay: false, animationData: data,
    rendererSettings: { context, clearCanvas: true, preserveAspectRatio: 'xMidYMid meet' }
  };
  const animation = lottie.loadAnimation(config as AnimationConfigWithData<'canvas'>);
  try {
    // 内嵌图片加载完才会触发 DOMLoaded；外链图片加载失败时最多等 10 秒
    if (!animation.isLoaded) {
      await new Promise<void>(resolve => {
        animation.addEventListener('DOMLoaded', () => resolve());
        setTimeout(resolve, 10000);
      });
    }
    const seconds = Math.min(maxSeconds, (data.op - data.ip) / data.fr);
    return await renderFrames(file.name, width, height, seconds, Math.min(maxFps, data.fr), time => {
      animation.goToAndStop(time * data.fr, true);
    }, canvas);
  } finally {
    animation.destroy();
  }
}

/** 一轮动画的时长：SMIL 取开始时间加单次时长，CSS 取延迟加单次（有限次数时加上全部次数） */
function animationSeconds(svg: SVGSVGElement, css: Animation[]) {
  let seconds = 0;
  svg.querySelectorAll<SVGAnimationElement>('animate, animateTransform, animateMotion, set').forEach(element => {
    let start = 0;
    try {
      start = element.getStartTime();
    } catch {
      // 还没有确定的开始时间（如等待事件触发），按 0 计
    }
    try {
      seconds = Math.max(seconds, start + element.getSimpleDuration());
    } catch {
      // 时长为 indefinite
    }
  });
  css.forEach(animation => {
    const timing = animation.effect?.getComputedTiming();
    const duration = Number(timing?.duration) || 0;
    const iterations = Number.isFinite(timing?.iterations) ? Number(timing?.iterations) : 1;
    seconds = Math.max(seconds, ((timing?.delay ?? 0) + duration * iterations) / 1000);
  });
  return seconds;
}

function svgSize(svg: SVGSVGElement) {
  const length = (name: string) => {
    const value = svg.getAttribute(name)?.trim() ?? '';
    return /^[\d.]+(px)?$/.test(value) ? Number.parseFloat(value) : 0;
  };
  const box = svg.viewBox.baseVal;
  const width = length('width') || (box?.width ?? 0);
  const height = length('height') || (box?.height ?? 0);
  if (width && height) return { width, height };
  if (width && box?.width && box.height) return { width, height: width * box.height / box.width };
  if (height && box?.width && box.height) return { width: height * box.width / box.height, height };
  return { width: 300, height: 150 };
}

// 动画可能改动的样式，逐帧把计算值写成行内样式
const inheritedProps = ['fill', 'fill-opacity', 'stroke', 'stroke-width', 'stroke-opacity', 'stroke-dasharray', 'stroke-dashoffset', 'visibility', 'color'];
const ownProps = ['opacity', 'display', 'stop-color', 'stop-opacity', 'transform', 'transform-origin', 'transform-box', 'filter', 'clip-path'];
const geometryProps: Record<string, string[]> = {
  path: ['d'], circle: ['cx', 'cy', 'r'], ellipse: ['cx', 'cy', 'rx', 'ry'], rect: ['x', 'y', 'width', 'height', 'rx', 'ry'], image: ['x', 'y', 'width', 'height']
};

/** SMIL 动画的属性当前值（不是 CSS 属性的，如 points、x1） */
function animatedAttribute(element: Element, name: string) {
  if (name === 'points' && 'animatedPoints' in element) return Array.from((element as SVGPolygonElement).animatedPoints, point => `${point.x},${point.y}`).join(' ');
  const property = (element as unknown as Record<string, unknown>)[name.replace(/-(\w)/g, (_, letter: string) => letter.toUpperCase())];
  const value = (property as { animVal?: unknown } | undefined)?.animVal;
  if (value === undefined || value === null) return null;
  if (typeof value === 'string' || typeof value === 'number') return String(value);
  if (value instanceof SVGLength) return String(value.value);
  if (value instanceof SVGRect) return `${value.x} ${value.y} ${value.width} ${value.height}`;
  if (value instanceof SVGLengthList || value instanceof SVGNumberList) return Array.from(value as Iterable<SVGLength | SVGNumber>, item => item.value).join(' ');
  return null;
}

/** 解析 SMIL 时钟值（如 2s、500ms、1min、00:01.5），无法解析时视为无限 */
function clockSeconds(value: string) {
  const text = value.trim();
  const units: Record<string, number> = { h: 3600, min: 60, s: 1, ms: 0.001 };
  const timed = /^([\d.]+)(h|min|s|ms)?$/.exec(text);
  if (timed) return Number(timed[1]) * units[timed[2] ?? 's'];
  if (/^(\d+:)?\d+:[\d.]+$/.test(text)) return text.split(':').reduce((total, part) => total * 60 + Number(part), 0);
  return Infinity;
}

/** SMIL 动画在给定时刻是否生效：已开始，且未结束或结束后保持（fill="freeze"） */
function smilActive(animation: SVGAnimationElement, time: number) {
  let start: number;
  try {
    start = animation.getStartTime();
  } catch {
    return false;
  }
  if (time < start) return false;
  if (animation.getAttribute('fill') === 'freeze') return true;
  let simple = Infinity;
  try {
    simple = animation.getSimpleDuration();
  } catch {
    // indefinite
  }
  const repeatCount = animation.getAttribute('repeatCount');
  const repeatDur = animation.getAttribute('repeatDur');
  const repeats = repeatCount === 'indefinite' || (repeatCount === null && repeatDur !== null) ? Infinity : Number(repeatCount) || 1;
  // 非正数的 repeatDur 无效，浏览器会忽略
  const limit = repeatDur === null || repeatDur === 'indefinite' || !(clockSeconds(repeatDur) > 0) ? Infinity : clockSeconds(repeatDur);
  return time < start + Math.min(simple * repeats, limit);
}

/** 把当前时刻的动画状态写进副本，去掉动画后序列化成静态 SVG */
function snapshot(svg: SVGSVGElement) {
  const clone = svg.cloneNode(true) as SVGSVGElement;
  const live = [svg, ...svg.querySelectorAll('*')];
  const copies = [clone, ...clone.querySelectorAll('*')];
  const index = new Map(live.map((element, position) => [element, position]));
  // 被 <use> 引用的元素会从各个实例继承颜色，不能把定义处的计算值写死
  const referenced = [...svg.querySelectorAll<SVGUseElement>('use')].map(use => {
    const href = use.href.baseVal;
    return href.length > 1 && href.startsWith('#') ? svg.querySelector(`#${CSS.escape(href.slice(1))}`) : null;
  });
  const shared = (element: Element) => Boolean(element.closest('defs, symbol')) || referenced.some(target => target?.contains(element));
  // 共享元素只写当前帧正在生效的颜色动画，其余颜色留给各个实例继承
  const time = svg.getCurrentTime();
  const animatedPaint = new Map<Element, Set<string>>();
  const mark = (element: Element | null, prop: string) => {
    if (element) animatedPaint.set(element, (animatedPaint.get(element) ?? new Set()).add(prop));
  };
  svg.querySelectorAll<SVGAnimationElement>('animate, set').forEach(animation => {
    if (smilActive(animation, time)) mark(animation.targetElement, animation.getAttribute('attributeName') ?? '');
  });
  // getKeyframes() 不返回 CSS 变量，从 @keyframes 规则里补上
  const keyframeRules = new Map<string, CSSKeyframesRule>();
  svg.querySelectorAll('style').forEach(style => [...style.sheet?.cssRules ?? []].forEach(rule => {
    if (rule instanceof CSSKeyframesRule) keyframeRules.set(rule.name, rule);
  }));
  svg.getAnimations({ subtree: true }).forEach(animation => {
    const effect = animation.effect as KeyframeEffect | null;
    if (!effect || effect.getComputedTiming().progress === null) return;
    effect.getKeyframes().forEach(frame => Object.keys(frame).forEach(key => mark(effect.target, key.replace(/[A-Z]/g, letter => `-${letter.toLowerCase()}`))));
    const rule = 'animationName' in animation ? keyframeRules.get(String(animation.animationName)) : undefined;
    // 只取变量名：写入的是计算值，即使规则被同名规则覆盖也不会写错
    [...rule?.cssRules ?? []].forEach(frame => [...(frame as CSSKeyframeRule).style].filter(prop => prop.startsWith('--')).forEach(prop => mark(effect.target, prop)));
  });
  live.forEach((element, position) => {
    const copy = copies[position] as SVGElement;
    if (!(element instanceof SVGElement) || !copy.style) return;
    const computed = getComputedStyle(element);
    const inherited = shared(element) ? inheritedProps.filter(prop => animatedPaint.get(element)?.has(prop)) : inheritedProps;
    // 动画中的 CSS 变量也写进副本，引用它的颜色在静态帧里才能取到当前值
    const variables = [...animatedPaint.get(element) ?? []].filter(prop => prop.startsWith('--'));
    [...inherited, ...variables, ...ownProps, ...geometryProps[element.localName] ?? []].forEach(prop => copy.style.setProperty(prop, computed.getPropertyValue(prop)));
  });
  svg.querySelectorAll<SVGAnimationElement>('animate, set').forEach(animation => {
    const name = animation.getAttribute('attributeName');
    const target = animation.targetElement;
    const position = target ? index.get(target) : undefined;
    if (!name || !target || position === undefined) return;
    const value = animatedAttribute(target, name);
    if (value !== null) copies[position].setAttribute(name, value);
  });
  // animateMotion 的位移不在 transform 里，用元素相对父元素的变换矩阵代替
  svg.querySelectorAll<SVGAnimationElement>('animateMotion').forEach(animation => {
    const target = animation.targetElement as SVGGraphicsElement | null;
    const parent = target?.parentElement as SVGGraphicsElement | null;
    const position = target ? index.get(target) : undefined;
    const own = target?.getCTM?.();
    const base = parent?.getCTM?.();
    if (!own || !base || position === undefined) return;
    const matrix = base.inverse().multiply(own);
    const style = (copies[position] as SVGElement).style;
    style.setProperty('transform', `matrix(${matrix.a},${matrix.b},${matrix.c},${matrix.d},${matrix.e},${matrix.f})`);
    style.setProperty('transform-origin', '0 0');
    style.setProperty('transform-box', 'view-box');
  });
  clone.querySelectorAll('animate, animateTransform, animateMotion, set').forEach(element => element.remove());
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style');
  style.textContent = '*{animation:none!important;transition:none!important}';
  clone.prepend(style);
  return new XMLSerializer().serializeToString(clone);
}

const localUrls = (css: string) => css.replace(/url\((?!\s*['"]?\s*(?:#|data:))[^)]*\)/gi, 'none');

async function loadSvg(markup: string) {
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }));
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function renderAnimatedSvg(text: string, name: string) {
  const parsed = new DOMParser().parseFromString(text, 'image/svg+xml');
  if (parsed.documentElement.localName !== 'svg' || parsed.querySelector('parsererror')) throw new Error('Failed to parse SVG');
  // 要放进页面计算动画，先去掉脚本、事件属性、内嵌网页和外部资源
  parsed.querySelectorAll('script, foreignObject, iframe, object, embed').forEach(element => element.remove());
  parsed.querySelectorAll('*').forEach(element => [...element.attributes].forEach(attribute => {
    // 只保留内部引用和 data URL，外链图片、字体、样式都不加载，避免向第三方暴露导入行为
    if (/^on/i.test(attribute.name) || (/href$/i.test(attribute.name) && !/^\s*(#|data:)/i.test(attribute.value))) element.removeAttribute(attribute.name);
    else if (attribute.name === 'style' || /^(fill|stroke|filter|clip-path|mask|marker(-\w+)?)$/.test(attribute.name)) attribute.value = localUrls(attribute.value);
  }));
  parsed.querySelectorAll('style').forEach(style => {
    style.textContent = localUrls(style.textContent ?? '').replace(/@import[^;]*;?/gi, '');
  });
  // 放进 shadow root，页面自身的样式不会影响动画计算值
  const host = document.createElement('div');
  host.style.cssText = 'position:fixed;left:-10000px;top:0;pointer-events:none;';
  const root = host.attachShadow({ mode: 'open' });
  const svg = document.importNode(parsed.documentElement, true) as unknown as SVGSVGElement;
  root.append(svg);
  document.body.append(host);
  try {
    const size = svgSize(svg);
    const { width, height } = outputSize(size.width, size.height);
    if (!svg.getAttribute('viewBox')) svg.setAttribute('viewBox', `0 0 ${size.width} ${size.height}`);
    svg.setAttribute('width', String(width));
    svg.setAttribute('height', String(height));
    svg.pauseAnimations();
    const css = svg.getAnimations({ subtree: true });
    css.forEach(animation => animation.pause());
    const seconds = Math.min(maxSeconds, animationSeconds(svg, css) || defaultSeconds);
    return await renderFrames(name, width, height, seconds, maxFps, async(time, context) => {
      svg.setCurrentTime(time);
      css.forEach(animation => {
        animation.currentTime = time * 1000;
      });
      const image = await loadSvg(snapshot(svg));
      context.clearRect(0, 0, width, height);
      context.drawImage(image, 0, 0, width, height);
    });
  } finally {
    host.remove();
  }
}
