/* global document, DOMMatrix, getComputedStyle */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';

const port = Number(process.env.FRAME_TEST_PORT || 4176);
const url = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [
  'node_modules/vite/bin/vite.js', '--host', '127.0.0.1', '--port', String(port), '--strictPort',
], { stdio: 'inherit' });

let browser;
try {
  for (let attempt = 0; ; attempt++) {
    try {
      if ((await fetch(url)).ok) break;
    } catch {
      // Wait for Vite to start.
    }
    if (attempt >= 80 || server.exitCode !== null) throw new Error('Vite failed to start');
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  browser = await chromium.launch({
    headless: true,
    ...(process.env.FRAME_CHROMIUM_EXECUTABLE ? { executablePath: process.env.FRAME_CHROMIUM_EXECUTABLE } : {}),
  });
  const viewports = [
    ['desktop', 1440, 900, false],
    ['laptop', 1100, 650, false],
    ['small-desktop', 1024, 640, false],
    ['tablet', 820, 820, false],
    ['phone', 390, 844, true],
    ['narrow-phone', 320, 570, true],
    ['landscape', 844, 390, true],
  ];
  for (const [name, width, height, touch] of viewports) {
    const context = await browser.newContext({ viewport: { width, height }, hasTouch: touch, isMobile: touch });
    try {
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', (error) => errors.push(error.message));
      for (const fixture of ['loaded-video-small', 'loaded-photo', 'audio-with-waveform']) {
        await page.goto(`${url}/?fixture=${fixture}`);
        await page.getByTestId('stage-toolbar').waitFor();
        const clippedControls = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('[data-testid="stage-toolbar"], [data-testid="timeline-toolbar"]'))
            .flatMap((toolbar) => {
              const bounds = toolbar.getBoundingClientRect();
              return Array.from(toolbar.querySelectorAll('button, select, input, .stage-timecode'))
                .filter((control) => {
                  const rect = control.getBoundingClientRect();
                  return rect.width > 0 && (
                    rect.left < bounds.left - 1 || rect.right > bounds.right + 1 ||
                    rect.top < bounds.top - 1 || rect.bottom > bounds.bottom + 1
                  );
                })
                .map((control) => control.getAttribute('aria-label') || control.textContent);
            });
        });
        assert.deepEqual(clippedControls, [], `${name}/${fixture}: clipped toolbar controls`);
        if (name === 'desktop' && fixture === 'loaded-video-small') {
          const lanes = page.getByTestId('timeline-lanes-scroll');
          const ruler = page.getByTestId('timeline-ruler');
          await lanes.evaluate((el) => { el.scrollLeft = 120; });
          const bounds = await lanes.boundingBox();
          const rulerBounds = await ruler.boundingBox();
          assert.ok(bounds && rulerBounds);
          const scroll = await lanes.evaluate((el) => el.scrollLeft);
          await page.mouse.click(bounds.x + 100, rulerBounds.y + 12);
          const playheadOffset = await page.getByTestId('timeline-playhead').evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).m41);
          assert.ok(Math.abs(playheadOffset - (scroll + 100)) < 3, 'Ruler seek must account for scroll exactly once');
          const slider = page.getByRole('slider', { name: 'Timeline zoom' });
          const previousPps = Number(await slider.inputValue());
          const initialScroll = await lanes.evaluate((el) => el.scrollLeft);
          await page.mouse.move(bounds.x + 150, rulerBounds.y + 12);
          await page.keyboard.down('Control');
          await page.mouse.wheel(0, -120);
          await page.keyboard.up('Control');
          await page.waitForFunction((old) => Number(document.querySelector('[aria-label="Timeline zoom"]')?.value) > old, previousPps);
          const nextPps = Number(await slider.inputValue());
          const nextScroll = await lanes.evaluate((el) => el.scrollLeft);
          assert.ok(Math.abs((nextScroll + 150) / nextPps - (initialScroll + 150) / previousPps) < 0.07, 'Wheel zoom must keep the cursor time fixed');
          const divider = page.getByRole('separator', { name: 'Resize preview stage and timeline' });
          const dividerBounds = await divider.boundingBox();
          assert.ok(dividerBounds);
          const dividerX = dividerBounds.x + dividerBounds.width / 2;
          const dividerY = dividerBounds.y + dividerBounds.height / 2;
          await page.mouse.move(dividerX, dividerY);
          await page.mouse.down();
          await page.mouse.move(dividerX, dividerY - 30);
          const resizedPct = await divider.getAttribute('aria-valuenow');
          assert.notEqual(resizedPct, '56', 'Dragging must resize stage');
          await page.evaluate(() => window.dispatchEvent(new Event('blur')));
          await page.mouse.move(dividerX, dividerY + 100);
          assert.equal(await divider.getAttribute('aria-valuenow'), resizedPct, 'Resizing must end on window blur');
          await page.mouse.up();
          await divider.dblclick();
        }
        if (name === 'phone' && fixture === 'loaded-video-small') {
          const lanes = page.getByTestId('timeline-lanes-scroll');
          await lanes.evaluate((el) => { el.scrollLeft = 180; });
          await page.waitForTimeout(250);
          const timecode = page.getByTestId('timeline-toolbar').locator('.tabular-tc');
          const time = await timecode.textContent();
          await page.getByRole('button', { name: 'Zoom in timeline' }).click();
          await page.waitForTimeout(250);
          assert.equal(await timecode.textContent(), time, 'Mobile timeline zoom must preserve the playhead time');
        }
        if (name === 'laptop' && fixture === 'loaded-video-small') {
          const zoom = page.getByRole('combobox', { name: 'Stage zoom level' });
          await zoom.selectOption('0.5');
          assert.equal(await zoom.inputValue(), '0.5', '50% must remain selected');
          await zoom.selectOption('1');
          assert.equal(await zoom.inputValue(), '1', '100% must remain selected');
          const stage = await page.getByTestId('preview-container').boundingBox();
          assert.ok(stage);
          await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
          await page.mouse.wheel(0, -120);
          await page.waitForFunction(() => Number(document.querySelector('[aria-label="Stage zoom level"]')?.value) > 1);
          await page.getByRole('button', { name: 'Zoom fit' }).click();
          assert.equal(await zoom.inputValue(), 'fit');
          const aspect = page.getByRole('combobox', { name: 'Video canvas aspect ratio' });
          await aspect.selectOption('9:16');
          assert.equal(await aspect.inputValue(), '9:16');
          await page.getByRole('button', { name: 'Undo: Change canvas size' }).click();
          assert.equal(await aspect.inputValue(), '16:9');
        }
        if (name === 'laptop' && fixture === 'loaded-photo') {
          await page.getByRole('button', { name: 'Toggle crop mode' }).click();
          const box = page.getByTestId('crop-frame-box');
          await box.waitFor();
          const toolbar = page.getByTestId('crop-toolbar');
          await toolbar.getByRole('button', { name: '9:16', exact: true }).click();
          const assertRatio = async () => {
            const rect = await box.boundingBox();
            assert.ok(rect && Math.abs(rect.width / rect.height - 9 / 16) < 0.02, 'Crop must stay 9:16');
            const tools = await toolbar.boundingBox();
            assert.ok(tools && rect.y + rect.height <= tools.y + 1, 'Crop tools must not obscure crop');
          };
          await assertRatio();
          const handle = page.getByRole('button', { name: 'Crop handle se' });
          const h = await handle.boundingBox();
          assert.ok(h);
          await page.mouse.move(h.x + h.width / 2, h.y + h.height / 2);
          await page.mouse.down();
          await page.mouse.move(h.x + h.width / 2 - 20, h.y + h.height / 2 - 30, { steps: 4 });
          await page.mouse.up();
          await assertRatio();
          await handle.focus();
          await page.keyboard.press('ArrowDown');
          await assertRatio();
          await page.getByTestId('crop-apply-btn').click();
          await box.waitFor({ state: 'hidden' });
        }
        if (fixture !== 'loaded-photo') {
          assert.ok(await page.getByTestId('timeline-track-header').count() >= 2, `${name}: hidden tracks`);
        }
        if (name === 'landscape' && fixture !== 'loaded-photo') {
          const stage = await page.getByTestId('preview-stage-region').boundingBox();
          const timeline = await page.getByTestId('timeline-region').boundingBox();
          assert.ok(stage && timeline && timeline.x >= stage.x + stage.width - 1, 'Landscape timeline must sit alongside the preview');
          assert.ok(timeline.height >= 200, 'Landscape timeline must have room for tracks');
        }
        assert.deepEqual(errors, [], `${name}/${fixture}: browser errors`);
        console.log(`PASS ${name} / ${fixture}`);
      }
    } finally {
      await context.close();
    }
  }
  // Exercise the real engine, not just fixture layout. Verify decoded export dimensions.
  const live = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  try {
    const page = await live.newPage();
    await page.goto(`${url}/?home=0`);
    await page.getByTestId('main-editor-ui').waitFor();
    const png = await page.evaluate(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      ctx.fillStyle = '#ef2200';
      ctx.fillRect(0, 0, 640, 360);
      ctx.fillStyle = '#18d45c';
      ctx.fillRect(160, 30, 320, 300);
      return canvas.toDataURL('image/png').split(',')[1];
    });
    await page.locator('input[aria-label="Import media files"]').setInputFiles({
      name: 'geometry-test.png', mimeType: 'image/png', buffer: Buffer.from(png, 'base64'),
    });
    await page.getByTestId('mode-photo').click();
    const crop = page.getByRole('button', { name: 'Toggle crop mode' });
    await crop.waitFor();
    await page.waitForFunction(() => !document.querySelector('[aria-label="Toggle crop mode"]')?.disabled);
    await crop.click();
    await page.getByTestId('crop-toolbar').getByRole('button', { name: '9:16', exact: true }).click();
    await page.getByTestId('crop-apply-btn').click();
    await page.getByTestId('topbar-export-btn').click();
    await page.getByRole('button', { name: /Start PNG Export/i }).click();
    const img = page.getByTestId('export-inline-preview').locator('img');
    await img.waitFor({ timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="export-inline-preview"] img')?.naturalWidth > 0);
    const dims = await img.evaluate((element) => ({ width: element.naturalWidth, height: element.naturalHeight }));
    assert.ok(Math.abs(dims.width / dims.height - 9 / 16) < 0.01, `Incorrect decoded crop: ${JSON.stringify(dims)}`);
    await page.getByRole('button', { name: 'Close dialog' }).click();
    await page.getByRole('button', { name: 'Rotate +90 degrees' }).click();
    await page.getByTestId('topbar-export-btn').click();
    await page.getByRole('combobox', { name: 'Export resolution' }).selectOption('1080x1920');
    await page.getByRole('combobox', { name: 'Export resolution' }).selectOption('custom');
    const exportPanel = page.getByTestId('export-panel-content');
    const widthInput = exportPanel.getByRole('spinbutton', { name: 'Width', exact: true });
    const heightInput = exportPanel.getByRole('spinbutton', { name: 'Height', exact: true });
    await widthInput.fill('');
    await widthInput.pressSequentially('540');
    assert.equal(await widthInput.inputValue(), '540');
    assert.equal(await heightInput.inputValue(), '1920', 'Aspect lock must wait until editing finishes');
    await widthInput.press('Enter');
    assert.equal(await heightInput.inputValue(), '960');
    await widthInput.fill('1080');
    await widthInput.press('Enter');
    assert.equal(await heightInput.inputValue(), '1920');
    await page.getByRole('button', { name: /Start PNG Export/i }).click();
    await img.waitFor({ timeout: 20000 });
    await page.waitForFunction(() => document.querySelector('[data-testid="export-inline-preview"] img')?.naturalWidth === 1080);
    assert.deepEqual(await img.evaluate((element) => ({ width: element.naturalWidth, height: element.naturalHeight })), { width: 1080, height: 1920 });
    console.log('PASS real photo crop and rotated custom-size PNG export');
  } finally {
    await live.close();
  }
} finally {
  await browser?.close();
  server.kill();
}
