/* eslint-disable camelcase -- 剪映草稿的字段名 */
import path from 'node:path';
import { test, expect } from '@playwright/test';
import { strFromU8, unzipSync } from 'fflate';

test('exports a JianYing draft with media, placement and text', async({ page }) => {
  await page.addInitScript(() => {
    const tools = new Map<string, { execute:(args: unknown) => Promise<{ content: { text: string }[] }> }>();
    (window as any).registeredTools = tools;
    (document as any).modelContext = { registerTool: (tool: any) => tools.set(tool.name, tool) };
  });
  await page.goto('/');
  await expect.poll(() => page.evaluate(() => (window as any).registeredTools.size)).toBeGreaterThan(0);
  const call = (name: string, args = {}) => page.evaluate(async({ tool, input }) => {
    const result = await (window as any).registeredTools.get(tool).execute(input);
    return JSON.parse(result.content[0].text);
  }, { tool: name, input: args });

  await page.locator('.tabsToggle').getByText('资源', { exact: true })
    .click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByText('导入资源', { exact: true }).click();
  await (await chooser).setFiles(path.resolve('e2e/fixtures/sample.mp4'));
  await expect(page.locator('.media-card[title="sample.mp4"]')).toHaveCount(1);
  await expect(page.locator('.media-loading')).toHaveCount(0);
  const [asset] = await call('list_assets');
  const video = await call('add_clip', { assetId: asset.id, start: 0 });
  await call('update_clip', { clipId: video.id, x: 45, muted: true, opacity: 80, adjust: { brightness: 150, hue: 10 }, mask: { shape: 'mirror', size: 40 }});
  // 第二个片段紧接在后面：带转场、裁剪、淡入和关键帧
  const second = await call('add_clip', { assetId: asset.id, start: video.end });
  await call('update_clip', {
    clipId: second.id, fadeIn: 0.2, crop: { left: 20 }, transition: { kind: 'fade', duration: 0.3 },
    keyframes: [{ time: 0, x: 0, opacity: 100 }, { time: 0.25, x: 90, opacity: 0 }]
  });
  const caption = await call('add_text', { content: '你好剪映', start: 0.5, duration: 1, y: 100, fill: 'black', stroke: 'rgb(255, 0, 0)' });
  // 剪映没有视频的模糊进入和循环动画；入场出场超出片段时长时，未导出的入场也参与按比例缩短
  await call('set_animation', { clipId: video.id, kind: 'in', preset: 'blur', duration: 0.4 });
  await call('set_animation', { clipId: video.id, kind: 'out', preset: 'left', duration: 0.3 });
  await call('set_animation', { clipId: video.id, kind: 'loop', preset: 'pulse' });
  // 入场和出场占满文字片段，剪映的循环动画无处可放
  await call('set_animation', { clipId: caption.id, kind: 'in', preset: 'typewriter', duration: 0.6 });
  await call('set_animation', { clipId: caption.id, kind: 'out', preset: 'fade', duration: 0.4 });
  await call('set_animation', { clipId: caption.id, kind: 'loop', preset: 'shake' });
  const looping = await call('add_text', { content: '循环', start: 2, duration: 1 });
  await call('set_animation', { clipId: looping.id, kind: 'loop', preset: 'shake' });

  await page.locator('.project-menu').click();
  await page.getByText('导出剪映草稿', { exact: true }).click();
  await page.locator('[data-slot="dialog-content"] input').fill('C:/JianYing/Drafts');
  const download = page.waitForEvent('download');
  await page.locator('[data-slot="dialog-content"]').getByRole('button', { name: '导出' })
    .click();
  const file = await download;
  // 剪映视频没有循环动画，提示用户这个动画被省略了
  const warning = page.locator('[data-slot="dialog-content"]', { hasText: '部分效果未导出' });
  await expect(warning).toContainText('画面「模糊进入」');
  await expect(warning).toContainText('画面循环「呼吸」');
  await expect(warning).toContainText('画面「色相」');
  await expect(warning).toContainText('文字循环「摇摆」（入场和出场占满了片段）');
  const zip = unzipSync(new Uint8Array(Buffer.concat(await (await file.createReadStream()).toArray())));
  const folder = file.suggestedFilename().replace(/\.zip$/, '');
  const content = JSON.parse(strFromU8(zip[`${folder}/draft_content.json`]));
  const meta = JSON.parse(strFromU8(zip[`${folder}/draft_meta_info.json`]));

  expect(content.canvas_config).toEqual({ width: 1080, height: 1920, ratio: 'original' });
  expect(meta.draft_fold_path).toBe(`C:/JianYing/Drafts/${folder}`);
  const [material] = content.materials.videos;
  expect(material.type).toBe('video');
  expect(material.path).toMatch(new RegExp(`^C:/JianYing/Drafts/${folder}/materials/`));
  const mediaPath = material.path.replace('C:/JianYing/Drafts/', '');
  expect(zip[mediaPath].length).toBeGreaterThan(1000);

  const videoTrack = content.tracks.find((track: any) => track.type === 'video');
  const [segment] = videoTrack.segments;
  expect(segment.material_id).toBe(material.id);
  expect(segment.target_timerange.start).toBe(0);
  expect(Math.abs(segment.target_timerange.duration - video.end * 1e6)).toBeLessThan(1e5);
  expect(segment.volume).toBe(0);
  expect(segment.clip.transform.x).toBeCloseTo(45 / 90, 3);
  expect(content.materials.speeds.map((speed: any) => speed.id)).toContain(segment.extra_material_refs[0]);

  expect(segment.clip.alpha).toBe(0.8);
  const refsOf = (item: any, list: any[]) => list.filter((entry: any) => item.extra_material_refs.includes(entry.id));
  expect(segment.common_keyframes.map((list: any) => [list.property_type, list.keyframe_list[0].values[0]])).toEqual([['KFTypeBrightness', 0.5]]);
  const [mask] = refsOf(segment, content.materials.masks);
  expect(mask).toMatchObject({ name: '镜面', config: { height: 0.4, invert: false }});
  expect(refsOf(segment, content.materials.common_mask)).toHaveLength(1);
  expect(refsOf(segment, content.materials.transitions)).toMatchObject([{ name: '叠化', duration: 300000 }]);

  const next = videoTrack.segments[1];
  expect(refsOf(next, content.materials.audio_fades)).toMatchObject([{ fade_in_duration: 200000, fade_out_duration: 0 }]);
  const cropped = content.materials.videos.find((item: any) => item.id === next.material_id);
  expect(cropped.id).not.toBe(material.id);
  expect(cropped.crop).toMatchObject({ upper_left_x: 0.2, upper_right_x: 1, lower_left_x: 0.2 });
  const keyframesOf = (type: string) => next.common_keyframes.find((list: any) => list.property_type === type).keyframe_list
    .map(({ time_offset, values }: any) => [time_offset, values[0]]);
  // 片段结尾补一个关键帧，保持和 flycut 一样的结束姿态
  expect(keyframesOf('KFTypeAlpha')).toEqual([[0, 1], [250000, 0], [next.target_timerange.duration, 0]]);
  // 左边裁掉 20% 后留下部分的中心右移 10% 片段宽度
  const [[, startX], [, endX]] = keyframesOf('KFTypePositionX');
  expect(endX - startX).toBeCloseTo(90 / 90, 3);
  expect(startX).toBeGreaterThan(0);

  const textTrack = content.tracks.find((track: any) => track.type === 'text');
  const [textSegment] = textTrack.segments;
  expect(textSegment.target_timerange).toEqual({ start: 500000, duration: 1000000 });
  expect(textSegment.clip.transform.y).toBeCloseTo(-100 / 160, 3);

  const animationsOf = (item: any) => content.materials.material_animations
    .find((group: any) => item.extra_material_refs.includes(group.id))?.animations
    .map(({ type, name, start, duration }: any) => ({ type, name, start, duration }));
  const videoEnd = segment.target_timerange.duration;
  const outDuration = Math.round(300000 * Math.min(1, videoEnd / 700000));
  expect(animationsOf(segment)).toEqual([{ type: 'out', name: '向左滑动', start: videoEnd - outDuration, duration: outDuration }]);
  expect(animationsOf(textSegment)).toEqual([
    { type: 'in', name: '打字机 I', start: 0, duration: 600000 },
    { type: 'out', name: '渐隐', start: 600000, duration: 400000 }
  ]);
  expect(animationsOf(textTrack.segments[1])).toEqual([{ type: 'loop', name: '摇摆', start: 0, duration: 1000000 }]);
  const text = content.materials.texts.find((item: any) => item.id === textSegment.material_id);
  expect(JSON.parse(text.content).text).toBe('你好剪映');
  const [style] = JSON.parse(text.content).styles;
  expect(style.fill.content.solid.color).toEqual([0, 0, 0]);
  expect(style.strokes[0].content.solid.color).toEqual([1, 0, 0]);
  // 文字轨在 flycut 中位于视频之上，剪映中排在视频轨之后
  expect(content.tracks.indexOf(textTrack)).toBeGreaterThan(content.tracks.indexOf(videoTrack));
  expect(content.duration).toBe(Math.max(...content.tracks.flatMap((track: any) => track.segments.map((s: any) => s.target_timerange.start + s.target_timerange.duration))));
});
