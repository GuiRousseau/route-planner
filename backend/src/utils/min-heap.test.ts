import { describe, expect, it } from 'bun:test';
import { MinHeap } from './min-heap.ts';

describe('MinHeap', () => {
  it('removes items in priority order, including ties and an empty queue', () => {
    const heap = new MinHeap();
    expect(heap.pop()).toBeUndefined();
    heap.push(1, 5);
    heap.push(2, -1);
    heap.push(3, 2);
    heap.push(4, -1);
    heap.push(5, 0);

    const removed = Array.from({ length: 5 }, () => heap.pop());

    expect(removed.map((item) => item?.priority)).toEqual([-1, -1, 0, 2, 5]);
    expect(new Set(removed.map((item) => item?.id))).toEqual(new Set([1, 2, 3, 4, 5]));
    expect(heap.size).toBe(0);
    expect(heap.pop()).toBeUndefined();
  });
});
