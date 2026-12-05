import { computed, ref, type ComputedRef, type Ref } from 'vue';
import { useRouter } from 'vue-router';
import { useAuthSession, usePostAuthLogout } from '@/composables/api';
import { isApiClientError } from '@/types/api';

export type ProfileSideTabIcon =
  | 'account'
  | 'preferences'
  | 'plans'
  | 'courses'
  | 'students'
  | 'logout';

export type ProfileSideTabIntent = 'default' | 'danger';

export interface ProfileSideTabItem {
  id: string;
  label: string;
  icon: ProfileSideTabIcon;
  intent?: ProfileSideTabIntent | undefined;
}

export type AccountSidebarTabId =
  | 'account'
  | 'preferences'
  | 'plans'
  | 'courses'
  | 'students';

export type AccountSidebarActionId = AccountSidebarTabId | 'logout';

export interface AccountNavigation {
  readonly sidebarItems: ComputedRef<readonly ProfileSideTabItem[]>;
  readonly logoutError: Ref<string | null>;
  readonly isLoggingOut: ComputedRef<boolean>;
  readonly navigateSidebarTab: (tabId: string) => Promise<void>;
}

const TAB_ROUTES: Record<AccountSidebarTabId, string> = {
  account: '/perfil/conta',
  preferences: '/perfil/preferencias',
  plans: '/admin/planos',
  courses: '/admin/cursos',
  students: '/admin/alunos',
};

const BASE_TOP_ITEMS: readonly ProfileSideTabItem[] = [
  { id: 'account', label: 'conta', icon: 'account' },
  { id: 'preferences', label: 'preferencias', icon: 'preferences' },
];

const ADMIN_ITEMS: readonly ProfileSideTabItem[] = [
  { id: 'plans', label: 'planos', icon: 'plans' },
  { id: 'courses', label: 'cursos', icon: 'courses' },
  { id: 'students', label: 'alunos', icon: 'students' },
];

const LOGOUT_ITEM: ProfileSideTabItem = {
  id: 'logout',
  label: 'sair',
  icon: 'logout',
  intent: 'danger',
};

function isAccountSidebarTabId(tabId: string): tabId is AccountSidebarTabId {
  return Object.prototype.hasOwnProperty.call(TAB_ROUTES, tabId);
}

export function useAccountNavigation(): AccountNavigation {
  const session = useAuthSession();
  const logoutOp = usePostAuthLogout();
  const router = useRouter();
  const logoutError = ref<string | null>(null);

  const sidebarItems = computed<readonly ProfileSideTabItem[]>(() =>
    session.isAdmin.value
      ? [...BASE_TOP_ITEMS, ...ADMIN_ITEMS, LOGOUT_ITEM]
      : [...BASE_TOP_ITEMS, LOGOUT_ITEM],
  );

  async function navigateSidebarTab(tabId: string): Promise<void> {
    if (tabId === 'logout') {
      if (logoutOp.isLoading.value) {
        return;
      }
      logoutError.value = null;
      try {
        await logoutOp.execute();
        await router.push('/cursos');
      } catch (error: unknown) {
        logoutError.value = isApiClientError(error)
          ? error.message
          : 'Não foi possível encerrar a sessão.';
      }
      return;
    }

    if (!isAccountSidebarTabId(tabId)) {
      return;
    }

    const targetPath = TAB_ROUTES[tabId];
    if (router.currentRoute.value.path !== targetPath) {
      await router.push(targetPath);
    }
  }

  return {
    sidebarItems,
    logoutError,
    isLoggingOut: logoutOp.isLoading,
    navigateSidebarTab,
  };
}
