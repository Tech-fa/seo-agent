import { createRouter, createWebHistory } from 'vue-router';
import AgentsView from '../views/agents/AgentsView.vue';
import ApprovalsView from '../views/approvals/ApprovalsView.vue';
import HomeView from '../views/home/HomeView.vue';
import InstanceView from '../views/instances/InstanceView.vue';
import SettingsView from '../views/SettingsView.vue';
import TasksView from '../views/tasks/TasksView.vue';
import WorkspaceView from '../views/WorkspaceView.vue';

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', name: 'home', component: HomeView },
    {
      path: '/workspaces/:id',
      name: 'workspace',
      component: WorkspaceView,
      props: true,
    },
    {
      path: '/instances/:id',
      name: 'instance',
      component: InstanceView,
      props: true,
    },
    { path: '/agents', name: 'agents', component: AgentsView },
    { path: '/tasks', name: 'tasks', component: TasksView },
    { path: '/approvals', name: 'approvals', component: ApprovalsView },
    { path: '/settings', name: 'settings', component: SettingsView },
  ],
});