/* global DecompressionStream */
import { test, expect } from '@playwright/test';
import path from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { WebSocketServer } from 'ws';
import { strFromU8, strToU8, unzipSync, zipSync } from 'fflate';

const fixture = path.resolve('e2e/fixtures/sample.mp4');
const port = '4011';
const pairingCode = 'TESTCODE42';

async function startServer() {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve('mcp/index.mjs')],
    env: { ...process.env, FLYCUT_MCP_PORT: port, FLYCUT_MCP_CODE: pairingCode } as Record<string, string>,
    stderr: 'pipe'
  });
  const client = new Client({ name: 'flycut-e2e', version: '1.0.0' });
  await client.connect(transport);
  const call = async(name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args }, undefined, { timeout: 120000 });
    const [{ text }] = result.content as { text: string }[];
    if (result.isError) throw new Error(text);
    return JSON.parse(text);
  };
  return { client, call };
}

test('the local MCP server edits the project open in the browser', async({ page }) => {
  const { client, call } = await startServer();
  try {
    const { tools } = await client.listTools();
    expect(tools.map(({ name }) => name)).toEqual(expect.arrayContaining(['get_timeline', 'add_text', 'import_file', 'export_video']));
    await expect(call('get_timeline')).rejects.toThrow('No FlyCut editor is connected');

    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');

    const asset = await call('import_file', { path: fixture });
    expect(asset).toMatchObject({ kind: 'video', name: 'sample.mp4' });
    expect(await call('list_assets')).toEqual([expect.objectContaining({ id: asset.id })]);
    // 导入只进素材列表，不直接放到时间轴
    await expect(page.locator('.tk-track-clip')).toHaveCount(0);
    const video = await call('add_clip', { assetId: asset.id, start: 0 });
    await expect(page.locator('.tk-track-clip[data-type="video"]')).toHaveCount(1);

    const text = await call('add_text', { content: 'Hello MCP', start: 0.5, duration: 1, x: 10 });
    expect(text).toMatchObject({ type: 'text', start: 0.5, end: 1.5, content: 'Hello MCP', x: 10 });
    await expect(page.locator('.tk-track-clip[data-type="text"]')).toHaveCount(1);
    expect(await call('update_clip', { clipId: text.id, y: -40, fontSize: 40 })).toMatchObject({ y: -40, fontSize: 40 });
    await expect(call('update_clip', { clipId: video.id, fontSize: 40 })).rejects.toThrow('apply to text clips');
    expect(await call('update_clip', { clipId: video.id, volume: 50, fadeIn: 0.2 })).toMatchObject({ volume: 50, fadeIn: 0.2, fadeOut: 0 });
    const normal = await call('update_clip', { clipId: video.id, speed: 2 });
    expect(normal).toMatchObject({ speed: 2, start: 0, trimStart: 0, trimEnd: 0 });
    expect((await call('update_clip', { clipId: video.id, speed: 1 })).end).toBeCloseTo(normal.end * 2, 1);
    await expect(call('update_clip', { clipId: text.id, volume: 50 })).rejects.toThrow('apply to video and audio clips');
    expect(await call('update_clip', { clipId: video.id, crop: { left: 20, bottom: 10 }})).toMatchObject({ crop: { left: 20, top: 0, right: 0, bottom: 10 }});
    await expect(call('update_clip', { clipId: text.id, crop: { left: 20 }})).rejects.toThrow('crop applies to video and image clips');
    expect(await call('update_clip', { clipId: video.id, adjust: { saturation: 0 }})).toMatchObject({ adjust: { brightness: 100, contrast: 100, saturation: 0, hue: 0 }});
    expect(await call('update_clip', { clipId: text.id, adjust: { hue: 10 }, bold: true, align: 'center' })).toMatchObject({ adjust: { hue: 10 }, bold: true, italic: false, align: 'center' });
    expect(await call('update_clip', { clipId: video.id, transition: { kind: 'wipe' }})).toMatchObject({ transition: { kind: 'wipe', duration: 0.5 }});
    await expect(call('update_clip', { clipId: video.id, transition: { kind: 'twirl' }})).rejects.toThrow('arguments.transition.kind must be one of');
    expect(await call('set_canvas', { background: { kind: 'color', color: '#224466' }})).toMatchObject({ ratio: '9:16', background: { kind: 'color', color: '#224466' }});
    await expect(page.locator('#player')).toHaveCSS('background-color', 'rgb(34, 68, 102)');
    await expect(call('set_canvas', { background: { kind: 'color', color: 'red' }})).rejects.toThrow('arguments.background.color');
    expect(await call('set_canvas', { background: { kind: 'blur' }})).toMatchObject({ background: { kind: 'blur' }});
    await expect(page.getByTestId('canvas-backdrop')).toBeVisible();
    expect((await call('get_timeline')).canvas.background).toEqual({ kind: 'blur' });
    const marker = await call('add_marker', { time: 1, label: 'Beat' });
    expect(marker).toMatchObject({ time: 1, label: 'Beat' });
    await expect(page.locator('.tk-timeline-main .flycut-marker')).toHaveCount(1);
    expect(await call('update_marker', { markerId: marker.id, time: 0.5 })).toMatchObject({ id: marker.id, time: 0.5, label: 'Beat' });
    expect((await call('get_timeline')).markers).toEqual([{ id: marker.id, time: 0.5, label: 'Beat' }]);
    // 单击跳到标记后播放头停在旗子上，双击仍能打开重命名
    await page.locator('.flycut-marker').click();
    await page.locator('.flycut-marker').dblclick();
    await page.locator('[data-slot="dialog-content"] input').fill('Drop');
    await page.locator('[data-slot="dialog-content"]').getByRole('button', { name: '确定' })
.click();
    await expect(page.locator('.flycut-marker-label')).toHaveText('Drop');
    await page.locator('.flycut-marker').click({ button: 'right' });
    await expect(page.locator('.flycut-marker')).toHaveCount(0);
    await expect(call('remove_marker', { markerId: marker.id })).rejects.toThrow('No marker');
    expect(await call('update_clip', { clipId: video.id, mask: { shape: 'heart', invert: true }})).toMatchObject({ mask: { shape: 'heart', size: 60, invert: true }});
    expect(await call('update_clip', { clipId: text.id, mask: { shape: 'rect' }})).toMatchObject({ mask: { shape: 'rect', size: 60, invert: false }});
    await expect(call('update_clip', { clipId: video.id, bold: true })).rejects.toThrow('apply to text clips');
    const keyed = await call('update_clip', { clipId: video.id, opacity: 80, keyframes: [{ time: 0, x: 0 }, { time: 0.5, x: 120, opacity: 20 }] });
    expect(keyed).toMatchObject({ opacity: 80, keyframes: [{ time: 0, x: 0, opacity: 80 }, { time: 0.5, x: 120, opacity: 20 }] });
    expect(await call('update_clip', { clipId: text.id, opacity: 50, keyframes: [{ time: 0 }, { time: 0.5, opacity: 20 }] }))
      .toMatchObject({ opacity: 50, keyframes: [{ time: 0, opacity: 50 }, { time: 0.5, opacity: 20 }] });
    const fast = await call('update_clip', { clipId: video.id, speed: 2, keyframes: [{ time: -0.1 }, { time: 0.01 }, { time: 0.02 }] });
    expect((await call('update_clip', { clipId: video.id, keyframes: fast.keyframes })).keyframes).toEqual(fast.keyframes);
    await call('update_clip', { clipId: video.id, speed: 1 });
    expect(await call('update_clip', { clipId: video.id, keyframes: [] })).not.toHaveProperty('keyframes');
    await expect(call('update_clip', { clipId: text.id, bogus: 1 })).rejects.toThrow('arguments.bogus is not allowed');
    expect(await call('set_animation', { clipId: text.id, kind: 'in', preset: 'typewriter', duration: 0.4 }))
      .toMatchObject({ animations: { in: { preset: 'typewriter', duration: 0.4 }}});
    await expect(call('set_animation', { clipId: video.id, kind: 'in', preset: 'typewriter' })).rejects.toThrow('typewriter applies to text clips');
    await expect(call('set_animation', { clipId: video.id, kind: 'loop', preset: 'fade' })).rejects.toThrow('not a loop animation preset');
    await expect(call('set_animation', { clipId: video.id, kind: 'in', preset: 'wobble' })).rejects.toThrow('arguments.preset must be one of');

    // 在片段中间的整帧处分割
    const middle = Math.round(Math.round(video.end * 15) / 30 * 1000) / 1000;
    const [head, tail] = await call('split_clip', { clipId: video.id, time: middle });
    expect(head).toMatchObject({ start: 0, end: middle });
    expect(tail).toMatchObject({ start: middle, end: video.end, trimStart: middle });
    await expect(page.locator('.tk-track-clip[data-type="video"]')).toHaveCount(2);
    const trimmed = await call('trim_clip', { clipId: tail.id, trimEnd: 0.1 });
    expect(trimmed).toMatchObject({ start: middle, trimStart: middle, trimEnd: 0.1 });
    expect(trimmed.end).toBeCloseTo(video.end - 0.1, 2);
    await expect(call('trim_clip', { clipId: tail.id, trimStart: video.end })).rejects.toThrow('Trim leaves nothing');

    // 连续两次修改各自一条撤销记录
    await call('update_clip', { clipId: text.id, x: 20 });
    await call('update_clip', { clipId: text.id, x: 30 });
    expect((await call('undo')).clips.find(({ id }: { id: string }) => id === text.id)).toMatchObject({ x: 20 });

    await call('delete_clips', { clipIds: [text.id] });
    await expect(page.locator('.tk-track-clip[data-type="text"]')).toHaveCount(0);
    const restored = await call('undo');
    expect(restored.clips.filter(({ type }: { type: string }) => type === 'text')).toHaveLength(1);
    await expect(page.locator('.tk-track-clip[data-type="text"]')).toHaveCount(1);

    await expect.poll(() => page.evaluate(async() => {
      // 自动保存是异步的，文件还没写入时返回空字符串继续轮询
      try {
        const root = await navigator.storage.getDirectory();
        const id = localStorage.getItem('flycut.currentProject') ?? '';
        const dir = await (await (await root.getDirectoryHandle('flycut')).getDirectoryHandle('projects')).getDirectoryHandle(id);
        const file = await (await dir.getFileHandle('project.json.gz')).getFile();
        return await new Response(file.stream().pipeThrough(new DecompressionStream('gzip'))).text();
      } catch {
        return '';
      }
    })).toContain('Hello MCP');

    const download = page.waitForEvent('download');
    const exported = await call('export_video', { fileName: 'from-mcp.mp4' });
    expect((await download).suggestedFilename()).toBe('from-mcp.mp4');
    expect(exported.size).toBeGreaterThan(1000);
    expect(exported.duration).toBe((await call('get_timeline')).duration);
  } finally {
    await client.close();
  }
});

test('MCP moves and copies clips, switches projects and exports JianYing drafts', async({ page }) => {
  const { client, call } = await startServer();
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    const asset = await call('import_file', { path: fixture });
    await call('add_clip', { assetId: asset.id, start: 0 });
    const caption = await call('add_text', { content: 'Copy me', start: 0.5, duration: 1 });
    const [copy] = await call('copy_clips', { clipIds: [caption.id] });
    expect(copy).toMatchObject({ type: 'text', start: caption.end, content: caption.content, line: caption.line });
    await expect(page.locator('.tk-track-clip[data-type="text"]')).toHaveCount(2);
    const moved = await call('move_clip', { clipId: copy.id, newLine: true, start: caption.start });
    expect(moved).toMatchObject({ start: caption.start, line: caption.line });
    const timeline = await call('get_timeline');
    expect(timeline.clips.find(({ id }: { id: string }) => id === caption.id).line).toBe(caption.line + 1);
    await expect(call('move_clip', { clipId: copy.id, line: caption.line + 1 })).rejects.toThrow('overlap');
    await expect(call('move_clip', { clipId: copy.id, line: timeline.clips.find(({ type }: { type: string }) => type === 'video').line })).rejects.toThrow('holds video clips');
    expect(await call('move_clip', { clipId: copy.id, line: caption.line + 1, start: caption.end + 1 })).toMatchObject({ line: caption.line, start: caption.end + 1 });

    const draft = page.waitForEvent('download');
    const jianying = await call('export_jianying', { draftRoot: 'C:/JianYing/Drafts' });
    expect((await draft).suggestedFilename()).toBe(jianying.fileName);
    expect(jianying).toMatchObject({ draftRoot: 'C:/JianYing/Drafts' });
    expect(jianying.size).toBeGreaterThan(1000);

    const saved = await call('save_project', { name: 'MCP 工程' });
    expect(saved.name).toBe('MCP 工程');
    const created = await call('create_project', { name: '第二个工程' });
    expect(created).toMatchObject({ reloading: true, project: { name: '第二个工程' }});
    await expect.poll(() => call('get_timeline').then(({ clips }) => clips.length, () => -1), { timeout: 20000 }).toBe(0);
    const { currentId, projects } = await call('list_projects');
    expect(currentId).toBe(created.project.id);
    expect(projects.map(({ name }: { name: string }) => name)).toEqual(expect.arrayContaining(['MCP 工程', '第二个工程']));
    await call('open_project', { projectId: saved.id });
    await expect.poll(() => call('list_projects').then(({ currentId: id }) => id, () => ''), { timeout: 20000 }).toBe(saved.id);
    expect((await call('get_timeline')).clips.length).toBe(timeline.clips.length);
    await expect(call('open_project', { projectId: 'missing' })).rejects.toThrow('No project');
  } finally {
    await client.close();
  }
});

test('MCP and the canvas menu set an image as the canvas background', async({ page }) => {
  const { client, call } = await startServer();
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 32;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      ctx.fillStyle = '#ff0000';
      ctx.fillRect(0, 0, 64, 32);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    const image = await call('import_asset', { data: png, name: 'red.png', mimeType: 'image/png' });
    await expect(call('set_canvas', { background: { kind: 'image', assetId: 'missing' }})).rejects.toThrow('No image asset');
    expect(await call('set_canvas', { background: { kind: 'image', assetId: image.id }})).toMatchObject({ background: { kind: 'image', assetId: image.id, name: 'red.png' }});
    const backdrop = page.getByTestId('canvas-backdrop');
    await expect(backdrop).toBeVisible();
    await expect.poll(() => backdrop.evaluate(canvas => Array.from((canvas as HTMLCanvasElement).getContext('2d')?.getImageData(2, 2, 1, 1).data ?? []))).toEqual([255, 0, 0, 255]);
    const sample = await call('import_file', { path: fixture });
    const clip = await call('add_clip', { assetId: sample.id, start: 0 });
    const download = page.waitForEvent('download');
    const { fileName } = await call('export_jianying', { draftRoot: '' });
    const file = await (await download).createReadStream();
    const zip = unzipSync(new Uint8Array(Buffer.concat(await file.toArray())));
    const folder = fileName.replace(/\.zip$/, '');
    const content = JSON.parse(strFromU8(zip[`${folder}/draft_content.json`]));
    const [material] = content.materials.canvases;
    // eslint-disable-next-line camelcase -- 剪映草稿的字段名
    expect(material).toMatchObject({ type: 'canvas_image', image_name: 'red.png' });
    expect(zip[`${folder}/${material.image}`]).toBeDefined();

    // 导出的 MP4 中缩小的视频四周露出红色背景图
    await call('update_clip', { clipId: clip.id, scale: 30 });
    const exported = page.waitForEvent('download');
    await call('export_video', { fileName: 'image-background.mp4' });
    const mp4 = Buffer.concat(await (await (await exported).createReadStream()).toArray()).toString('base64');
    const corner = await page.evaluate(async data => {
      const video = document.createElement('video');
      video.muted = true;
      video.src = `data:video/mp4;base64,${data}`;
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = reject;
      });
      video.currentTime = 0.2;
      await new Promise(resolve => { video.onseeked = resolve; });
      const canvas = document.createElement('canvas');
      canvas.width = 108;
      canvas.height = 192;
      const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
      ctx.drawImage(video, 0, 0, 108, 192);
      return Array.from(ctx.getImageData(4, 4, 1, 1).data);
    }, mp4);
    expect(corner[0]).toBeGreaterThan(200);
    expect(corner[1]).toBeLessThan(60);
    expect(corner[2]).toBeLessThan(60);

    await call('set_canvas', { background: { kind: 'blur' }});
    await page.getByRole('button', { name: /画布|Canvas/ }).click();
    await page.locator('.canvas-background-image').hover();
    await page.locator(`[data-asset-id="${image.id}"]`).click();
    await expect.poll(() => call('get_timeline').then(({ canvas }) => canvas.background)).toEqual({ kind: 'image', assetId: image.id, name: 'red.png' });
    await call('save_project', {});
    await page.reload();
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    await expect.poll(() => call('get_timeline').then(({ canvas }) => canvas.background.kind, () => '')).toBe('image');
    await expect(page.getByTestId('canvas-backdrop')).toBeVisible();
  } finally {
    await client.close();
  }
});

test('MCP reverses, freezes and curve-speeds video clips', async({ page }) => {
  const { client, call } = await startServer();
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    const sample = await call('import_file', { path: fixture });
    const clip = await call('add_clip', { assetId: sample.id, start: 0 });
    const length = clip.end - clip.start;
    expect(await call('update_clip', { clipId: clip.id, reversed: true })).toMatchObject({ reversed: true, speedCurve: 'none' });
    const curved = await call('update_clip', { clipId: clip.id, speedCurve: 'bullet' });
    expect(curved.speedCurve).toBe('bullet');
    expect(curved.end - curved.start).toBeCloseTo(length / 0.92, 1);
    await expect(call('update_clip', { clipId: clip.id, speedCurve: [{ x: 0, y: 1 }] })).rejects.toThrow('speedCurve must be');
    const freeze = await call('freeze_frame', { clipId: clip.id, time: 0.5, duration: 1 });
    expect(freeze).toMatchObject({ start: 0.5, end: 1.5, muted: true, reversed: false, speedCurve: 'none' });
    const { clips } = await call('get_timeline');
    expect(clips).toHaveLength(3);
    expect(clips[2].start).toBeCloseTo(1.5);
    expect(clips[2].end).toBeCloseTo(curved.end + 1, 1);
    expect(Array.isArray(clips[2].speedCurve)).toBe(true);

    const exported = page.waitForEvent('download');
    await call('export_video', { fileName: 'speed.mp4' });
    const mp4 = Buffer.concat(await (await (await exported).createReadStream()).toArray()).toString('base64');
    const duration = await page.evaluate(async data => {
      const video = document.createElement('video');
      video.muted = true;
      video.src = `data:video/mp4;base64,${data}`;
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = reject;
      });
      return video.duration;
    }, mp4);
    expect(duration).toBeCloseTo(curved.end + 1, 0);

    const download = page.waitForEvent('download');
    const { fileName, skipped } = await call('export_jianying', { draftRoot: '' });
    expect(skipped).toContain('画面「倒放」');
    const zip = unzipSync(new Uint8Array(Buffer.concat(await (await (await download).createReadStream()).toArray())));
    const content = JSON.parse(strFromU8(zip[`${fileName.replace(/\.zip$/, '')}/draft_content.json`]));
    const points = content.materials.speeds.filter(({ mode }: { mode: number }) => mode === 1)
      // eslint-disable-next-line camelcase -- 剪映草稿的字段名
      .map(({ curve_speed }: { curve_speed: { speed_points: unknown[] }}) => curve_speed.speed_points.length);
    expect(points.sort()).toEqual([2, 4]);

    await call('save_project', {});
    await page.reload();
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    await expect.poll(() => call('get_timeline').then(({ clips: restored }) => restored.map(({ reversed }: { reversed: boolean }) => reversed), () => [])).toEqual([true, false, true]);
  } finally {
    await client.close();
  }
});

/** 44.1kHz 单声道 16 位 WAV：底噪上每 0.5 秒一下鼓点 */
function clickTrack(seconds: number) {
  const rate = 44100;
  const samples = new Int16Array(rate * seconds);
  let seed = 1;
  for (let index = 0; index < samples.length; index++) {
    seed = (seed * 16807) % 2147483647;
    const time = index / rate;
    const phase = time % 0.5;
    const click = time >= 0.4 && phase < 0.05 ? Math.sin(2 * Math.PI * 440 * phase) * 0.8 * (1 - phase / 0.05) : 0;
    samples[index] = Math.round((click + (seed / 2147483647 - 0.5) * 0.01) * 32767);
  }
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + samples.byteLength, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(rate, 24);
  header.writeUInt32LE(rate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(samples.byteLength, 40);
  return Buffer.concat([header, Buffer.from(samples.buffer)]).toString('base64');
}

test('MCP detects beats and exports denoised audio', async({ page }) => {
  const { client, call } = await startServer();
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    const asset = await call('import_asset', { data: clickTrack(3), name: 'clicks.wav', mimeType: 'audio/wav' });
    const clip = await call('add_clip', { assetId: asset.id, start: 0 });
    expect(clip).toMatchObject({ type: 'audio', denoise: false });
    const { beats, markers } = await call('detect_beats', { clipId: clip.id });
    expect(beats).toHaveLength(5);
    beats.forEach((beat: number, index: number) => expect(Math.abs(beat - (index + 1) * 0.5)).toBeLessThan(0.07));
    expect(markers.map(({ time }: { time: number }) => time)).toEqual(beats);

    expect(await call('update_clip', { clipId: clip.id, denoise: true })).toMatchObject({ denoise: true });
    await call('add_text', { content: 'beats', start: 0, duration: 3 });
    const exported = page.waitForEvent('download');
    await call('export_video', { fileName: 'denoise.mp4' });
    const mp4 = Buffer.concat(await (await (await exported).createReadStream()).toArray()).toString('base64');
    const levels = await page.evaluate(async data => {
      const bytes = Uint8Array.from(atob(data), char => char.charCodeAt(0));
      const audio = await new AudioContext().decodeAudioData(bytes.buffer);
      const rms = (from: number, to: number) => {
        const samples = audio.getChannelData(0).subarray(Math.round(from * audio.sampleRate), Math.round(to * audio.sampleRate));
        return Math.sqrt(samples.reduce((sum, value) => sum + value * value, 0) / samples.length);
      };
      return { quiet: rms(0.7, 0.95), beat: rms(1, 1.03) };
    }, mp4);
    // 原始底噪 RMS 约 0.0029，降噪后停顿处应明显更低，鼓点保留
    expect(levels.quiet).toBeLessThan(0.001);
    expect(levels.beat).toBeGreaterThan(0.1);
  } finally {
    await client.close();
  }
});

test('MCP and the sticker panel add stickers and shapes', async({ page }) => {
  const { client, call } = await startServer();
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    const star = await call('add_sticker', { name: 'star', color: '#ff0000', outline: true, start: 0, duration: 1, x: 40 });
    expect(star).toMatchObject({ type: 'image', start: 0, end: 1, x: 40 });
    const fire = await call('add_sticker', { name: 'fire', start: 0, duration: 1 });
    expect(fire).toMatchObject({ type: 'image', start: 0, end: 1 });
    const heart = await call('add_sticker', { name: 'heart', start: 0, duration: 30 });
    expect(heart).toMatchObject({ start: 0, end: 30 });
    await call('undo');
    expect((await call('get_timeline')).clips.map(({ id }: { id: string }) => id)).not.toContain(heart.id);
    await expect(call('add_sticker', { name: 'unicorn' })).rejects.toThrow('Unknown sticker or shape');
    await expect(call('add_sticker', { name: 'rect', color: 'not-a-colour' })).rejects.toThrow('CSS colour');
    const assets = await call('list_assets');
    expect(assets.filter(({ kind }: { kind: string }) => kind === 'image')).toHaveLength(3);

    await page.locator('.tabsToggle > div', { hasText: '贴纸' }).click();
    await page.locator('.sticker-panel .sticker-smile').click();
    await expect.poll(() => call('get_timeline').then(({ clips }) => clips.length)).toBe(3);

    const exported = page.waitForEvent('download');
    await call('export_video', { fileName: 'stickers.mp4' });
    expect((await (await exported).createReadStream()).readable).toBe(true);

    const download = page.waitForEvent('download');
    const { fileName } = await call('export_jianying', { draftRoot: '' });
    const zip = unzipSync(new Uint8Array(Buffer.concat(await (await (await download).createReadStream()).toArray())));
    const content = JSON.parse(strFromU8(zip[`${fileName.replace(/\.zip$/, '')}/draft_content.json`]));
    expect(content.materials.videos.filter(({ type }: { type: string }) => type === 'photo')).toHaveLength(3);
  } finally {
    await client.close();
  }
});

const animatedSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
<style>@keyframes fade { from { opacity: 0 } to { opacity: 1 } } .fade { animation: fade 2s linear infinite }</style>
<rect width="20" height="100" fill="red"><animate attributeName="x" from="0" to="80" dur="2s" repeatCount="indefinite"/></rect>
<circle class="fade" cx="50" cy="50" r="20" fill="blue"/>
<image href="missing.png" width="1" height="1" onerror="window.svgScriptRan = true"/>
<script>window.svgScriptRan = true</script>
</svg>`;

function lottieJson() {
  const value = (k: unknown) => ({ a: 0, k });
  return {
    v: '5.7.4', fr: 30, ip: 0, op: 30, w: 100, h: 100, assets: [],
    layers: [{
      ddd: 0, ty: 4, ind: 1, ip: 0, op: 30, st: 0, sr: 1,
      ks: { o: value(100), r: value(0), a: value([0, 0, 0]), s: value([100, 100, 100]), p: { a: 1, k: [{ t: 0, s: [20, 50, 0], i: { x: [1], y: [1] }, o: { x: [0], y: [0] }}, { t: 30, s: [80, 50, 0] }] }},
      shapes: [{ ty: 'gr', it: [
        { ty: 'rc', d: 1, s: value([30, 100]), p: value([0, 0]), r: value(0) },
        { ty: 'fl', c: value([1, 0, 0, 1]), o: value(100), r: 1 },
        { ty: 'tr', p: value([0, 0]), a: value([0, 0]), s: value([100, 100]), r: value(0), o: value(100) }
      ] }]
    }]
  };
}

test('MCP imports Lottie, dotLottie and animated SVG as animated images', async({ page }) => {
  const { client, call } = await startServer();
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    const base64 = (data: string | Uint8Array) => Buffer.from(data).toString('base64');

    const svg = await call('import_asset', { data: base64(animatedSvg), name: 'pulse.svg', mimeType: 'image/svg+xml' });
    expect(svg).toMatchObject({ kind: 'image', name: 'pulse.png', width: 512, height: 512 });
    expect(svg.duration).toBeCloseTo(2, 1);
    expect(await page.evaluate(() => (window as any).svgScriptRan)).toBeUndefined();
    const still = await call('import_asset', { data: base64('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="lime"/></svg>'), name: 'still.svg', mimeType: 'image/svg+xml' });
    expect(still.kind).toBe('image');
    expect(still.name).not.toMatch(/\.png$/);
    const lottie = await call('import_asset', { data: base64(JSON.stringify(lottieJson())), name: 'slide.json', mimeType: 'application/json' });
    expect(lottie).toMatchObject({ kind: 'image', name: 'slide.png', width: 512, height: 512 });
    expect(lottie.duration).toBeCloseTo(1, 1);
    const dotLottie = zipSync({
      'manifest.json': strToU8(JSON.stringify({ version: '1', animations: [{ id: 'slide' }] })),
      'animations/slide.json': strToU8(JSON.stringify({ ...lottieJson(), op: 15 }))
    });
    const packed = await call('import_asset', { data: base64(dotLottie), name: 'packed.lottie', mimeType: '' });
    expect(packed).toMatchObject({ kind: 'image', name: 'packed.png' });
    expect(packed.duration).toBeCloseTo(0.5, 1);
    await expect(call('import_asset', { data: base64('{"hello":1}'), name: 'broken.json', mimeType: 'application/json' })).rejects.toThrow();

    const first = await call('add_clip', { assetId: svg.id, start: 0 });
    await call('update_clip', { clipId: first.id, duration: 2 });
    const second = await call('add_clip', { assetId: lottie.id, start: 2 });
    await call('update_clip', { clipId: second.id, duration: 1 });
    const download = page.waitForEvent('download');
    await call('export_video', { fileName: 'animated.mp4' });
    const mp4 = Buffer.concat(await (await (await download).createReadStream()).toArray()).toString('base64');
    const frames = await page.evaluate(async data => {
      const video = document.createElement('video');
      video.muted = true;
      video.src = `data:video/mp4;base64,${data}`;
      await new Promise((resolve, reject) => {
        video.onloadeddata = resolve;
        video.onerror = reject;
      });
      const canvas = document.createElement('canvas');
      canvas.width = 108;
      canvas.height = 192;
      const ctx = canvas.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;
      const grab = async(time: number) => {
        video.currentTime = time;
        await new Promise(resolve => { video.onseeked = resolve; });
        ctx.drawImage(video, 0, 0, 108, 192);
        // 方形素材铺满画布宽度，在画面中部；取左、中、右三个点
        return [[10, 96], [54, 96], [86, 96]].map(([x, y]) => Array.from(ctx.getImageData(x, y, 1, 1).data.slice(0, 3)));
      };
      return { svgStart: await grab(0.05), svgEnd: await grab(1.9), lottieStart: await grab(2.05), lottieEnd: await grab(2.95) };
    }, mp4);
    const red = ([r, g, b]: number[]) => r > 150 && g < 90 && b < 90;
    const blue = ([r, g, b]: number[]) => b > 150 && r < 90 && g < 90;
    // SMIL：红条从左移到右；CSS：蓝色圆淡入
    expect(red(frames.svgStart[0]) && !red(frames.svgStart[2]) && !blue(frames.svgStart[1])).toBe(true);
    expect(!red(frames.svgEnd[0]) && red(frames.svgEnd[2]) && blue(frames.svgEnd[1])).toBe(true);
    // Lottie：红色矩形从左移到右
    expect(red(frames.lottieStart[0]) && !red(frames.lottieStart[2])).toBe(true);
    expect(!red(frames.lottieEnd[0]) && red(frames.lottieEnd[2])).toBe(true);
  } finally {
    await client.close();
  }
});

test('the local MCP server only accepts an editor with the pairing code', async({ page }) => {
  const { client, call } = await startServer();
  try {
    expect(await call('get_pairing_code')).toEqual({ pairingCode });
    await page.addInitScript(mcpPort => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', 'WRONGCODE1');
    }, port);
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'unpaired');
    await expect(call('get_timeline')).rejects.toThrow('No FlyCut editor is connected');

    await page.locator('.ai-connect').click();
    await page.locator('input.mcp-pairing-code').fill(pairingCode.toLowerCase());
    await page.getByRole('button', { name: '配对' }).click();
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    expect(await call('get_timeline')).toMatchObject({ clips: [] });
  } finally {
    await client.close();
  }
});

test('the editor does not reveal the pairing code to a server that cannot prove it', async({ page }) => {
  const messages: string[] = [];
  const fake = new WebSocketServer({ host: '127.0.0.1', port: Number(port) });
  fake.on('connection', socket => {
    socket.on('message', raw => {
      messages.push(String(raw));
      socket.send(JSON.stringify({ type: 'challenge', nonce: 'ab'.repeat(16), proof: '00'.repeat(32) }));
    });
  });
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'unpaired');
    expect(messages).toHaveLength(1);
    expect(JSON.parse(messages[0])).toEqual({ type: 'hello', nonce: expect.stringMatching(/^[0-9a-f]{32}$/) });
    expect(messages.join()).not.toContain(pairingCode);
  } finally {
    await new Promise(resolve => {
      fake.close(resolve);
    });
  }
});

test('WebMCP registers the same commands when the browser provides document.modelContext', async({ page }) => {
  await page.addInitScript(() => {
    const tools = new Map<string, { execute:(args: unknown) => Promise<unknown> }>();
    (window as any).registeredTools = tools;
    (document as any).modelContext = {
      registerTool(tool: { name: string, execute:(args: unknown) => Promise<unknown> }, { signal }: { signal: AbortSignal }) {
        tools.set(tool.name, tool);
        signal.addEventListener('abort', () => tools.delete(tool.name));
      }
    };
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => [...(window as any).registeredTools.keys()])).toContain('add_text');
  const result = await page.evaluate(() => (window as any).registeredTools.get('add_text').execute({ content: 'From WebMCP' }));
  expect(JSON.parse(result.content[0].text)).toMatchObject({ type: 'text', content: 'From WebMCP' });
  await expect(page.locator('.tk-track-clip[data-type="text"]')).toHaveCount(1);

  await page.locator('.ai-connect').click();
  await page.locator('.webmcp-switch').click();
  await expect.poll(() => page.evaluate(() => (window as any).registeredTools.size)).toBe(0);
});

test('MCP exports WebM, GIF, audio and single frames', async({ page }) => {
  test.setTimeout(300000);
  const { client, call } = await startServer();
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    const asset = await call('import_file', { path: fixture });
    await call('add_clip', { assetId: asset.id, start: 0 });
    const { duration } = await call('get_timeline');

    const download = async(name: string, args: Record<string, unknown>) => {
      const pending = page.waitForEvent('download');
      const result = await call(name, args);
      const file = await pending;
      return { result, fileName: file.suggestedFilename(), bytes: Buffer.concat(await (await file.createReadStream()).toArray()) };
    };

    const webm = await download('export_video', { format: 'webm', fileName: 'clip' });
    expect(webm.fileName).toBe('clip.webm');
    expect(webm.bytes.subarray(0, 4).toString('hex')).toBe('1a45dfa3');
    const played = await page.evaluate(async data => {
      const video = document.createElement('video');
      video.muted = true;
      video.src = `data:video/webm;base64,${data}`;
      await new Promise((resolve, reject) => {
        video.onloadedmetadata = resolve;
        video.onerror = reject;
      });
      return { width: video.videoWidth, height: video.videoHeight };
    }, webm.bytes.toString('base64'));
    expect(played.width).toBeGreaterThan(0);

    const gif = await download('export_video', { format: 'gif' });
    expect(gif.fileName).toMatch(/\.gif$/);
    expect(gif.bytes.subarray(0, 6).toString()).toBe('GIF89a');
    // 逻辑屏幕宽度（小端）固定为 480
    expect(gif.bytes.readUInt16LE(6)).toBe(480);
    expect(gif.result.duration).toBe(Math.min(duration, 30));

    const wav = await download('export_video', { format: 'wav' });
    expect(wav.fileName).toMatch(/\.wav$/);
    expect(wav.bytes.subarray(0, 4).toString()).toBe('RIFF');
    expect(wav.bytes.subarray(8, 12).toString()).toBe('WAVE');

    const audio = await download('export_video', { format: 'audio' });
    if (audio.fileName.endsWith('.m4a')) expect(audio.bytes.subarray(4, 8).toString()).toBe('ftyp');
    else {
      expect(audio.fileName).toMatch(/\.ogg$/);
      expect(audio.bytes.subarray(0, 4).toString()).toBe('OggS');
    }
    const audioDuration = await page.evaluate(async data => {
      const buffer = await new AudioContext().decodeAudioData(Uint8Array.from(atob(data), char => char.charCodeAt(0)).buffer);
      return buffer.duration;
    }, audio.bytes.toString('base64'));
    expect(audioDuration).toBeCloseTo(duration, 0);

    const png = await download('export_frame', { time: 0.2 });
    expect(png.fileName).toMatch(/-frame\.png$/);
    expect(png.bytes.subarray(1, 4).toString()).toBe('PNG');
    expect(png.result).toMatchObject({ format: 'png', time: 0.2 });
    // 按画布原分辨率输出
    expect([png.bytes.readUInt32BE(16), png.bytes.readUInt32BE(20)]).toEqual([png.result.width, png.result.height]);
    const jpeg = await download('export_frame', { format: 'jpeg', fileName: 'still' });
    expect(jpeg.fileName).toBe('still.jpg');
    expect(jpeg.bytes.subarray(0, 2).toString('hex')).toBe('ffd8');
    // 播放头停在时间轴末尾时导出最后一帧
    expect((await call('export_frame', { time: duration })).time).toBeCloseTo(duration - 1 / 30, 3);
    await expect(call('export_frame', { time: duration + 5 })).rejects.toThrow('time must be between');
  } finally {
    await client.close();
  }
});

test('deleting the timeline tail moves the playhead back to the new end', async({ page }) => {
  const { client, call } = await startServer();
  try {
    await page.addInitScript(({ mcpPort, code }) => {
      localStorage.setItem('flycut.mcpBridge', '1');
      localStorage.setItem('flycut.mcpPort', mcpPort);
      localStorage.setItem('flycut.mcpCode', code);
    }, { mcpPort: port, code: pairingCode });
    await page.goto('/');
    await expect(page.locator('.ai-status')).toHaveAttribute('data-status', 'connected');
    const asset = await call('import_file', { path: fixture });
    const first = await call('add_clip', { assetId: asset.id, start: 0 });
    const second = await call('add_clip', { assetId: asset.id, start: first.end });
    const { duration } = await call('get_timeline');
    await call('set_playhead', { time: duration });
    await call('delete_clips', { clipIds: [second.id] });
    const shortened = await call('get_timeline');
    expect(shortened.duration).toBeLessThan(duration);
    expect(shortened.playhead).toBe(shortened.duration);
    await call('undo');
    // 时间轴变长时播放头保持不动
    expect((await call('get_timeline')).playhead).toBe(shortened.duration);
  } finally {
    await client.close();
  }
});
