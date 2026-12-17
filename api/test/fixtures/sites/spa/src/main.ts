import { createApp } from 'vue';
import { createRouter, createWebHistory } from 'vue-router';
import Home from './pages/Home.vue';
import About from './pages/About.vue';
const routes = [
  { path: '/', component: Home, meta: { title: 'SPA Home', description: 'Home route' } },
  { path: '/about', component: About, meta: { title: 'SPA About', description: 'About route' } },
];
const router = createRouter({ history: createWebHistory(), routes });
createApp({ template: '<router-view />' }).use(router).mount('#app');
