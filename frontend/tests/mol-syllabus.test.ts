import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import DifficultyBadge from '@/components/atoms/DifficultyBadge.vue';
import CourseModuleGroup from '@/components/molecules/CourseModuleGroup.vue';
import LessonListItem from '@/components/molecules/LessonListItem.vue';

describe('LessonListItem', () => {
  it('renders lesson title, fallback thumbnail, video indicator, and icon-only DifficultyBadge', () => {
    const wrapper = mount(LessonListItem, {
      props: {
        title: 'Introdução ao Vue 3',
        slug: 'introducao-vue-3',
        difficulty: 'fácil',
      },
    });

    expect(wrapper.element instanceof HTMLButtonElement).toBe(true);
    expect(wrapper.classes()).toContain('c-lesson-item');
    expect(wrapper.classes()).not.toContain('is-active');
    expect(wrapper.classes()).not.toContain('is-completed');
    expect(wrapper.classes()).not.toContain('is-compact');
    expect(wrapper.find('.c-lesson-item__title').text()).toBe('Introdução ao Vue 3');

    const img = wrapper.find('.c-lesson-item__thumbnail-image');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toBeTruthy();

    expect(wrapper.find('.kubai-icon-video').exists()).toBe(true);
    expect(wrapper.find('.kubai-icon-video').attributes('data-variant')).toBe('fill');
    expect(wrapper.find('.kubai-icon-check').exists()).toBe(false);
    expect(wrapper.attributes('data-kubai-trigger')).toBeDefined();

    const badge = wrapper.findComponent(DifficultyBadge);
    expect(badge.exists()).toBe(true);
    expect(badge.props('showLabel')).toBe(false);
    expect(badge.classes()).not.toContain('has-label');
    expect(badge.attributes('aria-label')).toBe('fácil');
  });

  it('applies active, completed, and compact state classes with Check icon and durationLabel', () => {
    const wrapper = mount(LessonListItem, {
      props: {
        title: 'Reatividade Profunda',
        slug: 'reatividade-profunda',
        difficulty: 'intermediário',
        thumbnailUrl: '/assets/thumb.jpg',
        active: true,
        completed: true,
        durationLabel: '12 min',
        compact: true,
      },
    });

    expect(wrapper.classes()).toContain('is-active');
    expect(wrapper.classes()).toContain('is-completed');
    expect(wrapper.classes()).toContain('is-compact');
    expect(wrapper.attributes('aria-current')).toBe('true');
    expect(wrapper.find('.c-lesson-item__thumbnail-image').attributes('src')).toBe(
      'http://localhost:3000/assets/thumb.jpg',
    );
    expect(wrapper.find('.kubai-icon-check').exists()).toBe(true);
    expect(wrapper.find('.kubai-icon-check').attributes('data-variant')).toBe('fill');
    expect(wrapper.find('.kubai-icon-video').exists()).toBe(false);
    expect(wrapper.find('.c-lesson-item__duration').text()).toBe('12 min');
  });

  it('emits select with the lesson slug when clicked', async () => {
    const wrapper = mount(LessonListItem, {
      props: {
        title: 'Composables',
        slug: 'composables-avancados',
        difficulty: 'difícil',
      },
    });

    await wrapper.trigger('click');

    expect(wrapper.emitted('select')).toEqual([['composables-avancados']]);
  });
});

describe('CourseModuleGroup', () => {
  const sampleLessons = [
    {
      id: 1,
      title: 'Aula 01 - Fundamentos',
      slug: 'aula-01-fundamentos',
      difficulty: 'fácil',
      isFree: true,
      completed: true,
      readingDuration: 8,
    },
    {
      id: 2,
      title: 'Aula 02 - Componentes',
      slug: 'aula-02-componentes',
      difficulty: 'intermediário',
      isFree: false,
      active: false,
      readingDuration: 15,
    },
    {
      id: 3,
      title: 'Aula 03 - Padrões',
      slug: 'aula-03-padroes',
      difficulty: 'difícil',
      isFree: false,
      active: true,
    },
  ] as const;

  it('renders default layout class, module title, and all lesson items', () => {
    const wrapper = mount(CourseModuleGroup, {
      props: {
        title: 'Módulo 1: Base',
        lessons: sampleLessons,
        activeLessonSlug: 'aula-02-componentes',
      },
    });

    expect(wrapper.classes()).toContain('c-module-group');
    expect(wrapper.classes()).toContain('is-default');
    expect(wrapper.classes()).not.toContain('is-one-column');
    expect(wrapper.find('.c-module-group__title').text()).toBe('Módulo 1: Base');

    const items = wrapper.findAllComponents(LessonListItem);
    expect(items).toHaveLength(3);
    expect(items[0]?.classes()).toContain('is-completed');
    expect(items[0]?.classes()).not.toContain('is-active');
    expect(items[0]?.classes()).not.toContain('is-compact');
    expect(items[0]?.props('durationLabel')).toBe('8 min');
    expect(items[1]?.classes()).toContain('is-active');
    expect(items[2]?.classes()).toContain('is-active');
  });

  it('renders one-column layout class and passes compact mode to lesson items', () => {
    const wrapper = mount(CourseModuleGroup, {
      props: {
        title: 'Módulo Lateral',
        lessons: sampleLessons,
        layout: 'one-column',
      },
    });

    expect(wrapper.classes()).toContain('is-one-column');
    expect(wrapper.classes()).not.toContain('is-default');

    const items = wrapper.findAllComponents(LessonListItem);
    expect(items).toHaveLength(3);
    for (const item of items) {
      expect(item.classes()).toContain('is-compact');
    }
  });

  it('emits selectLesson with clicked lesson slug', async () => {
    const wrapper = mount(CourseModuleGroup, {
      props: {
        title: 'Módulo Interativo',
        lessons: sampleLessons,
      },
    });

    const items = wrapper.findAllComponents(LessonListItem);
    await items[1]?.trigger('click');

    expect(wrapper.emitted('selectLesson')).toEqual([['aula-02-componentes']]);
  });
});
