import { Fragment, ReactNode, useEffect } from 'react';
import { useSearchParams } from 'react-router-dom';
import toast from 'react-hot-toast';

// Opened from a bell alert with ?focus=<id>: scroll to the element marked data-focus=<id> and highlight it.
export default function FocusItem({ children }: { children: ReactNode }) {
  const focus = useSearchParams()[0].get('focus');
  useEffect(() => {
    if (!focus) return;
    let found: HTMLElement | null = null;
    const look = () => {
      if (found?.isConnected) return;
      const mark = document.querySelector<HTMLElement>(`[data-focus="${CSS.escape(focus)}"]`);
      if (!mark) return;
      found = mark.tagName === 'SPAN' && mark.parentElement ? mark.parentElement : mark;
      found.style.outline = '3px solid #0092f5';
      found.style.backgroundColor = '#e6f4ff';
      found.scrollIntoView({ behavior: 'smooth', block: 'center' });
    };
    const watch = new MutationObserver(look);
    watch.observe(document.body, { childList: true, subtree: true });
    look();
    const late = window.setTimeout(() => { if (!found) toast('Not on screen yet. It may already be handled, or you need to open its list.'); }, 8000);
    return () => { watch.disconnect(); window.clearTimeout(late); if (found) { found.style.outline = ''; found.style.backgroundColor = ''; } };
  }, [focus]);
  // A new alert on the same page reloads its data.
  return <Fragment key={focus || ''}>{children}</Fragment>;
}
