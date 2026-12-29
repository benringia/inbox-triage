import '@fontsource-variable/bricolage-grotesque';
import '@fontsource-variable/source-sans-3';
import { createApp } from 'vue';
import App from './App.vue';
import { router } from './router.ts';
import './style.css';

createApp(App).use(router).mount('#app');
