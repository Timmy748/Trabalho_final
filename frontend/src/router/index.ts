import {
  createRouter,
  createWebHistory,
  type Router,
  type RouteRecordRaw,
  type RouterHistory,
} from 'vue-router';
import AccessPlaceholderPage from '@/pages/AccessPlaceholderPage.vue';
import CoursesCatalogPage from '@/pages/CoursesCatalogPage.vue';
import LessonPage from '@/pages/LessonPage.vue';
import PlansPage from '@/pages/PlansPage.vue';
import ProfilePage from '@/pages/ProfilePage.vue';

export const routes: readonly RouteRecordRaw[] = [
  {
    path: '/',
    redirect: '/cursos',
  },
  {
    path: '/cursos',
    name: 'courses',
    component: CoursesCatalogPage,
  },
  {
    path: '/cursos/:courseSlug',
    name: 'course-lesson',
    component: LessonPage,
  },
  {
    path: '/aulas/:lessonSlug',
    name: 'lesson',
    component: LessonPage,
  },
  {
    path: '/planos',
    name: 'plans',
    component: PlansPage,
  },
  {
    path: '/perfil',
    redirect: '/perfil/conta',
  },
  {
    path: '/perfil/conta',
    name: 'profile-account',
    component: ProfilePage,
    meta: { profileTab: 'account' },
    props: { initialTab: 'account' },
  },
  {
    path: '/perfil/preferencias',
    name: 'profile-preferences',
    component: ProfilePage,
    meta: { profileTab: 'preferences' },
    props: { initialTab: 'preferences' },
  },
  {
    path: '/entrar',
    name: 'access',
    component: AccessPlaceholderPage,
  },
  {
    path: '/:pathMatch(.*)*',
    redirect: '/cursos',
  },
];

export function createAppRouter(history?: RouterHistory): Router {
  return createRouter({
    history: history ?? createWebHistory(),
    routes: [...routes],
  });
}
