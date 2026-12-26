import { useEffect } from 'react';

interface Options {
  disabled?: boolean;
  onBack?: () => void;
}

type Direction = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

function getFocusableElements(): HTMLElement[] {
  const nodes = Array.from(
    document.querySelectorAll<HTMLElement>('[data-focusable="true"]')
  );
  return nodes.filter((el) => {
    if (el.hasAttribute('disabled')) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0;
  });
}

function findNextElement(
  current: HTMLElement,
  direction: Direction,
  candidates: HTMLElement[]
): HTMLElement | null {
  const curRect = current.getBoundingClientRect();
  const cx = curRect.left + curRect.width / 2;
  const cy = curRect.top + curRect.height / 2;

  let best: HTMLElement | null = null;
  let bestScore = Infinity;

  for (const el of candidates) {
    if (el === current) continue;
    const r = el.getBoundingClientRect();
    const tx = r.left + r.width / 2;
    const ty = r.top + r.height / 2;
    const dx = tx - cx;
    const dy = ty - cy;

    const inDirection =
      (direction === 'ArrowRight' && dx > 12) ||
      (direction === 'ArrowLeft' && dx < -12) ||
      (direction === 'ArrowDown' && dy > 12) ||
      (direction === 'ArrowUp' && dy < -12);

    if (!inDirection) continue;

    // Учитываем основную ось и штраф за сильное смещение по перпендикулярной оси
    const primary =
      direction === 'ArrowLeft' || direction === 'ArrowRight'
        ? Math.abs(dx)
        : Math.abs(dy);
    const cross =
      direction === 'ArrowLeft' || direction === 'ArrowRight'
        ? Math.abs(dy)
        : Math.abs(dx);

    const score = primary + cross * 2.4;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }

  return best;
}

export function useKeyboardNav({ disabled = false, onBack }: Options) {
  useEffect(() => {
    if (disabled) return;

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const isTextInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA';

      if (event.key === 'Escape') {
        if (isTextInput) {
          target?.blur();
          return;
        }
        if (onBack) {
          event.preventDefault();
          onBack();
        }
        return;
      }

      if (
        event.key !== 'ArrowUp' &&
        event.key !== 'ArrowDown' &&
        event.key !== 'ArrowLeft' &&
        event.key !== 'ArrowRight'
      ) {
        return;
      }

      // В текстовом поле влево/вправо двигают курсор, вниз выходит к результатам
      if (isTextInput && event.key !== 'ArrowDown') {
        return;
      }

      const candidates = getFocusableElements();
      if (candidates.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      if (!active || !candidates.includes(active)) {
        event.preventDefault();
        candidates[0].focus();
        candidates[0].scrollIntoView({ block: 'nearest', inline: 'nearest' });
        return;
      }

      const next = findNextElement(active, event.key, candidates);
      if (next) {
        event.preventDefault();
        next.focus();
        next.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'nearest' });
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [disabled, onBack]);
}
