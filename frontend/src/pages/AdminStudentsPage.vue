<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
} from 'kubai-icons-vue/line';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import TagChip from '@/components/atoms/TagChip.vue';
import UserAvatar from '@/components/atoms/UserAvatar.vue';
import AdminShell from '@/components/molecules/AdminShell.vue';
import {
  resolveAssetUrl,
  useGetPlans,
  useGetUserById,
  useGetUsers,
  usePatchUser,
  usePostUserPlan,
} from '@/composables/api';
import {
  isApiClientError,
  type ListUsersQuery,
  type PlanDto,
  type PublicUserDto,
  type UserRole,
  type UserWithActivePlanDto,
} from '@/types/api';
import { formatCurrencyBRL } from '@/utils/formatters';

type RoleFilter = 'all' | UserRole;
type ActiveFilter = 'all' | 'active' | 'inactive';

interface FeedbackMessage {
  tone: 'success' | 'error';
  message: string;
}

const PAGE_LIMIT = 9;
const SEARCH_DEBOUNCE_MS = 300;
const DATE_FORMATTER = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const getUsersOp = useGetUsers();
const getUserByIdOp = useGetUserById();
const patchUserOp = usePatchUser();
const postUserPlanOp = usePostUserPlan();
const getPlansOp = useGetPlans();

const searchQuery = ref('');
const roleFilter = ref<RoleFilter>('all');
const activeFilter = ref<ActiveFilter>('all');
const currentPage = ref(1);
const loadingUserId = ref<number | null>(null);
const listFeedback = ref<FeedbackMessage | null>(null);

const selectedUser = ref<UserWithActivePlanDto | null>(null);
const editRole = ref<UserRole>('student');
const editActive = ref(true);
const editFeedback = ref<FeedbackMessage | null>(null);

const selectedPlanId = ref<number | null>(null);
const paymentValueInput = ref('');
const durationDaysInput = ref('30');
const paymentValueError = ref<string | null>(null);
const durationDaysError = ref<string | null>(null);
const planFeedback = ref<FeedbackMessage | null>(null);

let searchTimer: ReturnType<typeof setTimeout> | null = null;

const users = computed<readonly PublicUserDto[]>(() => getUsersOp.data.value?.items ?? []);
const totalUsers = computed(() => getUsersOp.data.value?.total ?? 0);
const totalPages = computed(() => getUsersOp.data.value?.total_pages ?? 1);
const plans = computed<readonly PlanDto[]>(() => getPlansOp.data.value ?? []);
const isLoadingList = computed(() => getUsersOp.isLoading.value && users.value.length === 0);
const listLoadError = computed(() => getUsersOp.error.value?.message ?? null);

function buildUsersQuery(): ListUsersQuery {
  const trimmedSearch = searchQuery.value.trim();
  return {
    page: currentPage.value,
    limit: PAGE_LIMIT,
    ...(roleFilter.value !== 'all' ? { role: roleFilter.value } : {}),
    ...(activeFilter.value !== 'all' ? { active: activeFilter.value === 'active' } : {}),
    ...(trimmedSearch.length > 0 ? { search: trimmedSearch } : {}),
  };
}

function parsePriceInput(raw: string): number | null {
  const cleaned = raw.trim().replace(/^R\$\s*/i, '').replace(/\s+/g, '');
  if (cleaned.length === 0) {
    return null;
  }
  const normalized = cleaned.includes(',')
    ? cleaned.includes('.')
      ? cleaned.replace(/\./g, '').replace(',', '.')
      : cleaned.replace(',', '.')
    : cleaned;
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) {
    return null;
  }
  return Math.round(parsed * 100) / 100;
}

function parseDurationDaysInput(raw: string): number | null | 'invalid' {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed <= 0) {
    return 'invalid';
  }
  return parsed;
}

function formatExpirationDate(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return DATE_FORMATTER.format(parsed);
}

function syncPlanDefaults(user: UserWithActivePlanDto): void {
  const availablePlans = plans.value;
  if (availablePlans.length === 0) {
    selectedPlanId.value = null;
    paymentValueInput.value = '';
    return;
  }
  const activePlanMatch = user.active_plan
    ? availablePlans.find((plan) => plan.id === user.active_plan?.plan_id)
    : undefined;
  const fallbackPlan = activePlanMatch ?? availablePlans[0];
  if (fallbackPlan) {
    selectedPlanId.value = fallbackPlan.id;
    paymentValueInput.value = formatCurrencyBRL(fallbackPlan.value, { includeSymbol: false });
  }
}

async function loadUsers(): Promise<void> {
  try {
    await getUsersOp.execute(buildUsersQuery());
  } catch {
    return;
  }
}

async function loadPlans(): Promise<void> {
  try {
    await getPlansOp.execute();
  } catch {
    return;
  }
}

function clearSearchTimer(): void {
  if (searchTimer !== null) {
    clearTimeout(searchTimer);
    searchTimer = null;
  }
}

function handleSearchUpdate(nextValue: string): void {
  searchQuery.value = nextValue;
  currentPage.value = 1;
  clearSearchTimer();
  searchTimer = setTimeout(() => {
    searchTimer = null;
    void loadUsers();
  }, SEARCH_DEBOUNCE_MS);
}

function handleSearchSubmit(): void {
  clearSearchTimer();
  currentPage.value = 1;
  void loadUsers();
}

function handleRoleFilterChange(nextRole: RoleFilter): void {
  if (roleFilter.value === nextRole) {
    return;
  }
  clearSearchTimer();
  roleFilter.value = nextRole;
  currentPage.value = 1;
  void loadUsers();
}

function handleActiveFilterChange(nextActive: ActiveFilter): void {
  if (activeFilter.value === nextActive) {
    return;
  }
  clearSearchTimer();
  activeFilter.value = nextActive;
  currentPage.value = 1;
  void loadUsers();
}

function handlePageChange(nextPage: number): void {
  if (nextPage < 1 || nextPage > totalPages.value || nextPage === currentPage.value) {
    return;
  }
  currentPage.value = nextPage;
  void loadUsers();
}

async function handleOpenStudent(user: PublicUserDto): Promise<void> {
  if (loadingUserId.value !== null) {
    return;
  }
  listFeedback.value = null;
  editFeedback.value = null;
  planFeedback.value = null;
  paymentValueError.value = null;
  durationDaysError.value = null;
  loadingUserId.value = user.id;

  try {
    const [detail] = await Promise.all([
      getUserByIdOp.execute(user.id),
      plans.value.length === 0 ? loadPlans() : Promise.resolve(),
    ]);
    selectedUser.value = detail;
    editRole.value = detail.role;
    editActive.value = detail.active;
    durationDaysInput.value = '30';
    syncPlanDefaults(detail);
  } catch (error: unknown) {
    listFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível carregar os dados do aluno.',
    };
  } finally {
    loadingUserId.value = null;
  }
}

function handleBackToList(): void {
  selectedUser.value = null;
  editFeedback.value = null;
  planFeedback.value = null;
  paymentValueError.value = null;
  durationDaysError.value = null;
  void loadUsers();
}

function handlePlanSelectChange(): void {
  planFeedback.value = null;
  paymentValueError.value = null;
  const chosen = plans.value.find((plan) => plan.id === selectedPlanId.value);
  if (chosen) {
    paymentValueInput.value = formatCurrencyBRL(chosen.value, { includeSymbol: false });
  }
}

async function handleSaveUser(): Promise<void> {
  if (selectedUser.value === null || patchUserOp.isLoading.value) {
    return;
  }
  editFeedback.value = null;
  try {
    const updated = await patchUserOp.execute(selectedUser.value.id, {
      role: editRole.value,
      active: editActive.value,
    });
    selectedUser.value = {
      ...updated,
      active_plan: selectedUser.value.active_plan,
    };
    editFeedback.value = {
      tone: 'success',
      message: 'Permissões e status atualizados com sucesso.',
    };
    await loadUsers();
  } catch (error: unknown) {
    editFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível atualizar o aluno.',
    };
  }
}

async function handleAssignPlan(): Promise<void> {
  if (selectedUser.value === null || postUserPlanOp.isLoading.value) {
    return;
  }
  planFeedback.value = null;

  if (selectedPlanId.value === null) {
    planFeedback.value = {
      tone: 'error',
      message: 'Selecione um plano para atribuir.',
    };
    return;
  }

  const parsedValue = parsePriceInput(paymentValueInput.value);
  paymentValueError.value = parsedValue === null ? 'Informe um valor de pagamento válido.' : null;

  const parsedDuration = parseDurationDaysInput(durationDaysInput.value);
  durationDaysError.value =
    parsedDuration === 'invalid' ? 'Informe uma duração inteira positiva.' : null;

  if (parsedValue === null || parsedDuration === 'invalid') {
    return;
  }

  try {
    const assignedPlan = await postUserPlanOp.execute(selectedUser.value.id, {
      plan_id: selectedPlanId.value,
      payment_value: parsedValue,
      ...(parsedDuration !== null ? { duration_days: parsedDuration } : {}),
    });
    selectedUser.value = {
      ...selectedUser.value,
      active_plan: assignedPlan,
    };
    planFeedback.value = {
      tone: 'success',
      message: 'Plano atribuído com sucesso.',
    };
  } catch (error: unknown) {
    planFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível atribuir o plano.',
    };
  }
}

onMounted(() => {
  void Promise.all([loadUsers(), loadPlans()]);
});

onBeforeUnmount(() => {
  clearSearchTimer();
});
</script>

<template>
  <AdminShell active-tab="students">
    <div v-if="selectedUser === null" class="p-admin-students">
      <div class="p-admin-students__top">
        <div class="p-admin-students__title-group">
          <HeadingText as="h1" size="heading" weight="medium">
            Alunos
          </HeadingText>
          <span class="p-admin-students__count">
            {{ totalUsers }} {{ totalUsers === 1 ? 'usuário' : 'usuários' }}
          </span>
        </div>

        <form class="p-admin-students__search-form" @submit.prevent="handleSearchSubmit">
          <BaseInput
            id="admin-students-search"
            :model-value="searchQuery"
            type="search"
            placeholder="Buscar por nome ou email"
            @update:model-value="handleSearchUpdate"
          />
        </form>
      </div>

      <div class="p-admin-students__filters">
        <div class="p-admin-students__filter-group" role="group" aria-label="Filtrar por papel">
          <span class="p-admin-students__filter-label">Papel:</span>
          <TagChip
            label="todos"
            interactive
            :active="roleFilter === 'all'"
            @click="handleRoleFilterChange('all')"
          />
          <TagChip
            label="aluno"
            interactive
            :active="roleFilter === 'student'"
            @click="handleRoleFilterChange('student')"
          />
          <TagChip
            label="admin"
            interactive
            :active="roleFilter === 'admin'"
            @click="handleRoleFilterChange('admin')"
          />
        </div>

        <div class="p-admin-students__filter-group" role="group" aria-label="Filtrar por status">
          <span class="p-admin-students__filter-label">Status:</span>
          <TagChip
            label="todos"
            interactive
            :active="activeFilter === 'all'"
            @click="handleActiveFilterChange('all')"
          />
          <TagChip
            label="ativos"
            interactive
            :active="activeFilter === 'active'"
            @click="handleActiveFilterChange('active')"
          />
          <TagChip
            label="inativos"
            interactive
            :active="activeFilter === 'inactive'"
            @click="handleActiveFilterChange('inactive')"
          />
        </div>
      </div>

      <p
        v-if="listFeedback"
        class="p-admin-students__feedback"
        :class="`is-${listFeedback.tone}`"
        :role="listFeedback.tone === 'error' ? 'alert' : 'status'"
      >
        {{ listFeedback.message }}
      </p>

      <div v-if="isLoadingList" class="p-admin-students__state" role="status">
        Carregando alunos...
      </div>

      <div v-else-if="listLoadError" class="p-admin-students__state is-error" role="alert">
        <p>{{ listLoadError }}</p>
        <BaseButton variant="tertiary" label="tentar novamente" @click="loadUsers" />
      </div>

      <div v-else-if="users.length === 0" class="p-admin-students__state">
        Nenhum usuário encontrado para os filtros selecionados.
      </div>

      <ul v-else class="p-admin-students__grid">
        <li
          v-for="student in users"
          :key="student.id"
          class="p-admin-students__card"
        >
          <div class="p-admin-students__card-header">
            <UserAvatar
              :src="resolveAssetUrl(student.profile_picture)"
              :username="student.username"
              class="p-admin-students__avatar"
            />
            <div class="p-admin-students__card-info">
              <HeadingText as="h2" size="lead" weight="medium" class="p-admin-students__name">
                {{ student.username }}
              </HeadingText>
              <p class="p-admin-students__email">
                {{ student.email }}
              </p>
            </div>
            <div class="p-admin-students__tags">
              <TagChip :label="student.active ? 'ativo' : 'inativo'" />
              <TagChip
                :label="student.role === 'admin' ? 'admin' : 'aluno'"
                :tone="student.role === 'admin' ? 'strong' : 'default'"
              />
            </div>
          </div>

          <div class="p-admin-students__card-footer">
            <BaseButton
              variant="tertiary"
              label="editar"
              :loading="loadingUserId === student.id"
              @click="handleOpenStudent(student)"
            >
              <template #icon>
                <Pencil :size="16" color="currentColor" variant="fill" trigger="parent" />
              </template>
            </BaseButton>
          </div>
        </li>
      </ul>

      <nav
        v-if="totalPages > 1"
        class="p-admin-students__pagination"
        aria-label="Paginação de alunos"
      >
        <BaseButton
          variant="tertiary"
          label="anterior"
          icon-position="left"
          :disabled="currentPage <= 1 || getUsersOp.isLoading.value"
          @click="handlePageChange(currentPage - 1)"
        >
          <template #icon>
            <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
          </template>
        </BaseButton>

        <span class="p-admin-students__page-indicator">
          Página {{ currentPage }} de {{ totalPages }}
        </span>

        <BaseButton
          variant="tertiary"
          label="próximo"
          :disabled="currentPage >= totalPages || getUsersOp.isLoading.value"
          @click="handlePageChange(currentPage + 1)"
        >
          <template #icon>
            <ChevronRight :size="16" color="currentColor" variant="fill" trigger="parent" />
          </template>
        </BaseButton>
      </nav>
    </div>

    <div v-else class="p-admin-students-detail">
      <div class="p-admin-students-detail__summary">
        <UserAvatar
          :src="resolveAssetUrl(selectedUser.profile_picture)"
          :username="selectedUser.username"
          class="p-admin-students-detail__avatar"
        />

        <div class="p-admin-students-detail__identity">
          <HeadingText as="h1" size="heading" weight="medium">
            {{ selectedUser.username }}
          </HeadingText>
          <p class="p-admin-students-detail__email">
            {{ selectedUser.email }}
          </p>
          <div class="p-admin-students-detail__badges">
            <TagChip :label="selectedUser.active ? 'ativo' : 'inativo'" />
            <TagChip
              :label="selectedUser.role === 'admin' ? 'admin' : 'aluno'"
              :tone="selectedUser.role === 'admin' ? 'strong' : 'default'"
            />
          </div>
        </div>

        <div class="p-admin-students-detail__plan-badge">
          <span class="p-admin-students-detail__plan-label">Plano atual</span>
          <strong v-if="selectedUser.active_plan" class="p-admin-students-detail__plan-name">
            {{ selectedUser.active_plan.plan_name }}
          </strong>
          <span v-if="selectedUser.active_plan" class="p-admin-students-detail__plan-expiry">
            Expira em {{ formatExpirationDate(selectedUser.active_plan.expires_at) }}
          </span>
          <span v-else class="p-admin-students-detail__plan-empty">
            Sem plano ativo
          </span>
        </div>
      </div>

      <form class="p-admin-students-detail__form" novalidate @submit.prevent="handleSaveUser">
        <section class="p-admin-students-detail__section">
          <HeadingText as="h2" size="lead" weight="medium">
            Permissões e Status
          </HeadingText>

          <div class="p-admin-students-detail__fields">
            <div class="p-admin-students-detail__field">
              <label for="admin-student-role" class="p-admin-students-detail__label">
                papel
              </label>
              <select
                id="admin-student-role"
                v-model="editRole"
                class="p-admin-students-detail__select"
                :disabled="patchUserOp.isLoading.value"
              >
                <option value="student">aluno</option>
                <option value="admin">admin</option>
              </select>
            </div>

            <label class="p-admin-students-detail__toggle">
              <input
                v-model="editActive"
                type="checkbox"
                class="p-admin-students-detail__checkbox"
                :disabled="patchUserOp.isLoading.value"
              />
              <span>{{ editActive ? 'Conta ativa' : 'Conta inativa' }}</span>
            </label>
          </div>

          <p
            v-if="editFeedback"
            class="p-admin-students__feedback"
            :class="`is-${editFeedback.tone}`"
            :role="editFeedback.tone === 'error' ? 'alert' : 'status'"
          >
            {{ editFeedback.message }}
          </p>
        </section>

        <section class="p-admin-students-detail__section">
          <HeadingText as="h2" size="lead" weight="medium">
            Atribuir / Renovar Plano
          </HeadingText>

          <div v-if="plans.length === 0" class="p-admin-students__hint">
            Nenhum plano cadastrado para atribuição.
          </div>

          <div v-else class="p-admin-students-detail__plan-grid">
            <div class="p-admin-students-detail__field">
              <label for="admin-student-plan" class="p-admin-students-detail__label">
                plano
              </label>
              <select
                id="admin-student-plan"
                v-model.number="selectedPlanId"
                class="p-admin-students-detail__select"
                :disabled="postUserPlanOp.isLoading.value"
                @change="handlePlanSelectChange"
              >
                <option v-for="plan in plans" :key="plan.id" :value="plan.id">
                  {{ plan.name }} ({{ formatCurrencyBRL(plan.value) }})
                </option>
              </select>
            </div>

            <BaseInput
              id="admin-student-payment-value"
              v-model="paymentValueInput"
              label="valor pago"
              placeholder="Ex: 1997,99"
              :error="paymentValueError"
              :disabled="postUserPlanOp.isLoading.value"
              @update:model-value="paymentValueError = null"
            />

            <BaseInput
              id="admin-student-duration-days"
              v-model="durationDaysInput"
              label="duração (dias)"
              placeholder="Ex: 30"
              :error="durationDaysError"
              :disabled="postUserPlanOp.isLoading.value"
              @update:model-value="durationDaysError = null"
            />
          </div>

          <div class="p-admin-students-detail__plan-action">
            <BaseButton
              variant="secondary"
              label="atribuir plano"
              :loading="postUserPlanOp.isLoading.value"
              :disabled="plans.length === 0 || postUserPlanOp.isLoading.value"
              @click="handleAssignPlan"
            >
              <template #icon>
                <Plus :size="16" color="currentColor" variant="fill" trigger="parent" />
              </template>
            </BaseButton>
          </div>

          <p
            v-if="planFeedback"
            class="p-admin-students__feedback"
            :class="`is-${planFeedback.tone}`"
            :role="planFeedback.tone === 'error' ? 'alert' : 'status'"
          >
            {{ planFeedback.message }}
          </p>
        </section>

        <div class="p-admin-students-detail__footer">
          <BaseButton
            variant="tertiary"
            label="voltar"
            icon-position="left"
            :disabled="patchUserOp.isLoading.value || postUserPlanOp.isLoading.value"
            @click="handleBackToList"
          >
            <template #icon>
              <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
            </template>
          </BaseButton>

          <BaseButton
            type="submit"
            variant="primary"
            label="salvar"
            :loading="patchUserOp.isLoading.value"
            :disabled="patchUserOp.isLoading.value"
          >
            <template #icon>
              <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
            </template>
          </BaseButton>
        </div>
      </form>
    </div>
  </AdminShell>
</template>

<style scoped>
.p-admin-students {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-students__top {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-control);
}

.p-admin-students__title-group {
  display: flex;
  align-items: baseline;
  gap: var(--space-element);
}

.p-admin-students__count {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--text-secondary);
}

.p-admin-students__search-form {
  width: min(100%, 320px);
}

.p-admin-students__filters {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-card);
}

.p-admin-students__filter-group {
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: var(--space-compact);
}

.p-admin-students__filter-label {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  color: var(--text-secondary);
  white-space: nowrap;
}

.p-admin-students__grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-control);
  margin: 0;
  padding: 0;
  list-style: none;
}

.p-admin-students__card {
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  gap: var(--space-control);
  padding: var(--space-card);
  border-radius: var(--radius-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  background-color: var(--surface-canvas);
}

.p-admin-students__card-header {
  display: flex;
  align-items: flex-start;
  gap: var(--space-element);
}

.p-admin-students__avatar {
  width: 48px;
  height: 48px;
  flex-shrink: 0;
}

.p-admin-students__card-info {
  display: flex;
  flex-direction: column;
  gap: var(--space-tight);
  min-width: 0;
  flex: 1;
}

.p-admin-students__name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.p-admin-students__email {
  margin: 0;
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.p-admin-students__tags {
  display: flex;
  flex-direction: row;
  align-items: center;
  flex-wrap: nowrap;
  gap: var(--space-tight);
  flex-shrink: 0;
  white-space: nowrap;
}

.p-admin-students__card-footer {
  display: flex;
  justify-content: flex-end;
}

.p-admin-students__pagination {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-control);
  padding-top: var(--space-compact);
}

.p-admin-students__page-indicator {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  color: var(--text-secondary);
}

.p-admin-students__feedback {
  margin: 0;
  padding: var(--space-element) var(--space-control);
  border-radius: var(--radius-chip);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
}

.p-admin-students__feedback.is-success {
  background-color: var(--status-easy-bg);
  color: var(--status-easy-fg);
}

.p-admin-students__feedback.is-error {
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
}

.p-admin-students__state {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: var(--space-element);
  padding: var(--space-card);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
  color: var(--text-secondary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
}

.p-admin-students__state.is-error {
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
}

.p-admin-students__hint {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--text-secondary);
}

.p-admin-students-detail {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-students-detail__summary {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-card);
  padding: var(--space-card);
  border-radius: var(--radius-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  background-color: var(--surface-canvas);
}

.p-admin-students-detail__avatar {
  width: 64px;
  height: 64px;
  flex-shrink: 0;
}

.p-admin-students-detail__identity {
  display: flex;
  flex-direction: column;
  gap: var(--space-tight);
  flex: 1;
  min-width: 180px;
}

.p-admin-students-detail__email {
  margin: 0;
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  color: var(--text-secondary);
}

.p-admin-students-detail__badges {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-compact);
  padding-top: var(--space-tight);
}

.p-admin-students-detail__plan-badge {
  display: flex;
  flex-direction: column;
  gap: var(--space-tight);
  padding: var(--space-control);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
  min-width: 200px;
}

.p-admin-students-detail__plan-label {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--text-secondary);
}

.p-admin-students-detail__plan-name {
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 700;
  color: var(--text-primary);
}

.p-admin-students-detail__plan-expiry,
.p-admin-students-detail__plan-empty {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--text-secondary);
}

.p-admin-students-detail__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
}

.p-admin-students-detail__section {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
  padding: var(--space-card);
  border-radius: var(--radius-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  background-color: var(--surface-canvas);
}

.p-admin-students-detail__fields {
  display: flex;
  flex-wrap: nowrap;
  align-items: flex-end;
  gap: var(--space-card);
}

.p-admin-students-detail__field {
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
  min-width: 180px;
  flex: 1;
}

.p-admin-students-detail__label {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  color: var(--text-secondary);
}

.p-admin-students-detail__select {
  padding: var(--space-control);
  border: var(--border-width-track) solid transparent;
  border-radius: var(--radius-control);
  background-color: var(--surface-muted);
  color: var(--text-primary);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  line-height: var(--p-line-height-snug);
  outline: none;
  cursor: pointer;
}

.p-admin-students-detail__select:focus-visible {
  border-color: var(--accent-primary);
}

.p-admin-students-detail__toggle {
  display: inline-flex;
  align-items: center;
  gap: var(--space-element);
  padding: var(--space-control);
  border-radius: var(--radius-control);
  background-color: var(--surface-muted);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  color: var(--text-primary);
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
}

.p-admin-students-detail__checkbox {
  accent-color: var(--accent-primary);
  width: 18px;
  height: 18px;
  cursor: pointer;
}

.p-admin-students-detail__plan-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: var(--space-control);
  align-items: start;
}

.p-admin-students-detail__plan-action {
  display: flex;
  justify-content: flex-start;
}

.p-admin-students-detail__footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
}

@media (max-width: 1024px) {
  .p-admin-students__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .p-admin-students-detail__plan-grid {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 640px) {
  .p-admin-students__grid {
    grid-template-columns: minmax(0, 1fr);
  }

  .p-admin-students__filter-group,
  .p-admin-students-detail__fields {
    flex-wrap: wrap;
  }
}
</style>
