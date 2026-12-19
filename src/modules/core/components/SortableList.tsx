'use client';

import { useState } from 'react';
import { ArrowDown, ArrowUp, GripVertical } from 'lucide-react';
import { cn } from '@/modules/core/utils/cn';
import { Button } from './ui/button';

type Props<T> = {
  items: readonly T[];
  getId: (item: T) => string;
  /** Names the item in the move buttons' labels ("Move Goal up"). */
  getLabel: (item: T) => string;
  renderItem: (item: T) => React.ReactNode;
  /** Called with the whole list in its new order. */
  onReorder: (items: T[]) => void;
  /** Locked items stay where they are; the others move around them. */
  isLocked?: (item: T) => boolean;
  /** No moving at all, e.g. while a save is pending. */
  disabled?: boolean;
};

/**
 * A vertical list the user reorders by dragging an item's handle, or with its Move up / Move down
 * buttons (keyboard). Controlled: render it with the new order from `onReorder`.
 */
export function SortableList<T>({
  items,
  getId,
  getLabel,
  renderItem,
  onReorder,
  isLocked = () => false,
  disabled = false,
}: Props<T>) {
  // Only an item whose handle is held is draggable, so text in it can still be selected.
  const [armed, setArmed] = useState<string | null>(null);
  const [dragged, setDragged] = useState<string | null>(null);
  const [over, setOver] = useState<string | null>(null);

  const slots = items.flatMap((item, i) => (isLocked(item) ? [] : [i]));

  /** Moves the item at `from` to where the item at `to` is; locked items keep their places. */
  function move(from: number, to: number) {
    const a = slots.indexOf(from);
    const b = slots.indexOf(to);
    if (a === -1 || b === -1 || a === b) return;
    const order = slots.map((i) => items[i]);
    const [item] = order.splice(a, 1);
    order.splice(b, 0, item);
    const next = [...items];
    slots.forEach((slot, k) => (next[slot] = order[k]));
    onReorder(next);
  }

  const indexOf = (id: string | null) => items.findIndex((item) => getId(item) === id);
  const reset = () => {
    setArmed(null);
    setDragged(null);
    setOver(null);
  };

  return (
    <ul className="flex flex-col gap-4">
      {items.map((item, i) => {
        const id = getId(item);
        const locked = isLocked(item);
        const slot = slots.indexOf(i);
        const label = getLabel(item);
        return (
          <li
            key={id}
            draggable={!disabled && armed === id}
            onDragStart={(e) => {
              e.dataTransfer.effectAllowed = 'move';
              e.dataTransfer.setData('text/plain', id);
              setDragged(id);
            }}
            onDragOver={(e) => {
              if (!dragged || locked) return;
              e.preventDefault();
              setOver(id);
            }}
            onDrop={(e) => {
              e.preventDefault();
              if (dragged) move(indexOf(dragged), i);
              reset();
            }}
            onDragEnd={reset}
            className={cn(
              'flex items-start gap-2 rounded-lg',
              dragged === id && 'opacity-50',
              over === id && dragged !== id && 'ring-2 ring-primary',
            )}
          >
            {locked ? (
              <div className="w-8 shrink-0" aria-hidden />
            ) : (
              <div className="flex w-8 shrink-0 flex-col items-center gap-1 pt-4">
                <span
                  className={cn(
                    'flex size-8 items-center justify-center rounded-lg text-muted-foreground',
                    disabled ? 'cursor-not-allowed' : 'cursor-grab active:cursor-grabbing',
                  )}
                  onPointerDown={() => setArmed(id)}
                  onPointerUp={() => !dragged && setArmed(null)}
                  title="Drag to move"
                  aria-hidden
                >
                  <GripVertical className="size-4" />
                </span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move ${label} up`}
                  disabled={disabled || slot <= 0}
                  onClick={() => move(i, slots[slot - 1])}
                >
                  <ArrowUp className="size-5" />
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Move ${label} down`}
                  disabled={disabled || slot === slots.length - 1}
                  onClick={() => move(i, slots[slot + 1])}
                >
                  <ArrowDown className="size-5" />
                </Button>
              </div>
            )}
            <div className="min-w-0 flex-1">{renderItem(item)}</div>
          </li>
        );
      })}
    </ul>
  );
}
