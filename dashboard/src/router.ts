import { createRouter, createWebHashHistory } from 'vue-router';
import { live } from './data/source.ts';
import ApprovalsView from './views/ApprovalsView.vue';
import DecidedView from './views/DecidedView.vue';
import EmailsView from './views/EmailsView.vue';
import EmailView from './views/EmailView.vue';
import HomeView from './views/HomeView.vue';
import ScoresView from './views/ScoresView.vue';

// Hash URLs need no server rules on a static host.
export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    // The welcome page and the report card talk about the demo's made-up emails.
    ...(live
      ? [{ path: '/', redirect: '/approve' }]
      : [
          { path: '/', component: HomeView, meta: { title: 'Welcome' } },
          { path: '/report', component: ScoresView, meta: { title: 'Report card' } },
        ]),
    { path: '/approve', component: ApprovalsView, meta: { title: 'To approve' } },
    { path: '/sent', component: DecidedView, props: { kind: 'approved' }, meta: { title: 'Sent' } },
    { path: '/rejected', component: DecidedView, props: { kind: 'rejected' }, meta: { title: 'Rejected' } },
    { path: '/emails', component: EmailsView, meta: { title: 'All emails' } },
    { path: '/emails/:id', component: EmailView, props: true, meta: { title: 'One email' } },
    { path: '/:rest(.*)*', redirect: '/' },
  ],
  scrollBehavior: () => ({ top: 0 }),
});

router.afterEach((to) => {
  document.title = `${String(to.meta.title ?? '')} | Inbox Triage`;
});
