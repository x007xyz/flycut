// 生成 src/data/chineseFonts.json：中文网字计划 @chinese-fonts/* 在 jsDelivr 上的字体清单
// 用法：node script/chinese-fonts.mjs
import { writeFile } from 'node:fs/promises';

const cdn = 'https://cdn.jsdelivr.net/npm';

async function json(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} ${url}`);
  return response.json();
}

async function packageNames() {
  const { objects } = await json('https://registry.npmjs.org/-/v1/search?text=keywords:chinese-fonts&size=250');
  const names = objects.map(object => object.package.name);
  return names.filter(name => name.startsWith('@chinese-fonts/')).sort();
}

async function faceOf(url) {
  const css = await (await fetch(url)).text();
  const family = css.match(/font-family:\s*"([^"]+)"/)?.[1];
  const weight = Number(css.match(/font-weight:\s*(\d+)/)?.[1] ?? 400);
  const style = css.match(/font-style:\s*(\w+)/)?.[1] ?? 'normal';
  return family && { family, weight, style, url };
}

async function fontsOf(name, labels) {
  const { version } = await json(`https://registry.npmjs.org/${name}/latest`);
  const { files } = await json(`https://data.jsdelivr.com/v1/packages/npm/${name}@${version}?structure=flat`);
  const stylesheets = files.filter(file => file.name.endsWith('/result.css'));
  const loaded = (await Promise.all(stylesheets.map(file => faceOf(`${cdn}/${name}@${version}${file.name}`)))).filter(Boolean);
  // 同名同字重同样式的多个版本（如京華老宋体 v1/v2）会互相覆盖字形，只保留最后一个
  const faces = [...new Map(loaded.map(face => [`${face.family}:${face.weight}:${face.style}`, face])).values()];
  const families = [...new Set(faces.map(face => face.family))];
  const key = name.slice('@chinese-fonts/'.length);
  // 同一字体有多个字重时，常规字重排在最前
  const byWeight = (a, b) => Math.abs(a.weight - 400) - Math.abs(b.weight - 400);
  return families.map(family => ({
    name: families.length > 1 || !labels[key] ? family : labels[key],
    family,
    package: name,
    css: faces.filter(face => face.family === family).sort(byWeight)
      .map(face => face.url)
  }));
}

const index = await json(`${cdn}/@chinese-fonts/index/index.json`);
const labels = Object.fromEntries(Object.entries(index).map(([key, { name }]) => [key, name]));
const fonts = (await Promise.all((await packageNames()).map(name => fontsOf(name, labels).catch(error => {
  console.warn(name, error.message);
  return [];
})))).flat();
await writeFile(new URL('../src/data/chineseFonts.json', import.meta.url), `${JSON.stringify(fonts, null, 2)}\n`);
console.log(`${fonts.length} fonts`);
