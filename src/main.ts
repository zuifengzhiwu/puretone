import '@/polyfills/setupGlobals';
import { createApp } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import router from './router';
import './styles/apple-music.css';
import './styles/tv-focus.css';
import { installTvFocus } from './composables/useTvFocus';

const app = createApp(App);
app.use(createPinia());
app.use(router);
app.mount('#app');
installTvFocus();
