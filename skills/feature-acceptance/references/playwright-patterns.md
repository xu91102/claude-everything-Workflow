# Playwright 示例

沿用项目现有目录和驱动。以下路径、选择器和服务只演示写法。执行和取证遵循 [E2E 要求](e2e-testing.md)。

## 组织与等待

项目无约定时，可把页面操作放在 `pages/ItemsPage.ts`，用例放在 `tests/e2e/items.spec.ts`。先监听对应请求再触发动作，并等待页面显示正确结果。

```typescript
import { expect, test, type Page } from '@playwright/test'

class ItemsPage {
  constructor(private readonly page: Page) {}

  async search(query: string) {
    const [result] = await Promise.all([
      this.page.waitForResponse(response => {
        const url = new URL(response.url())
        return url.pathname === '/api/search' && url.searchParams.get('q') === query
      }),
      this.page.getByRole('searchbox').fill(query),
    ])
    expect(result.ok()).toBe(true)
  }
}

test('search shows matching items', async ({ page }) => {
  await page.goto('/items')
  await new ItemsPage(page).search('test')
  await expect(page.getByTestId('item-card').first()).toContainText(/test/i)
})

test('search shows an empty result', async ({ page }) => {
  await page.goto('/items')
  await new ItemsPage(page).search('xyznonexistent123')
  await expect(page.getByTestId('no-results')).toBeVisible()
  await expect(page.getByTestId('item-card')).toHaveCount(0)
})
```

## 配置与 CI

先查项目配置。下例使用独立本地服务，有部署环境时分别设置目标地址和启动方式，避免启动或复用错误实例。

```typescript
import { defineConfig, devices } from '@playwright/test'

const baseURL = 'http://localhost:3000'
export default defineConfig({
  testDir: './tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  reporter: [['html'], ['junit', { outputFile: 'playwright-results.xml' }]],
  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    video: 'retain-on-failure',
  },
  projects: [
    { name: 'chromium', use: devices['Desktop Chrome'] },
    { name: 'firefox', use: devices['Desktop Firefox'] },
    { name: 'webkit', use: devices['Desktop Safari'] },
    { name: 'mobile-chrome', use: devices['Pixel 5'] },
  ],
  webServer: { command: 'npm run dev', url: baseURL, reuseExistingServer: false },
})
```

在 CI 中沿用现有安装、浏览器准备和测试步骤。失败也保存脱敏后的报告和制品，按项目要求限制访问和保留期限。截图可用 `page.screenshot({ path, fullPage: true })` 或 `locator.screenshot({ path })`。报告列出失败用例、命令、日志、截图、视频和 trace 路径。

## 偶发失败

用 `npx playwright test tests/e2e/items.spec.ts --repeat-each=10 --retries=0` 观察首次失败率。
先排查请求监听顺序、动画期间的可操作性和共享状态。用定位器和可观察结果等待。
保留原始失败及每次重试。依项目流程隔离不稳定用例时记录原因、关联问题和复测条件，跳过和重试成功均不能证明故障已修复。

## 受控测试

钱包连接可用 `context.addInitScript` 模拟账户和链返回值，断言展示地址，标明模拟范围。
涉及交易时只在已授权的隔离测试环境使用测试账户，先断言预览，再监听模拟响应并核对结果。
缺少隔离或授权则停止。模拟结果不能当作真实产品流程通过。
