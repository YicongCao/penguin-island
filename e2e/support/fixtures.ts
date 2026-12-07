import { expect, test as base } from '@playwright/test';

export const test = base.extend<{ runtimeErrors: string[] }>({
  runtimeErrors: async ({ page }, use) => {
    const errors: string[] = [];
    page.on('pageerror', (error) => {
      errors.push(error.stack ?? error.message);
    });
    await use(errors);
    expect(errors, 'page must not throw uncaught runtime errors').toEqual([]);
  },
});

export { expect };
