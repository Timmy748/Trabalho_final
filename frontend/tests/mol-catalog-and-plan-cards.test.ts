import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import coverSample from '@/assets/figma/course-cover-sample.png';
import ContinueCourseCard from '@/components/molecules/ContinueCourseCard.vue';
import CourseCard from '@/components/molecules/CourseCard.vue';
import FaqAccordionItem from '@/components/molecules/FaqAccordionItem.vue';
import PlanCard, { type PlanFeature } from '@/components/molecules/PlanCard.vue';

describe('ContinueCourseCard', () => {
  it('renders course title, strong lesson TagChip, description, and emits continue with lessonSlug', async () => {
    const wrapper = mount(ContinueCourseCard, {
      props: {
        courseName: 'Vue 3 Avançado',
        courseSlug: 'vue-3-avancado',
        lessonTitle: 'Composição e Reatividade',
        lessonSlug: 'composicao-e-reatividade',
        description: 'Aprenda padrões avançados com Composition API.',
      },
    });

    expect(wrapper.classes()).toContain('c-continue-card');
    expect(wrapper.classes()).not.toContain('has-progress');
    expect(wrapper.attributes('data-course-slug')).toBe('vue-3-avancado');
    expect(wrapper.text()).toContain('Continuar Estudando - Vue 3 Avançado');
    expect(wrapper.text()).toContain('Aprenda padrões avançados com Composition API.');

    const lessonChip = wrapper.find('.c-tag-chip');
    expect(lessonChip.exists()).toBe(true);
    expect(lessonChip.classes()).toContain('is-strong');
    expect(lessonChip.text()).toBe('Composição e Reatividade');

    const cta = wrapper.get('button.c-button');
    expect(cta.classes()).toContain('is-primary');
    expect(cta.text()).toBe('continuar');

    await cta.trigger('click');
    expect(wrapper.emitted('continue')).toEqual([['composicao-e-reatividade']]);
  });

  it('renders clamped progress bar when completionPercentage is provided', () => {
    const wrapper = mount(ContinueCourseCard, {
      props: {
        courseName: 'TypeScript',
        courseSlug: 'typescript',
        lessonTitle: 'Generics',
        lessonSlug: 'generics',
        description: 'Tipagem genérica na prática.',
        completionPercentage: 112,
      },
    });

    expect(wrapper.classes()).toContain('has-progress');
    const progress = wrapper.get('[role="progressbar"]');
    expect(progress.attributes('aria-valuenow')).toBe('100');
    expect(progress.text()).toContain('100%');
  });
});

describe('CourseCard', () => {
  it('renders cover image, title, description, category chips, and emits select on click', async () => {
    const wrapper = mount(CourseCard, {
      props: {
        name: 'Front End Moderno',
        slug: 'front-end-moderno',
        description: 'Construa interfaces acessíveis e responsivas.',
        thumbnailUrl: 'https://cdn.example.com/cover.png',
        categories: ['front end', 'web', 'design'],
      },
    });

    expect(wrapper.classes()).toContain('c-course-card');
    expect(wrapper.classes()).toContain('has-categories');
    expect(wrapper.classes()).not.toContain('has-fallback-cover');

    const img = wrapper.get('img.c-course-card__cover');
    expect(img.attributes('src')).toBe('https://cdn.example.com/cover.png');
    expect(img.attributes('alt')).toBe('Front End Moderno');

    expect(wrapper.get('.c-course-card__title').text()).toBe('Front End Moderno');
    expect(wrapper.get('.c-course-card__description').text()).toBe(
      'Construa interfaces acessíveis e responsivas.',
    );

    const chips = wrapper.findAll('.c-tag-chip');
    expect(chips).toHaveLength(3);
    expect(chips.map((chip) => chip.text())).toEqual(['front end', 'web', 'design']);

    const cta = wrapper.get('button.c-button');
    expect(cta.classes()).toContain('is-secondary');
    expect(cta.text()).toBe('ver curso');

    await cta.trigger('click');
    expect(wrapper.emitted('select')).toEqual([['front-end-moderno']]);
  });

  it('falls back to course-cover-sample when thumbnailUrl is missing or fails to load', async () => {
    const missingWrapper = mount(CourseCard, {
      props: {
        name: 'Curso Sem Capa',
        slug: 'curso-sem-capa',
        description: 'Descrição do curso.',
        thumbnailUrl: null,
        categories: [],
      },
    });

    expect(missingWrapper.classes()).toContain('has-fallback-cover');
    expect(missingWrapper.classes()).not.toContain('has-categories');
    expect(missingWrapper.get('img.c-course-card__cover').attributes('src')).toBe(coverSample);

    const errorWrapper = mount(CourseCard, {
      props: {
        name: 'Curso Com Erro',
        slug: 'curso-com-erro',
        description: 'Descrição do curso.',
        thumbnailUrl: 'https://cdn.example.com/broken.png',
        categories: ['backend'],
      },
    });

    expect(errorWrapper.classes()).not.toContain('has-fallback-cover');
    await errorWrapper.get('img.c-course-card__cover').trigger('error');
    expect(errorWrapper.classes()).toContain('has-fallback-cover');
    expect(errorWrapper.get('img.c-course-card__cover').attributes('src')).toBe(coverSample);
  });
});

describe('PlanCard', () => {
  const allFeatures: readonly PlanFeature[] = [
    { icon: 'verified', text: 'Acesso Vitalício Ilimitado' },
    { icon: 'courses', text: 'Acesso a Todos os Cursos' },
    { icon: 'support', text: 'Suporte' },
    { icon: 'download', text: 'Download das aulas' },
  ];

  it('renders default variant, formatted price, kubai icons, and emits subscribe', async () => {
    const wrapper = mount(PlanCard, {
      props: {
        name: 'Basico',
        value: 497.99,
        features: allFeatures,
      },
    });

    expect(wrapper.classes()).toContain('c-plan-card');
    expect(wrapper.classes()).toContain('is-default');
    expect(wrapper.classes()).not.toContain('is-featured');
    expect(wrapper.get('.c-plan-card__title').text()).toBe('Basico');
    expect(wrapper.get('.c-plan-card__price').text()).toBe('497,99');

    expect(wrapper.find('.kubai-icon-badge-verified').exists()).toBe(true);
    expect(wrapper.find('.kubai-icon-layers').exists()).toBe(true);
    expect(wrapper.find('.kubai-icon-shield-check').exists()).toBe(true);
    expect(wrapper.find('.kubai-icon-download').exists()).toBe(true);
    expect(wrapper.find('.kubai-icon-badge-verified').attributes('data-variant')).toBe('fill');

    const cta = wrapper.get('button.c-button');
    expect(cta.classes()).toContain('is-primary');
    expect(cta.text()).toBe('assinar');

    await cta.trigger('click');
    expect(wrapper.emitted('subscribe')).toHaveLength(1);
  });

  it('renders featured and active variants and suppresses subscribe when disabled', async () => {
    const wrapper = mount(PlanCard, {
      props: {
        name: 'Vitalício',
        value: 1997.99,
        features: allFeatures,
        featured: true,
        activePlan: true,
        ctaLabel: 'plano atual',
        disabled: true,
      },
    });

    expect(wrapper.classes()).toContain('is-featured');
    expect(wrapper.classes()).not.toContain('is-default');
    expect(wrapper.classes()).toContain('is-active');
    expect(wrapper.classes()).toContain('is-disabled');
    expect(wrapper.get('.c-plan-card__price').text()).toBe('1.997,99');

    const cta = wrapper.get('button.c-button');
    expect(cta.text()).toBe('plano atual');
    expect(cta.attributes('disabled')).toBeDefined();
    expect(cta.find('.kubai-icon-check').exists()).toBe(true);

    await cta.trigger('click');
    expect(wrapper.emitted('subscribe')).toBeUndefined();
  });
});

describe('FaqAccordionItem', () => {
  it('starts closed by default and toggles open and closed on trigger click', async () => {
    const wrapper = mount(FaqAccordionItem, {
      props: {
        question: 'Como funciona a garantia?',
        answer: 'Você tem 7 dias para testar todos os cursos.',
      },
    });

    expect(wrapper.classes()).toContain('c-faq-item');
    expect(wrapper.classes()).not.toContain('is-open');

    const trigger = wrapper.get('button.c-faq-item__trigger');
    const panel = wrapper.get('.c-faq-item__panel');
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(trigger.attributes('data-kubai-trigger')).toBeDefined();
    expect(panel.attributes('aria-hidden')).toBe('true');
    expect(wrapper.find('.kubai-icon-chevron-down').exists()).toBe(true);
    expect(wrapper.find('.kubai-icon-chevron-down').attributes('data-variant')).toBe('fill');
    expect(wrapper.get('.c-faq-item__question').text()).toBe('Como funciona a garantia?');
    expect(wrapper.get('.c-faq-item__answer').text()).toBe(
      'Você tem 7 dias para testar todos os cursos.',
    );

    await trigger.trigger('click');
    expect(wrapper.classes()).toContain('is-open');
    expect(trigger.attributes('aria-expanded')).toBe('true');
    expect(panel.attributes('aria-hidden')).toBe('false');

    await trigger.trigger('click');
    expect(wrapper.classes()).not.toContain('is-open');
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(panel.attributes('aria-hidden')).toBe('true');
  });

  it('respects defaultOpen prop and updates when prop changes', async () => {
    const wrapper = mount(FaqAccordionItem, {
      props: {
        question: 'Posso cancelar quando quiser?',
        answer: 'Sim, o cancelamento pode ser feito a qualquer momento.',
        defaultOpen: true,
      },
    });

    expect(wrapper.classes()).toContain('is-open');
    expect(wrapper.get('button.c-faq-item__trigger').attributes('aria-expanded')).toBe('true');

    await wrapper.setProps({ defaultOpen: false });
    expect(wrapper.classes()).not.toContain('is-open');
    expect(wrapper.get('button.c-faq-item__trigger').attributes('aria-expanded')).toBe('false');
  });
});
