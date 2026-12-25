import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  // The published app's own ID is set only on the computer that builds app files.
  appId: process.env.FOOD_LOG_APP_ID ?? 'com.example.foodlog',
  appName: 'Food Log',
  webDir: 'dist',
  android: {
    backgroundColor: '#D3E3FD',
    // Only for test builds on an emulator. The real app can't be inspected from outside.
    webContentsDebuggingEnabled: process.env.FOOD_LOG_TEST === '1',
  },
  ...(process.env.FOOD_LOG_TEST === '1' && { server: { cleartext: true } }),
  plugins: {
    // Updates are checked and applied by src/services/updates.ts. The empty addresses stop the
    // plugin contacting its maker, so nothing is reported to anyone.
    CapacitorUpdater: { autoUpdate: false, updateUrl: '', statsUrl: '', channelUrl: '', httpsOnly: process.env.FOOD_LOG_TEST !== '1' },
  },
}

export default config
