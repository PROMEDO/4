/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

let installed = false;

const IMAGE_URL_EXT_RE = /\.(?:png|jpe?g|webp|gif|avif|bmp|ico|svg)(?:[?#].*)?$/i;

function isEditableElement(el: EventTarget | null): boolean {
  if (!(el instanceof Element)) return false;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) return true;
  return Boolean(el.closest('[contenteditable="true"], [contenteditable=""]'));
}

function hasBackgroundImage(el: Element): boolean {
  try {
    const bg = window.getComputedStyle(el).backgroundImage;
    if (bg && bg !== 'none' && bg.includes('url(')) return true;
    const beforeBg = window.getComputedStyle(el, '::before').backgroundImage;
    if (beforeBg && beforeBg !== 'none' && beforeBg.includes('url(')) return true;
    const afterBg = window.getComputedStyle(el, '::after').backgroundImage;
    if (afterBg && afterBg !== 'none' && afterBg.includes('url(')) return true;
    return false;
  } catch {
    return false;
  }
}

function isPointInsideRect(x: number, y: number, rect: DOMRect): boolean {
  return rect.width > 0 && rect.height > 0 && x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
}

function isElementVisible(el: Element): boolean {
  try {
    const style = window.getComputedStyle(el);
    return style.display !== 'none' && style.visibility !== 'hidden' && style.opacity !== '0';
  } catch {
    return true;
  }
}

function isImageUrlHref(href: string | null | undefined): boolean {
  if (!href) return false;
  const trimmed = href.trim();
  if (!trimmed) return false;
  if (/^data:image\//i.test(trimmed)) return true;
  if (trimmed.startsWith('/uploads/') || trimmed.startsWith('/api/media/file/')) return true;
  return IMAGE_URL_EXT_RE.test(trimmed);
}

function isPointOverImage(x: number, y: number, target: EventTarget | null): boolean {
  if (target instanceof Element) {
    if (target.matches('img, picture, source, canvas, [role="img"]')) return true;
    if (target.closest('picture, [role="img"]')) return true;

    let cur: Element | null = target;
    while (cur && cur !== document.documentElement) {
      if (hasBackgroundImage(cur)) return true;
      cur = cur.parentElement;
    }
  }

  if (typeof x === 'number' && typeof y === 'number' && (x > 0 || y > 0)) {
    if (typeof document.elementsFromPoint === 'function') {
      const stack = document.elementsFromPoint(x, y);
      for (let i = 0; i < stack.length; i += 1) {
        const el = stack[i];
        if (el.matches('img, picture, source, canvas, [role="img"]')) return true;
        if (hasBackgroundImage(el)) return true;
      }
    }

    const mediaEls = document.querySelectorAll('img, picture, canvas, [role="img"]');
    for (let i = 0; i < mediaEls.length; i += 1) {
      const el = mediaEls[i];
      if (!isElementVisible(el)) continue;
      if (isPointInsideRect(x, y, el.getBoundingClientRect())) {
        return true;
      }
    }
  }

  return false;
}

function selectionIncludesImage(sel: Selection): boolean {
  if (!sel || sel.isCollapsed || sel.rangeCount === 0) return false;

  const mediaEls = document.querySelectorAll('img, picture, canvas, [role="img"]');
  for (let i = 0; i < sel.rangeCount; i += 1) {
    const range = sel.getRangeAt(i);
    const frag = range.cloneContents();
    if (frag.querySelector('img, picture, canvas, [role="img"]')) {
      return true;
    }

    const fragEls = frag.querySelectorAll('*');
    for (let j = 0; j < fragEls.length; j += 1) {
      const inlineBg = (fragEls[j] as HTMLElement).style?.backgroundImage;
      if (inlineBg && inlineBg.includes('url(')) return true;
    }

    for (let k = 0; k < mediaEls.length; k += 1) {
      try {
        if (range.intersectsNode(mediaEls[k])) {
          return true;
        }
      } catch {
        // ignore detached node errors
      }
    }
  }

  return false;
}

function hardenImageElement(img: HTMLImageElement): void {
  if (img.draggable) img.draggable = false;
  if (img.getAttribute('draggable') !== 'false') {
    img.setAttribute('draggable', 'false');
  }
}

function hardenAllImages(root: ParentNode): void {
  const imgs = root.querySelectorAll('img');
  for (let i = 0; i < imgs.length; i += 1) {
    hardenImageElement(imgs[i]);
  }
}

export function installGlobalImageProtection(): void {
  if (installed || typeof window === 'undefined' || typeof document === 'undefined') return;
  installed = true;

  const onContextMenu = (e: MouseEvent) => {
    if (isEditableElement(e.target) && !isPointOverImage(e.clientX, e.clientY, e.target)) {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const onDragStart = (e: DragEvent) => {
    const targetEl = e.target instanceof Element ? e.target : null;
    const anchor = targetEl?.closest('a');
    if (
      e.target instanceof HTMLImageElement ||
      targetEl?.closest('picture, canvas, [role="img"]') ||
      (anchor && (anchor.querySelector('img, picture, [role="img"]') || isImageUrlHref(anchor.getAttribute('href')))) ||
      isPointOverImage(e.clientX, e.clientY, e.target)
    ) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onAuxClick = (e: MouseEvent) => {
    const targetEl = e.target instanceof Element ? e.target : null;
    const anchor = targetEl?.closest('a');
    if (
      (anchor && isImageUrlHref(anchor.getAttribute('href'))) ||
      isPointOverImage(e.clientX, e.clientY, e.target)
    ) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onClick = (e: MouseEvent) => {
    const targetEl = e.target instanceof Element ? e.target : null;
    const anchor = targetEl?.closest('a');
    if (!anchor) return;
    if (anchor.getAttribute('data-allow-qr-download') === 'true') return;
    const href = anchor.getAttribute('href');
    if (isImageUrlHref(href) || (anchor.hasAttribute('download') && href && !href.startsWith('blob:') && !href.startsWith('data:'))) {
      e.preventDefault();
      e.stopPropagation();
    }
  };

  const onSelectStart = (e: Event) => {
    if (isEditableElement(e.target)) return;
    const targetEl = e.target instanceof Element ? e.target : null;
    if (!targetEl) return;
    if (
      targetEl.matches('img, picture, source, canvas, [role="img"]') ||
      targetEl.closest('picture, [role="img"]') ||
      hasBackgroundImage(targetEl)
    ) {
      e.preventDefault();
    }
  };

  const handleClipboardBlock = (e: ClipboardEvent) => {
    if (isEditableElement(e.target)) return;
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
      if (isPointOverImage(0, 0, e.target)) {
        e.preventDefault();
        e.stopPropagation();
      }
      return;
    }

    if (!selectionIncludesImage(sel)) return;

    e.preventDefault();
    e.stopPropagation();
    const plainText = sel.toString();
    if (e.clipboardData) {
      try {
        e.clipboardData.clearData();
      } catch {
        // ignore clearData errors in restricted browsers
      }
      if (plainText.trim()) {
        e.clipboardData.setData('text/plain', plainText);
      }
    }
  };

  const onKeyDown = (e: KeyboardEvent) => {
    const key = e.key.toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (key === 's' || key === 'u')) {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && key === 's') {
      e.preventDefault();
      e.stopPropagation();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && key === 'c' && !isEditableElement(e.target)) {
      const sel = window.getSelection();
      if (sel && selectionIncludesImage(sel)) {
        // Let the copy event sanitize to plain text, or block if no text exists
        if (!sel.toString().trim()) {
          e.preventDefault();
          e.stopPropagation();
        }
      }
    }
  };

  document.addEventListener('contextmenu', onContextMenu, true);
  document.addEventListener('dragstart', onDragStart, true);
  document.addEventListener('auxclick', onAuxClick, true);
  document.addEventListener('click', onClick, true);
  document.addEventListener('selectstart', onSelectStart, true);
  document.addEventListener('copy', handleClipboardBlock, true);
  document.addEventListener('cut', handleClipboardBlock, true);
  document.addEventListener('keydown', onKeyDown, true);

  const runInitialPass = () => {
    if (document.body) hardenAllImages(document);
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runInitialPass, { once: true });
  } else {
    runInitialPass();
  }

  if (typeof MutationObserver !== 'undefined') {
    const observer = new MutationObserver((mutations) => {
      for (let i = 0; i < mutations.length; i += 1) {
        const m = mutations[i];
        if (m.type === 'attributes' && m.target instanceof HTMLImageElement) {
          hardenImageElement(m.target);
          continue;
        }
        const added = m.addedNodes;
        for (let j = 0; j < added.length; j += 1) {
          const node = added[j];
          if (node instanceof HTMLImageElement) {
            hardenImageElement(node);
          } else if (node instanceof Element) {
            hardenAllImages(node);
          }
        }
      }
    });
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['draggable', 'src'],
    });
  }
}
