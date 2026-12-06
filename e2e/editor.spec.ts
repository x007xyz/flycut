/* global FileSystemDirectoryHandle, CompressionStream, DecompressionStream */
import { test, expect, type Page } from '@playwright/test';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { ALL_FORMATS, BufferSource, Input } from 'mediabunny';

const fixture = path.resolve('e2e/fixtures/sample.mp4');
const tracks = '.tk-track-row:has(.tk-track-clip[data-type="video"])';
const draftKey = 'flycut.editorDraft';
const textClip = '.tk-track-clip[data-type="text"]';

async function projectDir() {
  const root = await navigator.storage.getDirectory();
  const id = localStorage.getItem('flycut.currentProject');
  if (!id) throw new Error('No current project');
  const flycut = await root.getDirectoryHandle('flycut', { create: true });
  const projects = await flycut.getDirectoryHandle('projects', { create: true });
  return projects.getDirectoryHandle(id, { create: true });
}

function readDraft(page: Page): Promise<string | null> {
  return page.evaluate(async source => {
    try {
      // eslint-disable-next-line no-new-func
      const dir = await (new Function(`return (${source})()`)() as Promise<FileSystemDirectoryHandle>);
      const file = await (await dir.getFileHandle('project.json.gz')).getFile();
      return await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
    } catch {
      return null;
    }
  }, projectDir.toString());
}

async function writeDraft(page: Page, text: string) {
  await page.evaluate(async({ source, text: json }) => {
    // eslint-disable-next-line no-new-func
    const dir = await (new Function(`return (${source})()`)() as Promise<FileSystemDirectoryHandle>);
    const writable = await (await dir.getFileHandle('project.json.gz', { create: true })).createWritable();
    await new Blob([json]).stream()
.pipeThrough(new CompressionStream('gzip'))
.pipeTo(writable);
  }, { source: projectDir.toString(), text });
}

function videoClips(json: string | null) {
  return JSON.parse(json ?? '{}').lines?.find((line: { t: string }) => line.t === 'video')?.c;
}

async function addText(page: Page, content: string) {
  await page.locator('.tabsToggle').getByText('文字', { exact: true })
.click();
  await page.getByText('添加文字', { exact: true }).click();
  await page.locator(textClip).click({ position: { x: 12, y: 14 }});
  await page.getByPlaceholder('请输入内容').fill(content);
}

test('clips can be copied, pasted at the playhead and duplicated', async({ page }) => {
  // 时间轴只渲染可见区域内的片段，用草稿里的起点检查
  const starts = async() => {
    const draft = JSON.parse(await readDraft(page) ?? '{}');
    const lines = draft.lines?.filter((line: { t: string }) => line.t === 'text') ?? [];
    return lines.flatMap((line: { c: { s: number }[] }) => line.c.map(clip => clip.s)).sort((x: number, y: number) => x - y);
  };
  await addText(page, 'Copy me');
  await page.locator(textClip).click({ position: { x: 12, y: 14 }});
  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('End');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(starts).toEqual([0, 1800]);
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(starts).toEqual([0, 1800, 3600]);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(starts).toEqual([0, 1800]);
  await page.locator(textClip).first()
    .click({ position: { x: 12, y: 14 }});
  // 和后面的片段重叠时放到新的一行
  await page.locator('[data-action="DuplicateIcon"]').click();
  await expect.poll(starts).toEqual([0, 1800, 1800]);
});

test('several clips can be selected, moved, copied and deleted together', async({ page }) => {
  const starts = async() => {
    const draft = JSON.parse(await readDraft(page) ?? '{}');
    const lines = draft.lines?.filter((line: { t: string }) => line.t === 'text') ?? [];
    return lines.flatMap((line: { c: { s: number }[] }) => line.c.map(clip => clip.s)).sort((x: number, y: number) => x - y);
  };
  await addText(page, 'Group');
  await page.locator(textClip).click({ position: { x: 12, y: 14 }});
  await page.keyboard.press('ControlOrMeta+d');
  await expect.poll(starts).toEqual([0, 1800]);
  // 缩小时间轴，两个片段都在可见范围内
  // eslint-disable-next-line no-await-in-loop
  for (let i = 0; i < 6; i++) await page.keyboard.press('ControlOrMeta+-');
  const clips = page.locator(textClip);
  await expect(clips).toHaveCount(2);
  await clips.nth(0).click({ position: { x: 4, y: 14 }, modifiers: ['ControlOrMeta'] });
  const selected = page.locator('.tk-track-clip.is-selected');
  await expect(selected).toHaveCount(2);
  await clips.nth(0).click({ position: { x: 4, y: 14 }, modifiers: ['ControlOrMeta'] });
  await expect(selected).toHaveCount(1);
  await clips.nth(0).click({ position: { x: 4, y: 14 }, modifiers: ['ControlOrMeta'] });
  await expect(selected).toHaveCount(2);

  // 拖动其中一个，两个一起右移
  const box = (await clips.nth(1).boundingBox())!;
  await page.mouse.move(box.x + 6, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 46, box.y + box.height / 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(async() => {
    const [a, b] = await starts();
    return a > 0 && b - a === 1800;
  }).toBe(true);

  await page.keyboard.press('ControlOrMeta+c');
  await page.keyboard.press('End');
  await page.keyboard.press('ControlOrMeta+v');
  await expect.poll(async() => (await starts()).length).toBe(4);
  const [first, , third, fourth] = await starts();
  expect(fourth - third).toBe(1800);
  expect(third).toBeGreaterThan(first);

  // 框选空白处到第一个片段，选中原来的两个片段后一起删除
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async() => (await starts()).length).toBe(2);
  const row = (await page.locator('.tk-track-row:has(.tk-track-clip[data-type="text"])').boundingBox())!;
  const last = (await clips.nth(1).boundingBox())!;
  // 框先拉大再缩回到最后一个片段，只删除框里的片段
  await page.mouse.move(last.x + last.width + 30, row.y + 2);
  await page.mouse.down();
  await page.mouse.move(row.x + 20, row.y + row.height - 2, { steps: 8 });
  await page.mouse.move(last.x + last.width - 4, row.y + row.height - 2, { steps: 8 });
  await page.mouse.up();
  await expect(selected).toHaveCount(1);
  await page.keyboard.press('Backspace');
  await expect.poll(async() => (await starts()).length).toBe(1);
  await page.keyboard.press('ControlOrMeta+z');
  await expect.poll(async() => (await starts()).length).toBe(2);
  await page.mouse.move(last.x + last.width + 30, row.y + 2);
  await page.mouse.down();
  await page.mouse.move(row.x + 20, row.y + row.height - 2, { steps: 8 });
  await page.mouse.up();
  await page.keyboard.press('Backspace');
  await expect.poll(starts).toEqual([]);
});

async function removeClip(page: Page, selector: string) {
  await page.locator(selector).click({ position: { x: 12, y: 14 }});
  await page.keyboard.press('Backspace');
}

async function openResources(page: Page) {
  await page.locator('.tabsToggle').getByText('资源', { exact: true })
    .click();
}

async function dropRawFile(page: Page, name: string) {
  const bytes = [...readFileSync(path.resolve('e2e/fixtures', name))];
  const dataTransfer = await page.evaluateHandle(({ bytes: fileBytes, name: fileName }) => {
    const transfer = new DataTransfer();
    transfer.items.add(new File([new Uint8Array(fileBytes)], fileName, {
      type: fileName.endsWith('.mp4') ? 'video/mp4' : 'text/plain'
    }));
    return transfer;
  }, { bytes, name });
  const timeline = page.locator('.trackList');
  await timeline.dispatchEvent('dragover', { dataTransfer });
  await timeline.dispatchEvent('drop', { dataTransfer });
  await dataTransfer.dispose();
}

// 文件先导入资源列表，再把资源卡片拖到时间轴
async function addMedia(page: Page, name = 'sample.mp4') {
  await openResources(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('导入资源', { exact: true }).click();
  await (await chooser).setFiles(path.resolve('e2e/fixtures', name));
  const card = page.locator(`.media-card[title="${name}"]`);
  await expect(card).toHaveCount(1);
  await expect(page.locator('.media-loading')).toHaveCount(0);
  await card.dragTo(page.locator('.trackList'));
}

async function expectImported(page: Page) {
  await expect(page.locator(tracks)).toHaveCount(1);
  await expect.poll(() => page.locator('#player .move-target canvas').first()
    .evaluate((element: HTMLCanvasElement) => {
    const copy = document.createElement('canvas');
    copy.width = 160;
    copy.height = 90;
    const ctx = copy.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.drawImage(element, 0, 0, 160, 90);
    const pixels = ctx.getImageData(0, 0, 160, 90).data;
    return pixels.some((value, index) => index % 4 !== 3 && value > 50);
  })).toBe(true);
}

async function expectIdle(page: Page, pickerCalls: number) {
  await expect(page.locator('.app-loading')).toHaveCount(0);
  await expect(page.getByRole('button', { name: '合成视频' })).toBeEnabled();
  await expect.poll(() => page.evaluate(async() => {
    const root = await navigator.storage.getDirectory();
    const names: string[] = [];
    for await (const name of (root as any).keys()) names.push(name);
    return names.filter(name => name.startsWith('flycut-export-'));
  })).toEqual([]);
  expect(await page.evaluate(() => (window as any).savePickerCalls)).toBe(pickerCalls);
}

async function openEditor(page: Page) {
  await page.addInitScript(() => {
    (window as any).savePickerCalls = 0;
    (window as any).showSaveFilePicker = async() => {
      (window as any).savePickerCalls++;
      throw new DOMException('User cancelled', 'AbortError');
    };
  });
  await page.goto('/');
  await expect(page.getByRole('button', { name: '合成视频' })).toBeVisible();
}

test.beforeEach(async({ page }) => openEditor(page));

test('empty project offers media drop and has no tracks', async({ page }) => {
  await expect(page.getByText('从资源列表把视频、图片或音频拖到这里，开始编辑你的大作吧~')).toBeVisible();
  await expect(page.locator('.tk-track-row')).toHaveCount(0);
});

test('dragging an MP4 resource to the timeline creates a video track and renders preview pixels', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
});

async function dragVideo(page: Page, dx: number) {
  const target = page.locator('.move-target[data-kind="video"]');
  await expect(target).toHaveCount(1);
  const before = await target.boundingBox();
  const picture = await target.locator('canvas').boundingBox();
  if (!before || !picture) throw new Error('video element not visible');
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width / 2 + dx, before.y + before.height / 2, { steps: 8 });
  await page.mouse.up();
  return { target, before, picture };
}

test('preview video is a DOM element that moves with the Moveable drag', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const { target, before, picture } = await dragVideo(page, 40);
  await expect(page.locator('.cc-move .moveable-control').first()).toBeVisible();
  const after = await target.boundingBox();
  const moved = await target.locator('canvas').boundingBox();
  expect(after!.x - before.x).toBeGreaterThan(30);
  expect(moved!.x - picture.x).toBeCloseTo(after!.x - before.x, 0);
  const centerX = async() => videoClips(await readDraft(page))?.[0]?.x;
  await expect.poll(centerX).toBeGreaterThan(0);
});

async function addFromLibrary(page: Page, count: number) {
  const cards = page.locator('.media-card');
  await expect(cards).toHaveCount(count);
  await expect(page.locator('.media-loading')).toHaveCount(0);
  // 导入只进入素材列表，不直接放到时间轴
  await expect(page.locator('.tk-track-clip')).toHaveCount(0);
  for (let i = 0; i < count; i++) {
    // eslint-disable-next-line no-await-in-loop -- 按顺序添加
    await cards.nth(i).hover();
    // eslint-disable-next-line no-await-in-loop
    await cards.nth(i).locator('.media-add')
.click();
  }
}

test('resource file chooser creates a video track', async({ page }) => {
  await page.locator('.tabsToggle').getByText('资源', { exact: true })
    .click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('导入资源', { exact: true }).click();
  await (await chooser).setFiles(fixture);
  await addFromLibrary(page, 1);
  await expectImported(page);
});

function wavFile(seconds: number) {
  const rate = 8000;
  const samples = rate * seconds;
  const buffer = Buffer.alloc(44 + samples * 2);
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + samples * 2, 4);
  buffer.write('WAVEfmt ', 8);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(rate, 24);
  buffer.writeUInt32LE(rate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(samples * 2, 40);
  for (let i = 0; i < samples; i++) buffer.writeInt16LE(Math.round(Math.sin(i / rate * 2 * Math.PI * 440) * 8000), 44 + i * 2);
  return buffer;
}

test('one resource chooser imports video, image and audio together', async({ page }) => {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAEElEQVR4nGP4z8AARwzEcQCukw/x0F8jngAAAABJRU5ErkJggg==', 'base64');
  await page.locator('.tabsToggle').getByText('资源', { exact: true })
    .click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('导入资源', { exact: true }).click();
  await (await chooser).setFiles([
    { name: 'sample.mp4', mimeType: 'video/mp4', buffer: readFileSync(fixture) },
    { name: 'dot.png', mimeType: 'image/png', buffer: png },
    { name: 'tone.wav', mimeType: 'audio/wav', buffer: wavFile(1) }
  ]);
  await expect(page.locator('.media-loading')).not.toHaveCount(0);
  await addFromLibrary(page, 3);
  await Promise.all(['video', 'image', 'audio']
    .map(type => expect(page.locator(`.tk-track-clip[data-type="${type}"]`)).toHaveCount(1)));
  await expect(page.locator('.move-target[data-kind="image"]')).toHaveCount(1);
});

test('files dropped on the timeline are not imported and unsupported resources warn', async({ page }) => {
  await dropRawFile(page, 'sample.mp4');
  await expect(page.getByText('请先在左侧“资源”中导入文件，再把资源拖到时间轴', { exact: true })).toBeVisible();
  await expect(page.locator('.tk-track-row')).toHaveCount(0);
  await openResources(page);
  await expect(page.locator('.media-card, .media-loading')).toHaveCount(0);

  const chooser = page.waitForEvent('filechooser');
  await page.getByText('导入资源', { exact: true }).click();
  await (await chooser).setFiles(path.resolve('e2e/fixtures/not-video.txt'));
  await expect(page.getByText('请导入视频、图片或音频文件', { exact: true })).toBeVisible();
  await expect(page.locator('.media-card')).toHaveCount(0);
  await expect(page.locator('.tk-track-row')).toHaveCount(0);
});

test('autosave restores split video, edited text and the playhead, then resumes playback', async({ page }) => {
  await page.addInitScript(() => {
    const NativeAudio = window.Audio;
    window.Audio = function(src?: string) {
      const audio = new NativeAudio(src);
      audio.addEventListener('playing', () => {
        document.documentElement.setAttribute('data-test-playing-src', audio.currentSrc);
      });
      return audio;
    } as typeof Audio;
  });
  await addMedia(page);
  await expectImported(page);

  const video = page.locator('.tk-track-clip[data-type="video"]');
  const ruler = page.locator('.tk-ruler-canvas');
  const toolbarActions = page.locator('.trackList').locator('..')
.locator('.float-left > div');
  await ruler.click({ position: { x: 27, y: 10 }});
  await video.click({ position: { x: 12, y: 14 }});
  await toolbarActions.nth(2).click();
  await expect(video).toHaveCount(2);

  await addText(page, 'Draft subtitle');
  await page.locator('[data-slot="slider"]').getByRole('slider')
.last()
.press('ArrowRight');
  await expect.poll(() => readDraft(page)).toContain('Draft subtitle');
  const saved = JSON.parse(await readDraft(page) ?? '');
  expect(saved.scale).toBe(70);
  expect(saved.at).toBe(6);
  const [head, tail] = videoClips(JSON.stringify(saved));
  expect(head).toMatchObject({ s: 0, e: 6, r: expect.any(Number) });
  expect(tail).toMatchObject({ s: 6, l: 6 });
  // 默认值不写入工程文件，两个片段共用一条素材记录
  expect(head).not.toHaveProperty('l');
  expect(tail).not.toHaveProperty('r');
  expect(saved.assets).toHaveLength(1);
  expect(JSON.stringify(saved)).not.toContain('blob:');

  await page.reload();
  await expect(video).toHaveCount(2);
  await expectImported(page);
  await expect(page.getByText('00:00:00:06', { exact: true })).toBeVisible();
  await expect(page.locator('[data-slot="slider"]').getByRole('slider')
.last()).toHaveAttribute('aria-valuenow', '70');
  await page.locator(textClip).click({ position: { x: 12, y: 14 }});
  await expect(page.getByPlaceholder('请输入内容')).toHaveValue('Draft subtitle');

  const playControl = page.locator('#player').locator('../..')
.locator('.player-toggle > svg:visible');
  await playControl.click();
  await expect(page.locator('html')).toHaveAttribute('data-test-playing-src', /^blob:/);
  await playControl.click();
  await page.locator(textClip).click({ position: { x: 12, y: 14 }});
  await page.getByPlaceholder('请输入内容').fill('Continued after reload');
  await expect.poll(() => readDraft(page)).toContain('Continued after reload');
});

test('muted video does not play its audio in the preview', async({ page }) => {
  await page.evaluate(() => {
    const NativeAudio = window.Audio;
    (window as any).playingCount = 0;
    window.Audio = function(src?: string) {
      const audio = new NativeAudio(src);
      audio.addEventListener('playing', () => (window as any).playingCount++);
      return audio;
    } as typeof Audio;
  });
  await addMedia(page);
  await expectImported(page);
  await page.locator('.move-target[data-kind="video"]').click();
  const mute = page.locator('.formItem', { hasText: '静音' }).getByRole('switch');
  await mute.click();
  await expect(mute).toHaveAttribute('data-state', 'checked');
  const playControl = page.locator('#player').locator('../..')
    .locator('.player-toggle > svg:visible');
  await playControl.click();
  // 示例视频只有 0.5 秒，等待播放结束
  await page.waitForTimeout(1000);
  expect(await page.evaluate(() => (window as any).playingCount)).toBe(0);

  await page.locator('.move-target[data-kind="video"]').click();
  await mute.click();
  await expect(mute).not.toHaveClass(/is-checked/);
  await playControl.click();
  await expect.poll(() => page.evaluate(() => (window as any).playingCount)).toBeGreaterThan(0);
});

test('timeline trim updates the source range and undo restores it', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const video = page.locator('.tk-track-clip[data-type="video"]');
  const offsetL = async() => { const clips = videoClips(await readDraft(page)); return clips ? clips[0].l ?? 0 : undefined; };
  await video.click({ position: { x: 12, y: 14 }});
  const handle = await video.locator('.tk-track-clip-handle').first()
    .boundingBox();
  if (!handle) throw new Error('trim handle not visible');
  const y = handle.y + handle.height / 2;
  await page.mouse.move(handle.x + handle.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(handle.x + handle.width / 2 + 40, y, { steps: 5 });
  await page.mouse.up();
  await expect.poll(offsetL).toBeGreaterThan(0);

  await page.locator('.trackList').locator('..')
    .locator('.float-left > div')
    .first()
    .click();
  await expect.poll(offsetL).toBe(0);
});

test('deleting the last clip stays deleted after an immediate reload', async({ page }) => {
  await addText(page, 'Do not resurrect');
  await expect.poll(() => readDraft(page)).toContain('Do not resurrect');
  await removeClip(page, textClip);
  await page.reload();
  await expect(page.locator('.tk-track-clip')).toHaveCount(0);
  await expect(page.getByText('从资源列表把视频、图片或音频拖到这里，开始编辑你的大作吧~')).toBeVisible();
  expect(JSON.parse(await readDraft(page) ?? '').lines).toEqual([]);
});

test('clearing a numeric text property resets it without invalidating the draft', async({ page }) => {
  await addText(page, 'Keep this text');
  const fontForm = page.locator('.formItem').filter({ hasText: '字号' });
  const fontSize = fontForm.getByRole('spinbutton');
  await fontSize.fill('42');
  await fontSize.press('Tab');
  await expect.poll(() => readDraft(page)).toContain('"fontSize":42');
  await fontSize.fill('');
  await fontSize.press('Tab');
  await expect.poll(() => readDraft(page)).toContain('"fontSize":24');
  await page.reload();
  await page.locator(textClip).click({ position: { x: 12, y: 14 }});
  await expect(fontSize).toHaveValue('24');
  await expect(page.getByPlaceholder('请输入内容')).toHaveValue('Keep this text');
});

test('missing cached media preserves the original draft until the timeline changes', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  await addText(page, 'Still here');
  await expect.poll(() => readDraft(page)).toContain('Still here');
  const draft = await readDraft(page) ?? '';
  const assetId = JSON.parse(draft).assets[0].id;
  await page.evaluate(async id => {
    const root = await navigator.storage.getDirectory();
    const assets = await (await root.getDirectoryHandle('flycut')).getDirectoryHandle('assets');
    await assets.removeEntry(id, { recursive: true });
  }, assetId);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('草稿中有素材丢失或无法读取');
  await expect(page.locator(tracks)).toHaveCount(0);
  await page.locator(textClip).click({ position: { x: 12, y: 14 }});
  await expect(page.getByPlaceholder('请输入内容')).toHaveValue('Still here');
  const timelineZoom = page.locator('[data-slot="slider"]').getByRole('slider')
.last();
  await timelineZoom.press('ArrowRight');
  await expect(timelineZoom).toHaveAttribute('aria-valuenow', '70');
  await page.reload();
  expect(await readDraft(page)).toBe(draft);
  await page.locator(textClip).click({ position: { x: 12, y: 14 }});
  await page.getByPlaceholder('请输入内容').fill('Recovered and edited');
  await expect.poll(() => readDraft(page)).toContain('Recovered and edited');
});

test('an invalid draft leaves a usable editor without overwriting the original', async({ page }) => {
  const invalid = '{"version":42,"lines":[]}';
  await writeDraft(page, invalid);
  await page.reload();
  await expect(page.getByRole('alert')).toContainText('无法读取本地草稿');
  await expect(page.locator('.tk-track-clip')).toHaveCount(0);
  expect(await readDraft(page)).toBe(invalid);
  await addText(page, 'Fresh draft');
  await expect.poll(() => readDraft(page)).toContain('Fresh draft');
});

for (const encoder of ['VideoEncoder', 'AudioEncoder']) {
  test(`unsupported ${encoder} clears export loader without opening picker`, async({ page }) => {
    await addMedia(page);
    await expectImported(page);
    await page.evaluate(encoderName => {
      (window as any)[encoderName].isConfigSupported = async(config: unknown) => ({ supported: false, config });
    }, encoder);
    await page.getByRole('button', { name: '合成视频' }).click();
    await expect(page.getByText('当前浏览器不支持 MP4 所需的 H.264 或 AAC/Opus 编码，请更换浏览器后重试')).toBeVisible();
    await expectIdle(page, 0);
  });
}

test('video with a text overlay checks the MP4 output encoder settings', async({ page }) => {
  const videoConfigs: unknown[] = [];
  await page.exposeFunction('recordVideoEncoderConfig', (config: unknown) => {
    videoConfigs.push(config);
  });
  await page.evaluate(() => {
    const nativeCheck = window.VideoEncoder.isConfigSupported.bind(window.VideoEncoder);
    window.VideoEncoder.isConfigSupported = async config => {
      await (window as any).recordVideoEncoderConfig(config);
      return nativeCheck(config);
    };
    window.AudioEncoder.isConfigSupported = async config => ({ supported: false, config });
  });

  await addMedia(page);
  await expectImported(page);
  await page.getByText('文字', { exact: true }).click();
  await page.getByText('添加文字', { exact: true }).click();
  await expect(page.locator('.tk-track-row:has(.tk-track-clip[data-type="text"])')).toHaveCount(1);

  await page.getByRole('button', { name: '合成视频' }).click();
  await expect(page.getByText('当前浏览器不支持 MP4 所需的 H.264 或 AAC/Opus 编码，请更换浏览器后重试')).toBeVisible();
  expect(videoConfigs).toEqual([{
    codec: 'avc1.42E032',
    width: 1080,
    height: 1920,
    bitrate: 5e6,
    framerate: 30
  }]);
  await expectIdle(page, 0);
});

test('canvas ratio switches the preview and export size and is saved with the project', async({ page }) => {
  const videoConfigs: { width: number, height: number }[] = [];
  await page.exposeFunction('recordVideoEncoderConfig', (config: { width: number, height: number }) => {
    videoConfigs.push(config);
  });
  await page.evaluate(() => {
    window.VideoEncoder.isConfigSupported = async config => {
      await (window as any).recordVideoEncoderConfig(config);
      return { supported: true, config };
    };
    window.AudioEncoder.isConfigSupported = async config => ({ supported: false, config });
  });
  const playerRatio = () => page.locator('#player').evaluate(element => element.clientWidth / element.clientHeight);
  expect(await playerRatio()).toBeCloseTo(9 / 16, 2);

  await page.getByText('画布 9:16').click();
  await page.getByRole('menuitemradio', { name: '16:9 横屏' }).click();
  await expect(page.getByText('画布 16:9')).toBeVisible();
  await expect.poll(playerRatio).toBeCloseTo(16 / 9, 2);

  await page.getByText('文字', { exact: true }).click();
  await page.getByText('添加文字', { exact: true }).click();
  await page.getByRole('button', { name: '合成视频' }).click();
  await expect(page.getByText('当前浏览器不支持 MP4 所需的 H.264 或 AAC/Opus 编码，请更换浏览器后重试')).toBeVisible();
  expect(videoConfigs).toMatchObject([{ width: 1920, height: 1080 }]);

  await expect.poll(() => readDraft(page)).toContain('"cr":"16:9"');
  await page.reload();
  await expect(page.getByText('画布 16:9')).toBeVisible();
  await expect.poll(playerRatio).toBeCloseTo(16 / 9, 2);
});

async function saveToOpfs(page: Page, filename: string) {
  await page.evaluate(name => {
    (window as any).showSaveFilePicker = async() => {
      (window as any).savePickerCalls++;
      const directory = await navigator.storage.getDirectory();
      return directory.getFileHandle(name, { create: true });
    };
  }, filename);
  await page.getByRole('button', { name: '合成视频' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('button', { name: '保存 MP4', exact: true }).click();
  await expect(page.getByText('合成视频成功', { exact: true })).toBeVisible();
  await expectIdle(page, 1);
}

async function expectPlayableAudio(page: Page, filename: string, audible = true) {
  const playback = await page.evaluate(async name => {
    const directory = await navigator.storage.getDirectory();
    const file = await (await directory.getFileHandle(name)).getFile();
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    const audio = new AudioContext();
    const source = audio.createMediaElementSource(video);
    const analyser = audio.createAnalyser();
    source.connect(analyser).connect(audio.destination);
    const spectrum = new Uint8Array(analyser.frequencyBinCount);
    const toneBin = Math.round(440 * analyser.fftSize / audio.sampleRate);
    let toneLevel = 0;
    try {
      video.src = url;
      await Promise.all([audio.resume(), video.play()]);
      await new Promise<void>(resolve => {
        const deadline = performance.now() + 5000;
        function sample() {
          analyser.getByteFrequencyData(spectrum);
          toneLevel = Math.max(toneLevel, spectrum[toneBin]);
          if (video.ended || performance.now() >= deadline) resolve();
          else requestAnimationFrame(sample);
        }
        sample();
      });
      return {
        width: video.videoWidth,
        height: video.videoHeight,
        time: video.currentTime,
        ended: video.ended,
        toneLevel
      };
    } finally {
      video.pause();
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
      await audio.close();
    }
  }, filename);
  expect(playback).toMatchObject({ width: 1080, height: 1920, ended: true });
  expect(playback.time).toBeGreaterThan(0.4);
  if (audible) expect(playback.toneLevel).toBeGreaterThan(100);
  else expect(playback.toneLevel).toBeLessThan(20);
}

test('clip volume persists and is applied to the exported audio', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  await page.locator('.move-target[data-kind="video"]').click();
  const volume = page.locator('.formItem', { hasText: '音量' });
  await volume.getByRole('slider').focus();
  await page.keyboard.press('Home');
  await expect(volume).toContainText('0%');
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]?.vo).toBe(0);
  await saveToOpfs(page, 'volume-zero.mp4');
  await expectPlayableAudio(page, 'volume-zero.mp4', false);
});

test('clip speed shortens the clip and the exported video', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  await page.locator('.move-target[data-kind="video"]').click();
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]?.e).toBeGreaterThan(0);
  const { e: end } = videoClips(await readDraft(page))[0];
  const speed = page.locator('.formItem', { hasText: '速度' }).locator('input');
  await speed.fill('2');
  await speed.press('Tab');
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]).toMatchObject({ sp: 2, e: Math.round(end / 2) });
  await saveToOpfs(page, 'speed.mp4');

  const bytes = await page.evaluate(async name => {
    const directory = await navigator.storage.getDirectory();
    return Array.from(new Uint8Array(await (await (await directory.getFileHandle(name)).getFile()).arrayBuffer()));
  }, 'speed.mp4');
  const input = new Input({ source: new BufferSource(Buffer.from(bytes)), formats: ALL_FORMATS });
  expect(await input.computeDuration()).toBeCloseTo(Math.round(end / 2) / 30, 1);
});

test('exported MP4 plays the source audio and can be edited again', async({ page, browser, baseURL }) => {
  await addMedia(page);
  await expectImported(page);
  const name = 'with-audio.mp4';
  await saveToOpfs(page, name);
  await expectPlayableAudio(page, name);

  const bytes = await page.evaluate(async filename => {
    const directory = await navigator.storage.getDirectory();
    const file = await (await directory.getFileHandle(filename)).getFile();
    return Array.from(new Uint8Array(await file.arrayBuffer()));
  }, name);
  const reopened = await browser.newPage({ baseURL });
  try {
    await openEditor(reopened);
    await reopened.locator('.tabsToggle').getByText('资源', { exact: true })
    .click();
    const chooser = reopened.waitForEvent('filechooser');
    await reopened.getByText('导入资源', { exact: true }).click();
    await (await chooser).setFiles({ name, mimeType: 'video/mp4', buffer: Buffer.from(bytes) });
    await addFromLibrary(reopened, 1);
    await expectImported(reopened);
    await saveToOpfs(reopened, 're-export.mp4');
    await expectPlayableAudio(reopened, 're-export.mp4');
  } finally {
    await reopened.close();
  }
});

test('export settings choose the output resolution, frame rate and bitrate', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  await page.getByRole('button', { name: '导出设置' }).click();
  const choose = async(label: string, option: string) => {
    await page.getByRole('combobox', { name: label }).click();
    await page.getByRole('option', { name: option, exact: true }).click();
  };
  await choose('分辨率', '720p');
  await choose('帧率', '60 fps');
  await expect(page.locator('.export-summary')).toHaveText('输出 720×1280，60 fps，4.4 Mbps');
  await choose('码率', '8 Mbps');
  await expect(page.locator('.export-summary')).toHaveText('输出 720×1280，60 fps，8 Mbps');
  await page.keyboard.press('Escape');
  await page.reload();
  await expectImported(page);
  await saveToOpfs(page, 'settings.mp4');

  const bytes = await page.evaluate(async name => {
    const directory = await navigator.storage.getDirectory();
    return Array.from(new Uint8Array(await (await (await directory.getFileHandle(name)).getFile()).arrayBuffer()));
  }, 'settings.mp4');
  const input = new Input({ source: new BufferSource(Buffer.from(bytes)), formats: ALL_FORMATS });
  const video = await input.getPrimaryVideoTrack();
  expect([video?.displayWidth, video?.displayHeight]).toEqual([720, 1280]);
  const stats = await video!.computePacketStats();
  expect(stats.averagePacketRate).toBeCloseTo(60, 0);
});

test('missing Opus metadata aborts export without opening the save picker', async({ page }) => {
  await page.evaluate(() => {
    const NativeEncoder = (window as any).AudioEncoder;
    (window as any).AudioEncoder = class extends NativeEncoder {
      constructor({ output, error }: { output: (chunk: unknown) => void, error: (error: DOMException) => void }) {
        super({ output: (chunk: unknown) => output(chunk), error });
      }
    };
  });
  await addMedia(page);
  await expectImported(page);
  await page.getByRole('button', { name: '合成视频' }).click();
  await expect(page.getByText('导出视频失败，请重试')).toBeVisible();
  await expectIdle(page, 0);
});

test('encoding recovers after confirm and save-picker cancellation', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const exportButton = page.getByRole('button', { name: '合成视频' });
  async function renderAndCancel(action: string, calls: number) {
    await exportButton.click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByText('视频已合成，是否保存 MP4？')).toBeVisible({ timeout: 90000 });
    await expect(page.locator('.app-loading')).toHaveCount(0);
    await dialog.getByRole('button', { name: action, exact: true }).click();
    await expect(dialog).not.toBeVisible();
    await expectIdle(page, calls);
  }
  await renderAndCancel('取消', 0);
  await renderAndCancel('保存 MP4', 1);
  await renderAndCancel('取消', 1);
});

test.describe('phone layout', () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });

  test('panels move to bottom tabs and media can be added by tapping', async({ page }) => {
    await expect(page.locator('.tabsToggle')).toHaveCount(0);
    const tabs = page.locator('.mobile-tabs');
    await tabs.getByText('资源', { exact: true }).tap();
    const chooser = page.waitForEvent('filechooser');
    await page.locator('.mobile-sheet').getByText('导入资源', { exact: true })
      .tap();
    await (await chooser).setFiles(path.resolve('e2e/fixtures', 'sample.mp4'));
    await expect(page.locator('.media-loading')).toHaveCount(0);
    await page.locator('.media-card[title="sample.mp4"] .media-add').tap();
    await expect(page.locator(tracks)).toHaveCount(1);
    await page.locator('.mobile-sheet-close').tap();
    await page.locator('.tk-track-clip[data-type="video"]').tap({ position: { x: 12, y: 14 }});
    await tabs.getByText('属性', { exact: true }).tap();
    await expect(page.locator('.mobile-sheet').getByText('缩放', { exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  });
});

test('the interface language can be switched to English and is remembered', async({ page }) => {
  await page.locator('.locale-switch').click();
  await expect(page.getByRole('button', { name: 'Export video' })).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await page.reload();
  await expect(page.getByRole('button', { name: 'Export video' })).toBeVisible();
  await expect(page.locator('.tabsToggle').getByText('Media', { exact: true })).toBeVisible();
  await page.locator('.locale-switch').click();
  await expect(page.getByRole('button', { name: '合成视频' })).toBeVisible();
});

test('export shows progress and can be cancelled while rendering', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  // 默认文字片段 60 秒，合成需要一段时间，足够在中途取消
  await addText(page, 'Long export');
  await page.getByRole('button', { name: '合成视频' }).click();
  const overlay = page.locator('.app-loading');
  await expect(overlay.locator('.loading-detail')).toContainText('%');
  await overlay.getByRole('button', { name: '取消' }).click();
  await expect(page.getByText('已取消合成')).toBeVisible();
  await expect(page.getByText('视频已合成，是否保存 MP4？')).toHaveCount(0);
  await expectIdle(page, 0);
});

test('cropping hides the cut edge in the preview and is saved', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const target = page.locator('.move-target[data-kind="video"]');
  await target.click();
  await page.getByRole('button', { name: '裁剪' }).click();
  const left = page.locator('.formItem', { hasText: /^左/ });
  await left.getByRole('slider').focus();
  await page.keyboard.press('End');
  await expect(left).toContainText('90%');
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]?.cp).toEqual([90, 0, 0, 0]);
  const opaque = () => target.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const columns = (from: number, to: number) => {
      let count = 0;
      for (let y = 0; y < canvas.height; y++) {
        for (let x = Math.floor(from * canvas.width); x < Math.floor(to * canvas.width); x++) {
          if (data[(y * canvas.width + x) * 4 + 3]) count++;
        }
      }
      return count;
    };
    return { cut: columns(0, 0.85), kept: columns(0.92, 1) };
  });
  await expect.poll(async() => (await opaque()).cut).toBe(0);
  expect((await opaque()).kept).toBeGreaterThan(0);
  // 裁掉的区域不再响应点击
  const box = (await target.boundingBox())!;
  const hits = (x: number) => page.evaluate(([px, py]) => Boolean(document.elementFromPoint(px, py)?.closest('.move-target')),
    [box.x + box.width * x, box.y + box.height / 2]);
  expect(await hits(0.3)).toBe(false);
  expect(await hits(0.95)).toBe(true);
});

test('a zero-saturation filter turns the preview grey and is saved', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const target = page.locator('.move-target[data-kind="video"]');
  await target.click();
  // 统计 RGB 三个分量不同的不透明像素
  const colorful = () => target.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    let count = 0;
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] && Math.max(Math.abs(data[i] - data[i + 1]), Math.abs(data[i + 1] - data[i + 2])) > 2) count++;
    }
    return count;
  });
  await expect.poll(colorful).toBeGreaterThan(0);
  await page.getByRole('button', { name: '滤镜' }).click();
  const saturation = page.locator('.formItem', { hasText: /^饱和度/ });
  await saturation.getByRole('slider').focus();
  await page.keyboard.press('Home');
  await expect(saturation).toContainText('0%');
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]?.ad).toEqual([100, 100, 0, 0]);
  await expect.poll(colorful).toBe(0);
});

test('a circle mask hides the corners of the preview and is saved', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const target = page.locator('.move-target[data-kind="video"]');
  await target.click();
  await page.getByRole('button', { name: '蒙版' }).click();
  await page.locator('.formItem:visible', { hasText: /^形状/ }).getByRole('combobox')
    .click();
  await page.getByRole('option', { name: '圆形' }).click();
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]?.mk).toEqual(['ellipse', 60, 0]);
  // 统计角落和中心区域的不透明像素
  const opaque = () => target.locator('canvas').evaluate((canvas: HTMLCanvasElement) => {
    const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height);
    const count = (x0: number, y0: number) => {
      let n = 0;
      for (let y = Math.floor(y0 * canvas.height); y < Math.floor((y0 + 0.1) * canvas.height); y++) {
        for (let x = Math.floor(x0 * canvas.width); x < Math.floor((x0 + 0.1) * canvas.width); x++) {
          if (data[(y * canvas.width + x) * 4 + 3]) n++;
        }
      }
      return n;
    };
    return { corner: count(0, 0), center: count(0.45, 0.45) };
  });
  await expect.poll(async() => (await opaque()).corner).toBe(0);
  expect((await opaque()).center).toBeGreaterThan(0);
  // 只有圆形内的画面响应点击
  const hits = () => target.evaluate((element: HTMLElement) => {
    const { left, top, width, height } = element.getBoundingClientRect();
    const at = (x: number, y: number) => element.contains(document.elementFromPoint(left + width * x, top + height * y));
    return { corner: at(0.02, 0.02), center: at(0.5, 0.5) };
  });
  await expect.poll(hits).toEqual({ corner: false, center: true });
  await page.locator('.formItem:visible', { hasText: /^反转/ }).getByRole('switch')
    .click();
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]?.mk).toEqual(['ellipse', 60, 1]);
  await expect.poll(async() => (await opaque()).center).toBe(0);
});

test('a dissolve transition keeps the previous clip on screen over the next one and is saved', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const video = page.locator('.tk-track-clip[data-type="video"]');
  const targets = page.locator('.move-target[data-kind="video"]');
  const seek = async(frame: number) => {
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press('Home');
    await Array.from({ length: frame }).reduce<Promise<void>>(done => done.then(() => page.keyboard.press('ArrowRight')), Promise.resolve());
  };
  await video.click({ position: { x: 12, y: 14 }});
  await seek(6);
  await page.keyboard.press('ControlOrMeta+b');
  await expect(video).toHaveCount(2);
  await seek(9);
  await expect(targets).toHaveCount(1);
  await video.nth(1).click({ position: { x: 12, y: 14 }});
  await page.getByRole('button', { name: '转场' }).click();
  await page.locator('.formItem:visible', { hasText: /^效果/ }).first()
    .getByRole('combobox')
    .click();
  await page.getByRole('option', { name: '叠化' }).click();
  await expect.poll(async() => videoClips(await readDraft(page))?.[1]?.tr).toEqual(['fade', 0.5]);
  await seek(9);
  await expect(targets).toHaveCount(2);
  // 退出中的前一个片段不拦截点击
  expect(await targets.evaluateAll(elements => elements.map(element => getComputedStyle(element).pointerEvents === 'none'))).toEqual([false, true]);
});

test('position and opacity keyframes animate the preview and are saved', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const target = page.locator('.move-target[data-kind="video"]');
  await target.click();
  await page.keyboard.press('Home');
  const count = page.getByTestId('keyframe-count');
  await page.getByRole('button', { name: '添加关键帧' }).click();
  await expect(count).toHaveText('1');
  const press = (key: string, times: number) => Array.from({ length: times })
    .reduce<Promise<void>>(done => done.then(() => page.keyboard.press(key)), Promise.resolve());
  await press('ArrowRight', 10);
  const x = page.locator('.formItem:visible', { hasText: /^x/ }).getByRole('spinbutton');
  await x.fill('100');
  await x.press('Enter');
  await page.locator('.formItem:visible', { hasText: /^不透明度/ }).getByRole('slider')
    .press('Home');
  await expect(count).toHaveText('2');
  await expect(page.getByRole('button', { name: '删除关键帧' })).toBeVisible();
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]?.kf).toEqual([[0, 0, 0, 100, 100], [10, 100, 0, 100, 0]]);
  expect(videoClips(await readDraft(page))?.[0]?.x).toBeUndefined();
  const left = async() => (await target.boundingBox())!.x;
  const end = await left();
  const opacity = () => target.locator('canvas').evaluate(canvas => Number(getComputedStyle(canvas).opacity));
  await expect.poll(opacity).toBe(0);
  await press('ArrowLeft', 5);
  await expect.poll(opacity).toBeCloseTo(0.5, 1);
  const middle = await left();
  await page.keyboard.press('Home');
  await expect.poll(left).toBeLessThan(middle);
  expect(middle).toBeLessThan(end);
  await expect(page.getByRole('button', { name: '删除关键帧' })).toBeVisible();
  await page.getByRole('button', { name: '删除关键帧' }).click();
  await expect(count).toHaveText('1');
});

test('exported MP4 keeps the position the video was dragged to', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const { before } = await dragVideo(page, 0);
  await page.mouse.move(before.x + before.width / 2, before.y + before.height / 2);
  await page.mouse.down();
  await page.mouse.move(before.x + before.width, before.y + before.height / 2, { steps: 8 });
  await page.mouse.up();
  const handle = page.locator('.cc-move .moveable-control.moveable-ne');
  const corner = await handle.boundingBox();
  const player = await page.locator('#player').boundingBox();
  if (!corner || !player) throw new Error('resize handle not rendered');
  expect(corner.x).toBeGreaterThan(player.x + player.width);
  // 拖出画布的元素其缩放控制点不被画布裁剪
  expect(await handle.evaluate((element, [x, y]) => document.elementFromPoint(x, y) === element,
    [corner.x + corner.width / 2, corner.y + corner.height / 2])).toBe(true);
  const name = 'dragged.mp4';
  await saveToOpfs(page, name);
  const columns = await page.evaluate(async filename => {
    const directory = await navigator.storage.getDirectory();
    const file = await (await directory.getFileHandle(filename)).getFile();
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    try {
      video.src = url;
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = reject;
      });
      video.currentTime = 0.2;
      await new Promise(resolve => { video.onseeked = resolve; });
      const canvas = document.createElement('canvas');
      canvas.width = 108;
      canvas.height = 192;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(video, 0, 0, 108, 192);
      const pixels = ctx.getImageData(0, 0, 108, 192).data;
      const bright = (from: number, to: number) => {
        let max = 0;
        for (let y = 0; y < 192; y++) {
          for (let x = from; x < to; x++) {
            const i = (y * 108 + x) * 4;
            max = Math.max(max, pixels[i], pixels[i + 1], pixels[i + 2]);
          }
        }
        return max;
      };
      return { left: bright(0, 40), right: bright(68, 108) };
    } finally {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    }
  }, name);
  expect(columns.left).toBeLessThan(30);
  expect(columns.right).toBeGreaterThan(50);
});

const videoClip = '.tk-track-clip[data-type="video"]';

function opfsEntries(page: Page, ...dirs: string[]) {
  return page.evaluate(async segments => {
    let dir = await navigator.storage.getDirectory();
    try {
      // eslint-disable-next-line no-await-in-loop -- 逐级打开目录
      for (const name of segments) dir = await dir.getDirectoryHandle(name);
    } catch {
      return [];
    }
    const names: string[] = [];
    for await (const name of (dir as any).keys()) names.push(name);
    return names.sort();
  }, dirs);
}

test('resource library persists imported media and reuses it after a reload', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  await openResources(page);
  await expect(page.locator('.media-card')).toHaveCount(1);
  await expect.poll(() => readDraft(page)).toContain('"v":2');

  await page.reload();
  await expect(page.locator(videoClip)).toHaveCount(1);
  await openResources(page);
  const card = page.locator('.media-card');
  await expect(card).toHaveCount(1);
  await expect(card.locator('img')).toBeVisible();
  await card.hover();
  await card.locator('.media-add').click();
  await expect(page.locator(videoClip)).toHaveCount(2);

  await addMedia(page);
  await expect(page.locator(videoClip)).toHaveCount(3);
  await expect(card).toHaveCount(1);
  await expect.poll(async() => JSON.parse(await readDraft(page) ?? '{}').lines
    ?.flatMap((line: { c: unknown[] }) => line.c).length).toBe(3);
  const saved = JSON.parse(await readDraft(page) ?? '{}');
  expect(saved.assets).toHaveLength(1);
  expect(await opfsEntries(page, 'flycut', 'assets')).toEqual([saved.assets[0].id]);
});

test('resources without a cached poster get a first-frame or thumbnail poster again', async({ page }) => {
  await page.goto('/');
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 48;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Canvas 2D context unavailable');
    ctx.fillStyle = '#ff735c';
    ctx.fillRect(0, 0, 64, 48);
    return canvas.toDataURL('image/png').split(',')[1];
  });
  await openResources(page);
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('导入资源', { exact: true }).click();
  await (await chooser).setFiles([
    { name: 'sample.mp4', mimeType: 'video/mp4', buffer: readFileSync(path.resolve('e2e/fixtures/sample.mp4')) },
    { name: 'thumb.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64') }
  ]);
  const cards = page.locator('.media-card');
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.media-loading')).toHaveCount(0);
  await expect(cards.locator('img')).toHaveCount(2);

  // 模拟旧版本导入、没有封面缓存的素材
  const removePosters = () => page.evaluate(async() => {
    const assets = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('flycut')).getDirectoryHandle('assets');
    const removed: string[] = [];
    for await (const [id, handle] of (assets as any).entries()) {
      await (handle as FileSystemDirectoryHandle).removeEntry('poster.jpg');
      removed.push(id);
    }
    return removed;
  });
  expect(await removePosters()).toHaveLength(2);
  await page.reload();
  await openResources(page);
  await expect(cards).toHaveCount(2);
  await expect(page.locator('.media-card[data-kind="video"] img')).toBeVisible();
  await expect(page.locator('.media-card[data-kind="image"] img')).toBeVisible();
  const posterSizes = await page.evaluate(async() => {
    const assets = await (await (await navigator.storage.getDirectory()).getDirectoryHandle('flycut')).getDirectoryHandle('assets');
    const sizes: number[] = [];
    for await (const handle of (assets as any).values()) {
      sizes.push((await (await (handle as FileSystemDirectoryHandle).getFileHandle('poster.jpg')).getFile()).size);
    }
    return sizes;
  });
  expect(posterSizes).toHaveLength(2);
  posterSizes.forEach(size => expect(size).toBeGreaterThan(0));
});

test('a legacy localStorage draft and root-level OPFS media migrate into a project', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  await expect.poll(() => readDraft(page)).toContain('"v":2');
  const { id, n: name, f: format, d: duration, w: width, h: height } = JSON.parse(await readDraft(page) ?? '{}').assets[0];
  const legacy = {
    version: 1,
    trackScale: 30,
    playhead: 0,
    lines: [{
      type: 'video',
      main: true,
      tracks: [{
        type: 'video', start: 0, end: 30, frameCount: 30,
        source: { id, name, format, duration, width, height },
        trim: { offsetL: 0, offsetR: 0 },
        placement: { centerX: 0, centerY: 0, scale: 100, width: 200, height: 120 }
      }]
    }]
  };
  await page.evaluate(async({ asset, key, draft }) => {
    const root = await navigator.storage.getDirectory();
    const file = await (await (await (await (await root.getDirectoryHandle('flycut')).getDirectoryHandle('assets'))
      .getDirectoryHandle(asset)).getFileHandle('data')).getFile();
    const writable = await (await root.getFileHandle(asset, { create: true })).createWritable();
    await writable.write(await file.arrayBuffer());
    await writable.close();
    await root.removeEntry('flycut', { recursive: true });
    localStorage.clear();
    localStorage.setItem(key, draft);
  }, { asset: id, key: draftKey, draft: JSON.stringify(legacy) });

  await page.reload();
  await expect(page.locator(videoClip)).toHaveCount(1);
  await expect.poll(() => readDraft(page)).toContain('"v":2');
  expect(await page.evaluate(key => localStorage.getItem(key), draftKey)).toBeNull();
  expect(await opfsEntries(page)).toEqual(['flycut']);
  expect(await opfsEntries(page, 'flycut', 'assets', id)).toEqual(expect.arrayContaining(['data', 'meta.json']));
  expect(JSON.parse(await readDraft(page) ?? '{}').scale).toBe(30);
});

test('a .flycut package restores the project and its media in a fresh browser', async({ page, browser, baseURL }, testInfo) => {
  await addMedia(page);
  await expectImported(page);
  await addText(page, 'Packed caption');
  await expect.poll(() => readDraft(page)).toContain('Packed caption');
  await page.locator('.project-menu').click();
  const download = page.waitForEvent('download');
  await page.getByText('导出工程（.flycut）').click();
  const file = testInfo.outputPath('project.flycut');
  await (await download).saveAs(file);

  const fresh = await browser.newContext({ baseURL });
  try {
    const other = await fresh.newPage();
    await openEditor(other);
    await expect(other.locator('.tk-track-clip')).toHaveCount(0);
    await other.locator('.project-menu').click();
    const chooser = other.waitForEvent('filechooser');
    await other.getByText('导入工程（.flycut）').click();
    await (await chooser).setFiles(file);
    await expect(other.locator(videoClip)).toHaveCount(1);
    await expect(other.locator(textClip)).toHaveCount(1);
    await expect(other.locator('.project-name')).toHaveText('未命名工程');
    await openResources(other);
    await expect(other.locator('.media-card')).toHaveCount(1);
    await expect.poll(() => readDraft(other)).toContain('Packed caption');
  } finally {
    await fresh.close();
  }
});

test('projects can be created and switched, and cleanup keeps assets used by any project', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  await expect.poll(() => readDraft(page)).toContain('"v":2');
  await page.locator('.project-menu').click();
  await page.getByText('新建工程').click();
  await expect(page.locator('.tk-track-clip')).toHaveCount(0);

  await openResources(page);
  await page.getByText('清理未使用素材').click();
  await expect(page.getByText('没有未使用的素材')).toBeVisible();

  await page.locator('.project-menu').click();
  await page.getByText('删除当前工程').click();
  await page.getByRole('button', { name: '删除' }).click();
  await expect(page.locator(videoClip)).toHaveCount(1);
  await removeClip(page, videoClip);
  await expect(page.locator(videoClip)).toHaveCount(0);
  await expect.poll(async() => JSON.parse(await readDraft(page) ?? '{}').assets?.length).toBe(0);
  // 撤销记录仍引用素材，不能清理
  await openResources(page);
  await page.getByText('清理未使用素材').click();
  await expect(page.getByText('没有未使用的素材')).toBeVisible();

  await page.reload();
  await openResources(page);
  await page.getByText('清理未使用素材').click();
  await page.getByRole('button', { name: '删除' }).click();
  await expect(page.locator('.media-card')).toHaveCount(0);
  expect(await opfsEntries(page, 'flycut', 'assets')).toEqual([]);
});

async function exportedBrightness(page: Page, filename: string, times: number[]) {
  return page.evaluate(async([name, seconds]) => {
    const directory = await navigator.storage.getDirectory();
    const file = await (await directory.getFileHandle(name as string)).getFile();
    const url = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.muted = true;
    try {
      video.src = url;
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = reject;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 108;
      canvas.height = 192;
      const ctx = canvas.getContext('2d')!;
      const result: number[] = [];
      for (const time of seconds as number[]) {
        video.currentTime = time;
        // eslint-disable-next-line no-await-in-loop
        await new Promise(resolve => { video.onseeked = resolve; });
        ctx.drawImage(video, 0, 0, 108, 192);
        const pixels = ctx.getImageData(0, 0, 108, 192).data;
        let max = 0;
        for (let i = 0; i < pixels.length; i += 4) max = Math.max(max, pixels[i], pixels[i + 1], pixels[i + 2]);
        result.push(max);
      }
      return result;
    } finally {
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(url);
    }
  }, [filename, times] as const);
}

test('a fade-in animation shows in the DOM preview, persists and is drawn into the exported MP4', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  await page.locator('.tk-track-clip[data-type="video"]').click({ position: { x: 12, y: 14 }});
  await page.getByRole('tab', { name: '动画' }).click();
  await page.locator('.attr-collapse-header', { hasText: '入场' }).click();
  const entrance = page.locator('.attr-collapse-item', { hasText: '入场' });
  await entrance.getByRole('combobox').first()
    .click();
  await page.getByRole('option', { name: '淡入' }).click();

  const picture = page.locator('.move-target[data-kind="video"] canvas');
  await expect(picture).toHaveCSS('opacity', '0');
  await page.locator('.tk-ruler-canvas').click({ position: { x: 27, y: 10 }});
  await expect.poll(async() => Number(await picture.evaluate(element => getComputedStyle(element).opacity)))
    .toBeGreaterThan(0);
  await expect.poll(async() => videoClips(await readDraft(page))?.[0]?.an).toEqual({ i: ['fade'] });

  const name = 'faded.mp4';
  await saveToOpfs(page, name);
  const [start, end] = await exportedBrightness(page, name, [0.01, 0.45]);
  expect(start).toBeLessThan(20);
  expect(end).toBeGreaterThan(50);
});

test('keyboard shortcuts seek, split, undo, delete and toggle playback', async({ page }) => {
  await addMedia(page);
  await expectImported(page);
  const video = page.locator('.tk-track-clip[data-type="video"]');
  const time = page.locator('#player').locator('../..')
    .locator('.text-blue-400');
  await video.click({ position: { x: 12, y: 14 }});
  await page.keyboard.press('Home');
  await expect(time).toHaveText('00:00:00:00');
  await page.keyboard.press('ArrowRight');
  await expect(time).toHaveText('00:00:00:01');
  const total = page.locator('#player').locator('../..')
    .locator('.text-blue-400 + span, .text-blue-400 ~ span')
.last();
  // 示例视频不到 1 秒，Shift+→ 跳 1 秒会停在结尾
  await page.keyboard.press('Shift+ArrowRight');
  await expect(time).toHaveText(await total.textContent() ?? '');
  await page.keyboard.press('Home');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowLeft');
  await expect(time).toHaveText('00:00:00:02');

  await page.keyboard.press('ControlOrMeta+b');
  await expect(video).toHaveCount(2);
  await page.keyboard.press('ControlOrMeta+z');
  await expect(video).toHaveCount(1);
  await page.keyboard.press('ControlOrMeta+Shift+z');
  await expect(video).toHaveCount(2);

  await page.keyboard.press('Space');
  await expect.poll(() => time.textContent()).not.toBe('00:00:00:02');
  await page.keyboard.press('Space');
  const paused = await time.textContent();
  await page.waitForTimeout(300);
  await expect(time).toHaveText(paused ?? '');

  await video.last().click({ position: { x: 12, y: 14 }});
  await page.keyboard.press('Delete');
  await expect(video).toHaveCount(1);
});
