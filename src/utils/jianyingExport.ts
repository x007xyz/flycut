import { toRaw } from 'vue';
import { outputSize } from '@/data/canvas';
import { t } from '@/lib/i18n';
import { usePlayerState } from '@/stores/playerState';
import { useProjectState } from '@/stores/projectState';
import { useTrackState } from '@/stores/trackState';

export const jianyingRootKey = 'flycut.jianyingRoot';

/** 把当前工程打包成剪映草稿 zip；draftRoot 是剪映的草稿位置，留空时导入后需手动重新链接素材 */
export async function buildCurrentJianyingDraft(draftRoot: string) {
  const trackState = useTrackState();
  const player = usePlayerState();
  const name = useProjectState().current?.name ?? t('工程');
  const lines = toRaw(trackState.trackList).map(line => ({ list: toRaw(line.list).map(track => toRaw(track)) }));
  const { buildJianyingDraft, safeName } = await import('@/jianying');
  const result = await buildJianyingDraft(lines, {
    name,
    draftRoot,
    player: { width: player.playerWidth, height: player.playerHeight },
    canvas: outputSize({ width: player.playerWidth, height: player.playerHeight }),
    background: toRaw(player.canvasBackground)
  });
  return { ...result, fileName: `${safeName(name)}.zip` };
}
