import { expect, test } from '@playwright/test';

test.describe('Open Design workspace', () => {
  test('create project → generate → artifact renders on the canvas', async ({ page }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: 'Open Design' })).toBeVisible();

    const name = `E2E project ${Date.now()}`;
    await page.getByLabel('New project name').fill(name);
    await page.getByRole('button', { name: 'Create project' }).click();

    // Router-based project separation: we land on /p/:projectId.
    await expect(page).toHaveURL(/\/p\/[A-Za-z0-9_-]+/);
    await expect(page.getByRole('heading', { name })).toBeVisible();

    await page.getByLabel('Design prompt').fill('A landing page for a small bakery');
    await page.getByRole('button', { name: 'Generate' }).click();

    // The full pipeline runs: generate → render → screenshot → critique → fix → accept.
    const canvas = page.frameLocator('[data-testid="design-canvas"]');
    await expect(canvas.getByText('Open Design mock artifact')).toBeVisible({ timeout: 90_000 });

    // The verifier-accepted revision lands in chat + revision switcher.
    await expect(page.getByText(/accepted by the design reviewer/)).toBeVisible();
    await expect(page.getByLabel('Revision')).toHaveValue('rev-0001');

    // Iterate: a second prompt produces revision 2 on the same project.
    await page.getByLabel('Design prompt').fill('Make the hero perfect');
    await page.getByRole('button', { name: 'Generate' }).click();
    await expect(page.getByLabel('Revision')).toHaveValue('rev-0002', { timeout: 90_000 });
  });

  test('export menu downloads the standalone HTML bundle', async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'Export test' } })).json();
    // Generate through the API (SSE body is consumed fully by request.post).
    const generated = await request.post(`/api/projects/${project.id}/generate`, {
      data: { prompt: 'A perfect export check' },
    });
    expect(generated.ok()).toBeTruthy();

    await page.goto(`/p/${project.id}`);
    await page.getByText('Export ▾').click();
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('link', { name: 'Standalone HTML' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/\.html$/);
  });

  test('saved design system flows into the next generation', async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'DS test' } })).json();
    await page.goto(`/p/${project.id}`);

    await page.getByText('Design system ▾').click();
    await page.getByLabel('Name', { exact: true }).fill('Crimson');
    await page.getByLabel('Color 1 name').fill('accent');
    await page.getByLabel('Color 1 value').fill('#ff0000');
    await page.getByRole('button', { name: 'Save design system' }).click();
    await expect(page.getByRole('status')).toHaveText(/Saved/);

    await page.getByLabel('Design prompt').fill('A perfect crimson hero');
    await page.getByRole('button', { name: 'Generate' }).click();

    // The mock provider uses designSystem.colors.accent for the primary button.
    const canvas = page.frameLocator('[data-testid="design-canvas"]');
    const button = canvas.getByRole('button', { name: 'Save changes' });
    await expect(button).toBeVisible({ timeout: 90_000 });
    await expect(button).toHaveCSS('background-color', 'rgb(255, 0, 0)');
  });

  test('extract-from-CSS fills the design system form', async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'Extract UI' } })).json();
    await page.goto(`/p/${project.id}`);

    await page.getByText('Design system ▾').click();
    await page
      .getByLabel('Paste CSS or tokens')
      .fill(':root { --brand: #123456; } h1 { font-family: "Jost", sans-serif; } body { font-family: Georgia, serif; }');
    await page.getByRole('button', { name: 'Extract from CSS' }).click();

    await expect(page.getByRole('status')).toHaveText(/Extracted/);
    await expect(page.getByLabel('Color 1 value')).toHaveValue('#123456');
    await expect(page.getByLabel('Heading font')).toHaveValue('Jost');
  });

  test('a new project can copy an existing design system', async ({ page, request }) => {
    const source = await (await request.post('/api/projects', { data: { name: `Brand source ${Date.now()}` } })).json();
    await request.put(`/api/projects/${source.id}/design-system`, {
      data: {
        name: 'Reusable brand',
        colors: { accent: '#336699' },
        typography: { heading: 'Jost', body: 'Georgia' },
        rules: '',
      },
    });

    await page.goto('/');
    await page.getByLabel('New project name').fill('Copied project');
    await page.getByLabel('Copy design system from').selectOption(source.id);
    await page.getByRole('button', { name: 'Create project' }).click();

    await expect(page).toHaveURL(/\/p\/[A-Za-z0-9_-]+/);
    await page.getByText('Design system ▾').click();
    await expect(page.getByLabel('Name', { exact: true })).toHaveValue('Reusable brand');
    await expect(page.getByLabel('Color 1 value')).toHaveValue('#336699');
  });

  test('comment mode: clicking a canvas element surfaces its selector', async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'Comments' } })).json();
    const generated = await request.post(`/api/projects/${project.id}/generate`, {
      data: { prompt: 'A perfect commentable page' },
    });
    expect(generated.ok()).toBeTruthy();

    await page.goto(`/p/${project.id}`);
    const canvas = page.frameLocator('[data-testid="design-canvas"]');
    await expect(canvas.getByText('Open Design mock artifact')).toBeVisible();

    await page.getByRole('button', { name: 'Comment mode' }).click();
    await canvas.getByText('Section one').click();

    const chip = page.getByTestId('selection-chip');
    await expect(chip).toBeVisible();
    await expect(chip).toContainText('h2');
    await expect(chip).toContainText('Section one');

    // In comment mode the click selected the button instead of pressing it.
    await canvas.getByRole('button', { name: 'Save changes' }).click();
    await expect(chip).toContainText('button');
    await expect(canvas.getByRole('button', { name: 'Save changes' })).toBeVisible();

    await page.getByLabel('Clear selection').click();
    await expect(chip).not.toBeVisible();
  });

  test('a comment on the button changes only the button', async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'Targeted edit' } })).json();
    const generated = await request.post(`/api/projects/${project.id}/generate`, {
      data: { prompt: 'A perfect editable page' },
    });
    expect(generated.ok()).toBeTruthy();

    await page.goto(`/p/${project.id}`);
    const canvas = page.frameLocator('[data-testid="design-canvas"]');

    await page.getByRole('button', { name: 'Comment mode' }).click();
    await canvas.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByTestId('selection-chip')).toContainText('button');

    await page.getByLabel('Design prompt').fill('set text to Checkout');
    await page.getByRole('button', { name: 'Generate' }).click();

    await expect(canvas.getByRole('button', { name: 'Checkout' })).toBeVisible({ timeout: 90_000 });
    // The rest of the page survived the targeted edit.
    await expect(canvas.getByText('Section one')).toBeVisible();
    await expect(page.getByLabel('Revision')).toHaveValue('rev-0002');
  });

  test('tweak sliders: live CSS-variable patching and apply-as-revision', async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'Tweaks UI' } })).json();
    const generated = await request.post(`/api/projects/${project.id}/generate`, {
      data: { prompt: 'A perfect tweakable hero' },
    });
    expect(generated.ok()).toBeTruthy();

    await page.goto(`/p/${project.id}`);
    await page.getByRole('button', { name: 'Make tweakable' }).click();

    const bar = page.getByTestId('tweaks-bar');
    await expect(bar).toBeVisible();
    await expect(page.getByLabel('Revision')).toHaveValue('rev-0002');

    // Live patch: changing the color updates the canvas without regeneration.
    const canvas = page.frameLocator('[data-testid="design-canvas"]');
    const button = canvas.getByRole('button', { name: 'Save changes' });
    await expect(button).toBeVisible();
    await bar.getByLabel('Accent color').fill('#ff0000');
    await expect(button).toHaveCSS('background-color', 'rgb(255, 0, 0)');
    await expect(page.getByLabel('Revision')).toHaveValue('rev-0002'); // still the same revision

    // Apply persists a new revision with the value baked in.
    await bar.getByRole('button', { name: 'Apply tweaks' }).click();
    await expect(page.getByLabel('Revision')).toHaveValue('rev-0003');
    await expect(canvas.getByRole('button', { name: 'Save changes' })).toHaveCSS(
      'background-color',
      'rgb(255, 0, 0)',
    );
  });

  test('vague first brief triggers the clarifying quiz, answers lead to a design', async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'Quiz UI' } })).json();
    await page.goto(`/p/${project.id}`);

    await page.getByLabel('Design prompt').fill('a vague perfect landing page');
    await page.getByRole('button', { name: 'Generate' }).click();

    const quizForm = page.getByTestId('quiz-form');
    await expect(quizForm).toBeVisible();
    await quizForm.getByLabel('Who is the primary audience?').fill('Indie bakers');
    await quizForm.getByLabel('Light and airy, or dark and bold?').fill('Light');
    await quizForm.getByRole('button', { name: 'Send answers' }).click();

    const canvas = page.frameLocator('[data-testid="design-canvas"]');
    await expect(canvas.getByText('Open Design mock artifact')).toBeVisible({ timeout: 90_000 });
    await expect(page.getByTestId('quiz-form')).not.toBeVisible();
    await expect(page.getByLabel('Revision')).toHaveValue('rev-0001');
  });

  test('compare shows two revisions side by side', async ({ page, request }) => {
    const project = await (await request.post('/api/projects', { data: { name: 'Compare' } })).json();
    for (const prompt of ['A perfect first version', 'A perfect second version']) {
      const res = await request.post(`/api/projects/${project.id}/generate`, { data: { prompt } });
      expect(res.ok()).toBeTruthy();
    }

    await page.goto(`/p/${project.id}`);
    await page.getByRole('button', { name: 'Compare' }).click();

    const left = page.frameLocator('[data-testid="compare-left"]');
    const right = page.frameLocator('[data-testid="compare-right"]');
    await expect(left.getByText('Open Design mock artifact')).toBeVisible();
    await expect(right.getByText('Open Design mock artifact')).toBeVisible();
    await expect(page.getByLabel('Compare left')).toHaveValue('rev-0001');
    await expect(page.getByLabel('Compare right')).toHaveValue('rev-0002');

    // Toggling back restores the single canvas.
    await page.getByRole('button', { name: 'Compare' }).click();
    await expect(page.getByTestId('design-canvas')).toBeVisible();
  });

  test('projects are isolated by route', async ({ page, request }) => {
    const a = await (await request.post('/api/projects', { data: { name: 'Project A' } })).json();
    const b = await (await request.post('/api/projects', { data: { name: 'Project B' } })).json();

    await page.goto(`/p/${a.id}`);
    await expect(page.getByRole('heading', { name: 'Project A' })).toBeVisible();

    await page.goto(`/p/${b.id}`);
    await expect(page.getByRole('heading', { name: 'Project B' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Project A' })).not.toBeVisible();
  });
});
