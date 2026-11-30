import { describe, it, expect } from 'vitest';
import { checkTrackItemOverlap } from '../trackUtils'; // 替换为你的模块路径
import type { BaseTractItem } from '@/class/Base';

const item = (id: string, start: number, end: number) => ({ id, start, end }) as BaseTractItem;

describe('checkTrackItemOverlap', () => {
    it('should return no overlap when there are no track items', () => {
        const trackList: BaseTractItem[] = [];
        const checkItem: BaseTractItem = item('1', 10, 20);
        
        const result = checkTrackItemOverlap(trackList, checkItem);
        
        expect(result).toEqual({
            hasOverlap: false,
            overLapIndex: -1,
            insertIndex: 0
        });
    });

    it('should return overlap when new item overlaps with an existing item', () => {
        const trackList: BaseTractItem[] = [
            item('1', 5, 15),
            item('2', 20, 30)
        ];
        const checkItem: BaseTractItem = item('3', 10, 25);
        
        const result = checkTrackItemOverlap(trackList, checkItem);
        
        expect(result).toEqual({
            hasOverlap: true,
            overLapIndex: 0,
            insertIndex: 0
        });
    });

    it('should return correct insertIndex when new item does not overlap and should be inserted in the middle', () => {
        const trackList: BaseTractItem[] = [
            item('1', 5, 15),
            item('2', 20, 30)
        ];
        const checkItem: BaseTractItem = item('3', 15, 20);
        
        const result = checkTrackItemOverlap(trackList, checkItem);
        
        expect(result).toEqual({
            hasOverlap: false,
            overLapIndex: -1,
            insertIndex: 1
        });
    });

    it('should return correct insertIndex when new item does not overlap and should be inserted at the end', () => {
        const trackList: BaseTractItem[] = [
            item('1', 5, 15),
            item('2', 20, 30)
        ];
        const checkItem: BaseTractItem = item('3', 35, 40);
        
        const result = checkTrackItemOverlap(trackList, checkItem);
        
        expect(result).toEqual({
            hasOverlap: false,
            overLapIndex: -1,
            insertIndex: 2
        });
    });

    it('should ignore the item with the same id when there are no other overlaps', () => {
        const trackList: BaseTractItem[] = [
            item('1', 5, 15),
            item('2', 20, 30)
        ];
        const checkItem: BaseTractItem = item('2', 15, 25);
        
        const result = checkTrackItemOverlap(trackList, checkItem);
        
        expect(result).toEqual({
            hasOverlap: false,
            overLapIndex: -1,
            insertIndex: 1
        });
    });

    it('should still detect overlap with another item when an item has the same id', () => {
        const trackList: BaseTractItem[] = [
            { id: '1', type: 'video', name: 'First', frameCount: 10, start: 5, end: 15 },
            { id: '2', type: 'video', name: 'Second', frameCount: 10, start: 20, end: 30 }
        ];
        const checkItem: BaseTractItem = { ...trackList[1], start: 10, end: 25 };

        const result = checkTrackItemOverlap(trackList, checkItem);

        expect(result).toEqual({
            hasOverlap: true,
            overLapIndex: 0,
            insertIndex: 0
        });
    });
});
