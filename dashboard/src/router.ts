import { createRouter, createWebHashHistory } from 'vue-router';
import ApprovalsView from './views/ApprovalsView.vue';
import EmailsView from './views/EmailsView.vue';
import EmailView from './views/EmailView.vue';
import HomeView from './views/HomeView.vue';
import ScoresView from './views/ScoresView.vue';

// Hash URLs need no server rules on a static host.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: '/', component: HomeView, meta: { title: 'Start here' } },
    { path: '/approve', component: ApprovalsView, meta: { title: 'To approve' } },
    { path: '/emails', component: EmailsView, meta: { title: 'All emails' } },
    { path: '/emails/:id', component: EmailView, props: true, meta: { title: 'One email' } },
    { path: '/report', component: ScoresView, meta: { title: 'Report card' } },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
});

router.afterEach((to) => {
  document.title = `${String(to.meta.title ?? '')} | Inbox Triage`;
});
