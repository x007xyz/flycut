import { createApp, watch, ref } from 'vue';
import { createPinia } from 'pinia';
import App from './App.vue';
import './assets/main.css';
import '@/assets/iconfont/iconfont.css';

import installIcon from '@/plugins/installIcon'; // icon 注册
import { router } from '@/plugins/installRouter'; // 路由注册

const app = createApp(App);

const pinia = createPinia();

app.use(pinia);
app.use(router);
app.use(installIcon);

app.mount('#vite-app');
