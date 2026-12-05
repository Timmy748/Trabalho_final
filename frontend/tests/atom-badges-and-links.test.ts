import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it } from 'vitest';
import { BookStack } from 'kubai-icons-vue/line';
import DifficultyBadge from '@/components/atoms/DifficultyBadge.vue';
import NavLink from '@/components/atoms/NavLink.vue';
import TagChip from '@/components/atoms/TagChip.vue';
import UserAvatar from '@/components/atoms/UserAvatar.vue';

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', component: { template: '<div />' } },
      { path: '/courses', component: { template: '<div />' } },
      { path: '/profile', component: { template: '<div />' } },
    ],
  });
}

describe('DifficultyBadge', () => {
  it('renders easy variant and Diamond icon for fácil', () => {
    const wrapper = mount(DifficultyBadge, {
      props: { difficulty: 'fácil' },
    });

    expect(wrapper.classes()).toContain('c-difficulty-badge');
    expect(wrapper.classes()).toContain('is-easy');
    expect(wrapper.classes()).toContain('has-label');
    expect(wrapper.attributes('data-kubai-trigger')).toBeDefined();
    expect(wrapper.text()).toContain('fácil');
    const icon = wrapper.find('.kubai-icon-diamond');
    expect(icon.exists()).toBe(true);
    expect(icon.attributes('data-variant')).toBe('fill');
  });

  it('renders medium variant and Pentagon icon for intermediário', () => {
    const wrapper = mount(DifficultyBadge, {
      props: { difficulty: 'intermediário' },
    });

    expect(wrapper.classes()).toContain('is-medium');
    expect(wrapper.classes()).toContain('has-label');
    expect(wrapper.text()).toContain('intermediário');
    expect(wrapper.find('.kubai-icon-pentagon').exists()).toBe(true);
  });

  it('renders hard variant and Hexagon icon for difícil', () => {
    const wrapper = mount(DifficultyBadge, {
      props: { difficulty: 'difícil' },
    });

    expect(wrapper.classes()).toContain('is-hard');
    expect(wrapper.classes()).toContain('has-label');
    expect(wrapper.text()).toContain('difícil');
    expect(wrapper.find('.kubai-icon-hexagon').exists()).toBe(true);
  });

  it('hides the text label when showLabel is false', () => {
    const wrapper = mount(DifficultyBadge, {
      props: { difficulty: 'difícil', showLabel: false },
    });

    expect(wrapper.classes()).toContain('is-hard');
    expect(wrapper.classes()).not.toContain('has-label');
    expect(wrapper.find('.c-difficulty-badge__label').exists()).toBe(false);
    expect(wrapper.attributes('aria-label')).toBe('difícil');
    expect(wrapper.find('.kubai-icon-hexagon').exists()).toBe(true);
  });
});

describe('TagChip', () => {
  it('renders a non-interactive span with default tone', async () => {
    const wrapper = mount(TagChip, {
      props: { label: 'Vue' },
    });

    expect(wrapper.element instanceof HTMLSpanElement).toBe(true);
    expect(wrapper.classes()).toContain('c-tag-chip');
    expect(wrapper.classes()).not.toContain('is-strong');
    expect(wrapper.classes()).not.toContain('is-active');
    expect(wrapper.classes()).not.toContain('is-interactive');
    expect(wrapper.text()).toBe('Vue');

    await wrapper.trigger('click');
    expect(wrapper.emitted('click')).toBeUndefined();
  });

  it('applies strong tone and active state classes', () => {
    const wrapper = mount(TagChip, {
      props: {
        label: 'TypeScript',
        tone: 'strong',
        active: true,
      },
    });

    expect(wrapper.classes()).toContain('is-strong');
    expect(wrapper.classes()).toContain('is-active');
  });

  it('renders a button and emits click when interactive', async () => {
    const wrapper = mount(TagChip, {
      props: {
        label: 'Design',
        interactive: true,
        active: true,
      },
    });

    expect(wrapper.element instanceof HTMLButtonElement).toBe(true);
    expect(wrapper.attributes('type')).toBe('button');
    expect(wrapper.attributes('aria-pressed')).toBe('true');
    expect(wrapper.classes()).toContain('is-interactive');

    await wrapper.trigger('click');
    expect(wrapper.emitted('click')).toHaveLength(1);
  });
});

describe('NavLink', () => {
  it('renders label and inactive state by default', async () => {
    const router = createTestRouter();
    await router.push('/');
    await router.isReady();

    const wrapper = mount(NavLink, {
      props: { label: 'Cursos', to: '/courses' },
      global: { plugins: [router] },
    });

    expect(wrapper.element instanceof HTMLAnchorElement).toBe(true);
    expect(wrapper.attributes('href')).toBe('/courses');
    expect(wrapper.classes()).toContain('c-nav-link');
    expect(wrapper.classes()).not.toContain('is-active');
    expect(wrapper.attributes('aria-current')).toBeUndefined();
    expect(wrapper.text()).toBe('Cursos');
  });

  it('applies .is-active when active is true', async () => {
    const router = createTestRouter();
    await router.push('/courses');
    await router.isReady();

    const wrapper = mount(NavLink, {
      props: { label: 'Perfil', to: '/profile', active: true },
      global: { plugins: [router] },
    });

    expect(wrapper.classes()).toContain('c-nav-link');
    expect(wrapper.classes()).toContain('is-active');
    expect(wrapper.attributes('data-kubai-trigger')).toBeDefined();
    expect(wrapper.attributes('aria-current')).toBe('page');
    expect(wrapper.text()).toBe('Perfil');
  });

  it('renders optional #icon slot next to label', async () => {
    const router = createTestRouter();
    await router.push('/');
    await router.isReady();

    const wrapper = mount(NavLink, {
      props: { label: 'Cursos', to: '/courses' },
      slots: {
        icon: '<BookStack :size="16" variant="fill" trigger="parent" />',
      },
      global: {
        plugins: [router],
        components: { BookStack },
      },
    });

    expect(wrapper.classes()).toContain('has-icon');
    expect(wrapper.attributes('data-kubai-trigger')).toBeDefined();
    expect(wrapper.find('.c-nav-link__icon').exists()).toBe(true);
    expect(wrapper.find('.kubai-icon-book-stack').exists()).toBe(true);
    expect(wrapper.text()).toBe('Cursos');
  });
});

describe('UserAvatar', () => {
  it('renders image state when src is provided', () => {
    const wrapper = mount(UserAvatar, {
      props: {
        src: 'https://example.com/avatar.png',
        alt: 'Foto de perfil',
        username: 'Ana',
      },
    });

    expect(wrapper.classes()).toContain('c-user-avatar');
    expect(wrapper.classes()).toContain('has-image');
    expect(wrapper.classes()).not.toContain('is-fallback');

    const img = wrapper.find('img.c-user-avatar__image');
    expect(img.exists()).toBe(true);
    expect(img.attributes('src')).toBe('https://example.com/avatar.png');
    expect(img.attributes('alt')).toBe('Foto de perfil');
    expect(wrapper.find('.kubai-icon-user').exists()).toBe(false);
  });

  it('renders fallback User icon when src is null', () => {
    const wrapper = mount(UserAvatar, {
      props: {
        src: null,
        username: 'Carlos',
      },
    });

    expect(wrapper.classes()).toContain('c-user-avatar');
    expect(wrapper.classes()).toContain('is-fallback');
    expect(wrapper.classes()).not.toContain('has-image');
    expect(wrapper.attributes('role')).toBe('img');
    expect(wrapper.attributes('aria-label')).toBe('Carlos');
    expect(wrapper.find('img').exists()).toBe(false);

    const icon = wrapper.find('.kubai-icon-user');
    expect(icon.exists()).toBe(true);
    expect(icon.attributes('data-variant')).toBe('fill');
    expect(icon.attributes('width')).toBe('24');
    expect(icon.attributes('height')).toBe('24');
    expect(wrapper.attributes('data-kubai-trigger')).toBeDefined();
  });
});
