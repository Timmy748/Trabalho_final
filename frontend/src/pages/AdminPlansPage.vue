<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { Check, ChevronLeft, Pencil, Plus, Trash } from 'kubai-icons-vue/line';
import BaseButton from '@/components/atoms/BaseButton.vue';
import BaseInput from '@/components/atoms/BaseInput.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import AdminShell from '@/components/molecules/AdminShell.vue';
import {
  useDeletePlan,
  useDeletePlanCourse,
  useGetCourses,
  useGetPlanById,
  useGetPlans,
  usePatchPlan,
  usePostPlan,
  usePostPlanCourses,
} from '@/composables/api';
import { isApiClientError, type CourseDto, type PlanDto } from '@/types/api';
import { formatCurrencyBRL } from '@/utils/formatters';

interface FeedbackMessage {
  tone: 'success' | 'error';
  message: string;
}

const getPlansOp = useGetPlans();
const getPlanByIdOp = useGetPlanById();
const postPlanOp = usePostPlan();
const patchPlanOp = usePatchPlan();
const deletePlanOp = useDeletePlan();
const postPlanCoursesOp = usePostPlanCourses();
const deletePlanCourseOp = useDeletePlanCourse();
const getCoursesOp = useGetCourses();

const planName = ref('');
const planValueInput = ref('');
const nameError = ref<string | null>(null);
const valueError = ref<string | null>(null);
const formFeedback = ref<FeedbackMessage | null>(null);
const listFeedback = ref<FeedbackMessage | null>(null);
const editingPlanId = ref<number | null>(null);
const initialLinkedCourseIds = ref<number[]>([]);
const selectedCourseIds = ref<number[]>([]);
const confirmingDeletePlanId = ref<number | null>(null);
const loadingPlanDetailId = ref<number | null>(null);
const deletingPlanId = ref<number | null>(null);
const isSubmittingForm = ref(false);
const courseCountByPlanId = ref<Record<number, number>>({});

const isEditing = computed(() => editingPlanId.value !== null);
const plans = computed<readonly PlanDto[]>(() => getPlansOp.data.value ?? []);
const courses = computed<readonly CourseDto[]>(() => getCoursesOp.data.value?.courses ?? []);
const isLoadingPlans = computed(() => getPlansOp.isLoading.value && plans.value.length === 0);
const plansLoadError = computed(() => getPlansOp.error.value?.message ?? null);
const isLoadingCourses = computed(() => getCoursesOp.isLoading.value && courses.value.length === 0);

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

function formatValueForInput(value: number): string {
  return formatCurrencyBRL(value, { includeSymbol: false });
}

function formatPlanMeta(plan: PlanDto): string {
  const linkedCount = courseCountByPlanId.value[plan.id];
  if (linkedCount !== undefined) {
    return linkedCount === 1 ? '1 curso vinculado' : `${linkedCount} cursos vinculados`;
  }
  return `Plano #${plan.id}`;
}

function isCourseSelected(courseId: number): boolean {
  return selectedCourseIds.value.includes(courseId);
}

function toggleCourseSelection(courseId: number): void {
  if (selectedCourseIds.value.includes(courseId)) {
    selectedCourseIds.value = selectedCourseIds.value.filter((id) => id !== courseId);
    return;
  }
  selectedCourseIds.value = [...selectedCourseIds.value, courseId];
}

function resetFormToCreate(): void {
  editingPlanId.value = null;
  planName.value = '';
  planValueInput.value = '';
  nameError.value = null;
  valueError.value = null;
  initialLinkedCourseIds.value = [];
  selectedCourseIds.value = [];
}

function validateForm(): { name: string; value: number } | null {
  const trimmedName = planName.value.trim();
  const parsedValue = parsePriceInput(planValueInput.value);

  nameError.value = trimmedName.length === 0 ? 'Informe o nome do plano.' : null;
  valueError.value = parsedValue === null ? 'Informe um valor válido.' : null;

  if (trimmedName.length === 0 || parsedValue === null) {
    return null;
  }
  return { name: trimmedName, value: parsedValue };
}

async function loadPlans(): Promise<void> {
  try {
    await getPlansOp.execute();
  } catch {
    return;
  }
}

async function loadCourses(): Promise<void> {
  try {
    await getCoursesOp.execute();
  } catch {
    return;
  }
}

async function handleSubmitForm(): Promise<void> {
  if (isSubmittingForm.value) {
    return;
  }
  formFeedback.value = null;
  const validated = validateForm();
  if (validated === null) {
    return;
  }

  isSubmittingForm.value = true;
  try {
    if (editingPlanId.value === null) {
      await postPlanOp.execute({
        name: validated.name,
        value: validated.value,
      });
      resetFormToCreate();
      formFeedback.value = {
        tone: 'success',
        message: 'Plano criado com sucesso.',
      };
      await loadPlans();
      return;
    }

    const targetPlanId = editingPlanId.value;
    await patchPlanOp.execute(targetPlanId, {
      name: validated.name,
      value: validated.value,
    });

    const initialSet = new Set(initialLinkedCourseIds.value);
    const selectedSet = new Set(selectedCourseIds.value);
    const addedCourseIds = selectedCourseIds.value.filter((id) => !initialSet.has(id));
    const removedCourseIds = initialLinkedCourseIds.value.filter((id) => !selectedSet.has(id));

    if (addedCourseIds.length > 0) {
      await postPlanCoursesOp.execute(targetPlanId, { course_ids: addedCourseIds });
    }
    for (const courseId of removedCourseIds) {
      await deletePlanCourseOp.execute(targetPlanId, courseId);
    }

    courseCountByPlanId.value = {
      ...courseCountByPlanId.value,
      [targetPlanId]: selectedCourseIds.value.length,
    };
    resetFormToCreate();
    formFeedback.value = {
      tone: 'success',
      message: 'Plano atualizado com sucesso.',
    };
    await loadPlans();
  } catch (error: unknown) {
    formFeedback.value = {
      tone: 'error',
      message: isApiClientError(error) ? error.message : 'Não foi possível salvar o plano.',
    };
  } finally {
    isSubmittingForm.value = false;
  }
}

async function handleStartEdit(plan: PlanDto): Promise<void> {
  if (loadingPlanDetailId.value !== null) {
    return;
  }
  formFeedback.value = null;
  listFeedback.value = null;
  confirmingDeletePlanId.value = null;
  nameError.value = null;
  valueError.value = null;
  loadingPlanDetailId.value = plan.id;

  try {
    const details = await getPlanByIdOp.execute(plan.id);
    if (courses.value.length === 0) {
      await loadCourses();
    }
    editingPlanId.value = details.id;
    planName.value = details.name;
    planValueInput.value = formatValueForInput(details.value);
    const linkedIds = details.courses.map((course) => course.id);
    initialLinkedCourseIds.value = linkedIds;
    selectedCourseIds.value = [...linkedIds];
    courseCountByPlanId.value = {
      ...courseCountByPlanId.value,
      [details.id]: linkedIds.length,
    };
  } catch (error: unknown) {
    listFeedback.value = {
      tone: 'error',
      message: isApiClientError(error)
        ? error.message
        : 'Não foi possível carregar os detalhes do plano.',
    };
  } finally {
    loadingPlanDetailId.value = null;
  }
}

function handleCancelEdit(): void {
  formFeedback.value = null;
  resetFormToCreate();
}

function requestDeletePlan(planId: number): void {
  listFeedback.value = null;
  confirmingDeletePlanId.value = planId;
}

function cancelDeletePlan(): void {
  confirmingDeletePlanId.value = null;
}

async function confirmDeletePlan(plan: PlanDto): Promise<void> {
  if (deletingPlanId.value !== null) {
    return;
  }
  deletingPlanId.value = plan.id;
  listFeedback.value = null;

  try {
    await deletePlanOp.execute(plan.id);
    confirmingDeletePlanId.value = null;
    if (editingPlanId.value === plan.id) {
      resetFormToCreate();
    }
    listFeedback.value = {
      tone: 'success',
      message: 'Plano excluído com sucesso.',
    };
    await loadPlans();
  } catch (error: unknown) {
    confirmingDeletePlanId.value = null;
    listFeedback.value = {
      tone: 'error',
      message: isApiClientError(error) ? error.message : 'Não foi possível excluir o plano.',
    };
  } finally {
    deletingPlanId.value = null;
  }
}

onMounted(() => {
  void Promise.all([loadPlans(), loadCourses()]);
});
</script>

<template>
  <AdminShell active-tab="plans">
    <div class="p-admin-plans">
      <section class="p-admin-plans__form-column" aria-labelledby="admin-plans-form-heading">
        <div class="p-admin-plans__header">
          <HeadingText
            id="admin-plans-form-heading"
            as="h1"
            size="heading"
            weight="medium"
          >
            Planos
          </HeadingText>
          <p class="p-admin-plans__mode-label">
            {{ isEditing ? 'Editar plano' : 'Criar plano' }}
          </p>
        </div>

        <form class="p-admin-plans__form" novalidate @submit.prevent="handleSubmitForm">
          <BaseInput
            id="admin-plan-name"
            v-model="planName"
            label="nome"
            placeholder="Ex: Vitalício"
            :error="nameError"
            :disabled="isSubmittingForm"
            @update:model-value="nameError = null"
          />

          <BaseInput
            id="admin-plan-value"
            v-model="planValueInput"
            label="valor"
            placeholder="Ex: 1997,99"
            :error="valueError"
            :disabled="isSubmittingForm"
            @update:model-value="valueError = null"
          />

          <fieldset v-if="isEditing" class="p-admin-plans__courses-fieldset">
            <legend class="p-admin-plans__courses-legend">Cursos vinculados</legend>

            <p v-if="isLoadingCourses" class="p-admin-plans__hint">Carregando cursos...</p>
            <p v-else-if="courses.length === 0" class="p-admin-plans__hint">
              Nenhum curso disponível para vincular.
            </p>
            <div v-else class="p-admin-plans__courses-list">
              <label
                v-for="course in courses"
                :key="course.id"
                class="p-admin-plans__course-option"
                :class="{ 'is-checked': isCourseSelected(course.id) }"
              >
                <input
                  type="checkbox"
                  class="p-admin-plans__course-checkbox"
                  :checked="isCourseSelected(course.id)"
                  :disabled="isSubmittingForm"
                  @change="toggleCourseSelection(course.id)"
                />
                <span class="p-admin-plans__course-name">{{ course.name }}</span>
              </label>
            </div>
          </fieldset>

          <p
            v-if="formFeedback"
            class="p-admin-plans__feedback"
            :class="`is-${formFeedback.tone}`"
            :role="formFeedback.tone === 'error' ? 'alert' : 'status'"
          >
            {{ formFeedback.message }}
          </p>

          <div v-if="isEditing" class="p-admin-plans__edit-actions">
            <BaseButton
              variant="tertiary"
              label="voltar"
              icon-position="left"
              :disabled="isSubmittingForm"
              @click="handleCancelEdit"
            >
              <template #icon>
                <ChevronLeft :size="16" color="currentColor" variant="fill" trigger="parent" />
              </template>
            </BaseButton>

            <BaseButton
              type="submit"
              variant="primary"
              label="salvar"
              :loading="isSubmittingForm"
              :disabled="isSubmittingForm"
            >
              <template #icon>
                <Check :size="16" color="currentColor" variant="fill" trigger="parent" />
              </template>
            </BaseButton>
          </div>

          <div v-else class="p-admin-plans__create-actions">
            <BaseButton
              type="submit"
              variant="primary"
              label="criar"
              :loading="isSubmittingForm"
              :disabled="isSubmittingForm"
            >
              <template #icon>
                <Plus :size="16" color="currentColor" variant="fill" trigger="parent" />
              </template>
            </BaseButton>
          </div>
        </form>
      </section>

      <section class="p-admin-plans__list-column" aria-labelledby="admin-plans-list-heading">
        <HeadingText
          id="admin-plans-list-heading"
          as="h2"
          size="heading"
          weight="medium"
        >
          Planos Existentes
        </HeadingText>

        <p
          v-if="listFeedback"
          class="p-admin-plans__feedback"
          :class="`is-${listFeedback.tone}`"
          :role="listFeedback.tone === 'error' ? 'alert' : 'status'"
        >
          {{ listFeedback.message }}
        </p>

        <div v-if="isLoadingPlans" class="p-admin-plans__state" role="status">
          Carregando planos...
        </div>

        <div v-else-if="plansLoadError" class="p-admin-plans__state is-error" role="alert">
          <p>{{ plansLoadError }}</p>
          <BaseButton variant="tertiary" label="tentar novamente" @click="loadPlans" />
        </div>

        <div v-else-if="plans.length === 0" class="p-admin-plans__state">
          Nenhum plano cadastrado ainda.
        </div>

        <ul v-else class="p-admin-plans__cards">
          <li
            v-for="plan in plans"
            :key="plan.id"
            class="p-admin-plans__card"
            :class="{ 'is-editing': editingPlanId === plan.id }"
          >
            <div class="p-admin-plans__card-top">
              <div class="p-admin-plans__card-identity">
                <HeadingText as="h3" size="lead" weight="medium">
                  {{ plan.name }}
                </HeadingText>
                <span class="p-admin-plans__card-meta">{{ formatPlanMeta(plan) }}</span>
              </div>
              <span class="p-admin-plans__card-price">
                {{ formatCurrencyBRL(plan.value) }}
              </span>
            </div>

            <div class="p-admin-plans__card-actions">
              <BaseButton
                variant="tertiary"
                label="editar"
                :loading="loadingPlanDetailId === plan.id"
                :disabled="deletingPlanId === plan.id"
                @click="handleStartEdit(plan)"
              >
                <template #icon>
                  <Pencil :size="16" color="currentColor" variant="fill" trigger="parent" />
                </template>
              </BaseButton>

              <div
                v-if="confirmingDeletePlanId === plan.id"
                class="p-admin-plans__confirm-delete"
              >
                <button
                  type="button"
                  class="p-admin-plans__danger-button"
                  data-kubai-trigger
                  :disabled="deletingPlanId === plan.id"
                  @click="confirmDeletePlan(plan)"
                >
                  <span>confirmar exclusão?</span>
                  <Trash :size="16" color="currentColor" variant="fill" trigger="parent" />
                </button>
                <BaseButton
                  variant="tertiary"
                  label="cancelar"
                  :disabled="deletingPlanId === plan.id"
                  @click="cancelDeletePlan"
                />
              </div>

              <button
                v-else
                type="button"
                class="p-admin-plans__danger-button"
                data-kubai-trigger
                :disabled="deletingPlanId === plan.id"
                @click="requestDeletePlan(plan.id)"
              >
                <span>deletar</span>
                <Trash :size="16" color="currentColor" variant="fill" trigger="parent" />
              </button>
            </div>
          </li>
        </ul>
      </section>
    </div>
  </AdminShell>
</template>

<style scoped>
.p-admin-plans {
  display: grid;
  grid-template-columns: minmax(280px, 420px) minmax(0, 1fr);
  gap: var(--space-section);
  align-items: start;
}

.p-admin-plans__form-column,
.p-admin-plans__list-column {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
  min-width: 0;
}

.p-admin-plans__header {
  display: flex;
  flex-direction: column;
  gap: var(--space-tight);
}

.p-admin-plans__mode-label {
  margin: 0;
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  color: var(--text-secondary);
}

.p-admin-plans__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
}

.p-admin-plans__courses-fieldset {
  display: flex;
  flex-direction: column;
  gap: var(--space-element);
  margin: 0;
  padding: var(--space-control);
  border: var(--border-width-subtle) solid var(--border-subtle);
  border-radius: var(--radius-card);
  background-color: var(--surface-subtle);
}

.p-admin-plans__courses-legend {
  padding-inline: var(--space-tight);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  color: var(--text-secondary);
}

.p-admin-plans__courses-list {
  display: flex;
  flex-direction: column;
  gap: var(--space-compact);
  max-height: 240px;
  overflow-y: auto;
}

.p-admin-plans__course-option {
  display: flex;
  align-items: center;
  gap: var(--space-element);
  padding: var(--space-compact) var(--space-element);
  border-radius: var(--radius-chip);
  background-color: var(--surface-canvas);
  border: var(--border-width-subtle) solid var(--border-subtle);
  cursor: pointer;
  transition:
    border-color var(--duration-micro) var(--ease-hover),
    background-color var(--duration-micro) var(--ease-hover);
}

.p-admin-plans__course-option.is-checked {
  border-color: var(--accent-primary);
  background-color: var(--accent-soft);
}

.p-admin-plans__course-checkbox {
  accent-color: var(--accent-primary);
  width: 16px;
  height: 16px;
  cursor: pointer;
}

.p-admin-plans__course-name {
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  color: var(--text-primary);
}

.p-admin-plans__hint {
  margin: 0;
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--text-secondary);
}

.p-admin-plans__create-actions {
  display: flex;
  justify-content: flex-start;
  padding-top: var(--space-compact);
}

.p-admin-plans__edit-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-element);
  padding-top: var(--space-compact);
}

.p-admin-plans__feedback {
  margin: 0;
  padding: var(--space-element) var(--space-control);
  border-radius: var(--radius-chip);
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  font-weight: 500;
  line-height: var(--p-line-height-snug);
}

.p-admin-plans__feedback.is-success {
  background-color: var(--status-easy-bg);
  color: var(--status-easy-fg);
}

.p-admin-plans__feedback.is-error {
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
}

.p-admin-plans__state {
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

.p-admin-plans__state.is-error {
  background-color: var(--status-hard-bg);
  color: var(--status-danger);
}

.p-admin-plans__cards {
  display: flex;
  flex-direction: column;
  gap: var(--space-control);
  margin: 0;
  padding: 0;
  list-style: none;
}

.p-admin-plans__card {
  display: flex;
  flex-direction: column;
  gap: var(--space-card);
  padding: var(--space-card);
  border-radius: var(--radius-card);
  border: var(--border-width-subtle) solid var(--border-subtle);
  background-color: var(--surface-canvas);
  transition: border-color var(--duration-micro) var(--ease-hover);
}

.p-admin-plans__card.is-editing {
  border-color: var(--accent-primary);
}

.p-admin-plans__card-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-control);
}

.p-admin-plans__card-identity {
  display: flex;
  flex-direction: column;
  gap: var(--space-tight);
  min-width: 0;
}

.p-admin-plans__card-meta {
  font-family: var(--font-sans);
  font-size: var(--text-size-caption);
  color: var(--text-secondary);
}

.p-admin-plans__card-price {
  font-family: var(--font-sans);
  font-size: var(--text-size-lead);
  font-weight: 500;
  color: var(--text-primary);
  white-space: nowrap;
}

.p-admin-plans__card-actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: flex-end;
  gap: var(--space-element);
}

.p-admin-plans__confirm-delete {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: var(--space-compact);
}

.p-admin-plans__danger-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: var(--space-compact);
  padding: var(--space-control) var(--space-card);
  border: var(--border-width-subtle) solid transparent;
  border-radius: var(--radius-control);
  background-color: var(--status-danger);
  color: var(--text-on-accent);
  font-family: var(--font-sans);
  font-size: var(--text-size-body);
  font-weight: 500;
  line-height: var(--p-line-height-tight);
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color var(--duration-micro) var(--ease-hover),
    opacity var(--duration-micro) var(--ease-hover);
}

.p-admin-plans__danger-button:not(:disabled):hover {
  background-color: color-mix(in srgb, var(--status-danger) 88%, var(--p-color-black));
}

.p-admin-plans__danger-button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.p-admin-plans__danger-button:focus-visible {
  outline: var(--border-width-track) solid var(--status-danger);
  outline-offset: var(--p-border-2);
}

@media (max-width: 960px) {
  .p-admin-plans {
    grid-template-columns: minmax(0, 1fr);
    gap: var(--space-card);
  }
}
</style>
