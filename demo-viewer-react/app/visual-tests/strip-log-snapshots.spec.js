/*
 * Copyright (C) 2026 Darkmine Pty Ltd
 * SPDX-License-Identifier: GPL-3.0-or-later
 */
import { expect, test } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const testDir = path.dirname(fileURLToPath(import.meta.url));
const manifest = JSON.parse(fs.readFileSync(
  path.resolve(testDir, '../visual-baselines/strip-log-manifest.json'),
  'utf8'
));

const galleryUrl = '/strip-log-gallery?capture=1';
const errorBarSnapshotIds = new Set([
  'standard-numeric-markers',
  'standard-numeric-markers-line',
  'toolui-numeric-markers',
  'toolui-numeric-markers-line',
]);

async function openReadyGallery(page) {
  await page.addInitScript(() => {
    localStorage.setItem('baselode-demo-viewer-theme', 'light');
  });
  await page.goto(galleryUrl);
  await expect(page.locator('[data-snapshot-gallery-ready="true"]')).toBeVisible({ timeout: 60000 });
  await expect(page.locator('[data-snapshot-key] .js-plotly-plot')).toHaveCount(manifest.length, { timeout: 60000 });
  await page.evaluate(() => document.fonts.ready.then(() => true));
}

async function prepareSnapshotState(frame, entry) {
  if (entry.family !== 'Standard TracePlot') return;
  await frame.locator('.plot-settings-button').click();
  await expect(frame.locator('.plot-settings-popover')).toBeVisible();
}

// The gallery is slow to load, so one page runs every check: manifest
// coverage, then per entry rendering, containment and (unless smoke only)
// the committed baseline, then the card-resize check, which changes the
// layout and so runs last.
const smokeOnly = process.env.BASELODE_VISUAL_SMOKE_ONLY === '1';

async function entryGeometry(frame) {
  return frame.evaluate((element) => {
    const plot = element.querySelector('.js-plotly-plot');
    const popover = element.querySelector('.plot-settings-popover');
    const rect = element.getBoundingClientRect();
    const plotRect = plot?.getBoundingClientRect();
    const popoverRect = popover?.getBoundingClientRect();
    return {
      frameWidth: rect.width,
      frameHeight: rect.height,
      plotWidth: plotRect?.width || 0,
      plotHeight: plotRect?.height || 0,
      overflowX: element.scrollWidth - element.clientWidth,
      overflowY: element.scrollHeight - element.clientHeight,
      traces: plot?.querySelectorAll('.trace').length || 0,
      popoverContained: !popoverRect || (
        popoverRect.left >= rect.left - 1
        && popoverRect.right <= rect.right + 1
        && popoverRect.top >= rect.top - 1
        && popoverRect.bottom <= rect.bottom + 1
      ),
    };
  });
}

test('strip-log gallery renders, fits and matches its baselines', async ({ page }) => {
  test.setTimeout(240_000);
  await openReadyGallery(page);

  await test.step('manifest covers every rendered snapshot', async () => {
    const renderedIds = await page.locator('[data-snapshot-key]').evaluateAll((elements) =>
      elements.map((element) => element.dataset.snapshotKey).sort()
    );
    expect(renderedIds).toEqual(manifest.map((entry) => entry.id).sort());
    expect(new Set(manifest.map((entry) => entry.file)).size).toBe(manifest.length);
    await expect(page.locator('[data-snapshot-manifest-covered="true"]')).toBeVisible();
  });

  for (const entry of manifest) {
    await test.step(entry.id, async () => {
      const frame = page.locator(`[data-snapshot-key="${entry.id}"]`);
      await expect(frame, `${entry.id} frame`).toHaveCount(1);
      await expect(frame.locator('.js-plotly-plot'), `${entry.id} Plotly render`).toHaveCount(1);
      await frame.scrollIntoViewIfNeeded();
      await prepareSnapshotState(frame, entry);

      const geometry = await entryGeometry(frame);
      expect(geometry.frameWidth, `${entry.id} frame width`).toBeGreaterThan(280);
      expect(geometry.plotWidth, `${entry.id} plot width`).toBeGreaterThan(240);
      expect(geometry.plotHeight, `${entry.id} plot height`).toBeGreaterThan(300);
      expect(geometry.traces, `${entry.id} visible traces`).toBeGreaterThan(0);
      expect(geometry.overflowX, `${entry.id} horizontal clipping`).toBeLessThanOrEqual(1);
      expect(geometry.overflowY, `${entry.id} vertical clipping`).toBeLessThanOrEqual(1);
      expect(geometry.popoverContained, `${entry.id} settings popover containment`).toBe(true);

      if (errorBarSnapshotIds.has(entry.id)) {
        const errorBars = frame.locator('.errorbars path.yerror');
        expect(await errorBars.count(), `${entry.id} interval error bars`).toBeGreaterThan(0);
        const visibleExtents = await errorBars.evaluateAll((paths) => paths.filter((path) => {
          const box = path.getBoundingClientRect();
          return box.height >= 2 && box.width >= 1;
        }).length);
        expect(visibleExtents, `${entry.id} visible interval error bars`).toBeGreaterThan(0);
      }

      // Pixel baselines are checked on a workstation, not in smoke runs.
      if (!smokeOnly) await expect(frame).toHaveScreenshot(entry.file);
    });
  }

  await test.step('figure follows its card through layout changes', async () => {
    const frame = page.locator('[data-snapshot-key="standard-numeric-line"]');
    // A narrow intermediate layout, then expansion and shrinking, without a
    // window resize (as when an embedding app changes its grid).
    for (const width of [100, 550, 320]) {
      await frame.evaluate((element, size) => { element.style.width = `${size}px`; }, width);
      await expect.poll(() => frame.evaluate((element) => {
        const body = element.querySelector('.plot-card__body');
        const plot = element.querySelector('.js-plotly-plot');
        const svg = plot?.querySelector('.svg-container > svg.main-svg');
        return {
          frameWidth: element.clientWidth,
          hasBodyWidth: body.clientWidth > 0,
          layoutMatchesBody: plot?._fullLayout?.width === body.clientWidth,
          svgMatchesBody: Number(svg?.getAttribute('width')) === body.clientWidth,
        };
      })).toEqual({ frameWidth: width, hasBodyWidth: true, layoutMatchesBody: true, svgMatchesBody: true });
    }
  });
});
