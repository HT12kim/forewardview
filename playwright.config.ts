import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  testMatch: '*.spec.ts',
  workers: 1,
  timeout: 35_000,
  use: { baseURL: 'http://127.0.0.1:5174', launchOptions: {
    executablePath: process.env.CITYSCOPE_CHROMIUM,
    args: ['--enable-webgl', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
  } },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 } } },
    { name: 'mobile', use: { ...devices['iPhone 13'], defaultBrowserType: 'chromium' } },
  ],
  webServer: {
    command: 'npm run dev -- --port 5174 --mode browser-test --bypass-lock',
    url: 'http://127.0.0.1:5174',
    reuseExistingServer: false,
    env: {
      PORT: '8788', OVERPASS_URL: '', ITS_API_KEY: '', ITS_TRAFFIC_KEY: '', NAVER_MAP_CLIENT_ID: '', NAVER_MAP_CLIENT_SECRET: '',
      NAVER_SEARCH_CLIENT_ID: '', NAVER_SEARCH_CLIENT_SECRET: '', VITE_NAVER_MAP_CLIENT_ID: '', VITE_NAVER_MAP_STYLE_ID: '', VITE_NAVER_MAP_DARK_STYLE_ID: '',
    },
  },
});
