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
