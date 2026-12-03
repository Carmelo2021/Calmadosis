import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'com.calmadosis.app',
  appName: 'CalmaDosis',
  webDir: 'dist',
  android: {
    allowMixedContent: false,
    backgroundColor: '#F6F8F7',
  },
  plugins: {
    LocalNotifications: {
      smallIcon: 'ic_stat_icon_config_sample',
      iconColor: '#0F766E',
      sound: 'beep.wav',
    },
  },
};

export default config;
