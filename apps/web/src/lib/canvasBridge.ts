/**
 * Canvas bridge (Phase 3, element-level comments — Claude Design's standout UX).
 *
 * Injected into the artifact HTML at PREVIEW time only (exports stay clean).
 * The sandboxed iframe (allow-scripts, no allow-same-origin) talks to the host
 * exclusively via postMessage:
 *   host → iframe: { type: 'od-comment-mode', enabled }
 *   iframe → host: { type: 'od-element-selected', selector, text }
 */
export interface ElementSelection {
  selector: string;
  text: string;
}

const BRIDGE_SCRIPT = `<script>
(function () {
  if (window.parent === window) return;
  var enabled = false;
  var lastOutlined = null;
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (d && d.type === 'od-comment-mode') {
      enabled = !!d.enabled;
      document.documentElement.style.cursor = enabled ? 'crosshair' : '';
      if (!enabled && lastOutlined) { lastOutlined.style.outline = ''; lastOutlined = null; }
    }
    if (d && d.type === 'od-set-vars' && d.vars && typeof d.vars === 'object') {
      for (var key in d.vars) {
        if (/^--[a-zA-Z0-9-]+$/.test(key) && typeof d.vars[key] === 'string') {
          document.documentElement.style.setProperty(key, d.vars[key]);
        }
      }
    }
  });
  function selectorFor(el) {
    var parts = [];
    while (el && el.nodeType === 1 && el.tagName !== 'HTML' && el.tagName !== 'BODY') {
      if (el.id) { parts.unshift('#' + el.id); return parts.join(' > '); }
      var tag = el.tagName.toLowerCase();
      var parent = el.parentElement;
      if (!parent) { parts.unshift(tag); break; }
      var same = Array.prototype.filter.call(parent.children, function (c) { return c.tagName === el.tagName; });
      parts.unshift(same.length > 1 ? tag + ':nth-of-type(' + (same.indexOf(el) + 1) + ')' : tag);
      el = parent;
    }
    return parts.join(' > ');
  }
  document.addEventListener('mouseover', function (e) {
    if (!enabled) return;
    if (lastOutlined) lastOutlined.style.outline = '';
    lastOutlined = e.target;
    e.target.style.outline = '2px solid #d97757';
  }, true);
  document.addEventListener('click', function (e) {
    if (!enabled) return;
    e.preventDefault();
    e.stopPropagation();
    window.parent.postMessage({
      type: 'od-element-selected',
      selector: selectorFor(e.target),
      text: (e.target.textContent || '').trim().slice(0, 80),
    }, '*');
  }, true);
})();
</script>`;

/** Insert the bridge before </body> (or append) — preview only, never persisted. */
export function injectBridge(html: string): string {
  return html.includes('</body>') ? html.replace('</body>', `${BRIDGE_SCRIPT}\n</body>`) : html + BRIDGE_SCRIPT;
}

/** Validate an incoming window message as an element selection. */
export function asElementSelection(data: unknown): ElementSelection | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  if (d.type !== 'od-element-selected' || typeof d.selector !== 'string') return null;
  return { selector: d.selector, text: typeof d.text === 'string' ? d.text : '' };
}
