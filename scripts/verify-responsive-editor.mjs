/* global document */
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
} finally {
  await browser?.close();
  server.kill();
}
