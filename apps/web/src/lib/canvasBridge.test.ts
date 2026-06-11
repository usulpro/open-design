import { describe, expect, it } from 'vitest';
import { asElementSelection, injectBridge } from './canvasBridge';

describe('canvasBridge', () => {
  it('injects the bridge before </body>', () => {
    const html = '<!DOCTYPE html><html><body><h1>x</h1></body></html>';
    const out = injectBridge(html);
    expect(out).toContain('od-element-selected');
    expect(out.indexOf('od-element-selected')).toBeLessThan(out.indexOf('</body>'));
  });

  it('appends the bridge when there is no </body>', () => {
    expect(injectBridge('<p>fragment</p>')).toContain('od-comment-mode');
  });

  it('validates incoming selection messages strictly', () => {
    expect(asElementSelection({ type: 'od-element-selected', selector: 'main > h1', text: 'Hi' })).toEqual({
      selector: 'main > h1',
      text: 'Hi',
    });
    expect(asElementSelection({ type: 'od-element-selected' })).toBeNull();
    expect(asElementSelection({ type: 'other', selector: 'x' })).toBeNull();
    expect(asElementSelection(null)).toBeNull();
    expect(asElementSelection('string')).toBeNull();
  });
});
