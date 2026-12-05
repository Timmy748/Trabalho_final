import {
  createRouter,
  createWebHistory,
  type Router,
  type RouteRecordRaw,
  type RouterHistory,
} from 'vue-router';
import { useAuthSession } from '@/composables/api';
import AccessPlaceholderPage from '@/pages/AccessPlaceholderPage.vue';
import AdminCourseCreatePage from '@/pages/AdminCourseCreatePage.vue';
import AdminCourseEditPage from '@/pages/AdminCourseEditPage.vue';
import AdminCoursesPage from '@/pages/AdminCoursesPage.vue';
import AdminLessonEditorPage from '@/pages/AdminLessonEditorPage.vue';
import AdminPlansPage from '@/pages/AdminPlansPage.vue';
import AdminStudentsPage from '@/pages/AdminStudentsPage.vue';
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
    path: '/admin',
    redirect: '/admin/cursos',
  },
  {
    path: '/admin/planos',
    name: 'admin-plans',
    component: AdminPlansPage,
    meta: { requiresAdmin: true },
  },
  {
    path: '/admin/cursos',
    name: 'admin-courses',
    component: AdminCoursesPage,
    meta: { requiresAdmin: true },
  },
  {
    path: '/admin/cursos/novo',
    name: 'admin-course-create',
    component: AdminCourseCreatePage,
    meta: { requiresAdmin: true },
  },
  {
    path: '/admin/cursos/:courseId',
    name: 'admin-course-edit',
    component: AdminCourseEditPage,
    meta: { requiresAdmin: true },
  },
  {
    path: '/admin/modulos/:moduleId/aulas/nova',
    name: 'admin-lesson-create',
    component: AdminLessonEditorPage,
    meta: { requiresAdmin: true },
  },
  {
    path: '/admin/aulas/:lessonId',
    name: 'admin-lesson-edit',
    component: AdminLessonEditorPage,
    meta: { requiresAdmin: true },
  },
  {
    path: '/admin/alunos',
    name: 'admin-students',
    component: AdminStudentsPage,
    meta: { requiresAdmin: true },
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
  const router = createRouter({
    history: history ?? createWebHistory(),
    routes: [...routes],
  });

  router.beforeEach(async (to) => {
    if (to.meta.requiresAdmin !== true) {
      return true;
    }

    const session = useAuthSession();
    if (!session.isAuthenticated.value) {
      await session.bootstrapSession();
    }

    if (!session.isAuthenticated.value) {
      return { path: '/entrar' };
    }

    if (!session.isAdmin.value) {
      return { path: '/cursos' };
    }

    return true;
  });

  return router;
}
