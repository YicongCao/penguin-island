import { chromium, expect, test } from '@playwright/test';

test('WebGL 不可用时给出可读提示而不是空白画布', async () => {
  test.setTimeout(60_000);
  const browser = await chromium.launch({
    args: [
      '--disable-webgl',
      '--disable-gpu',
      '--disable-3d-apis',
      '--disable-software-rasterizer',
    ],
  });
  try {
    const page = await browser.newPage();
    const errors: string[] = [];
    page.on('pageerror', (error) => errors.push(error.message));
    await page.goto('http://127.0.0.1:4173', { waitUntil: 'domcontentloaded' });
    await expect
      .poll(
        async () =>
          page.locator('canvas#voyage').evaluate((element) => element.dataset.screen ?? ''),
        { timeout: 20_000 },
      )
      .toBe('unsupported');
    const text = await page.locator('body').innerText();
    expect(text).toMatch(/WebGL|3D|浏览器|图形|渲染/i);
    expect(errors).toEqual([]);
  } finally {
    await browser.close();
  }
});
