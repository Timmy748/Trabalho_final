import { mount } from '@vue/test-utils';
import { createMemoryHistory, createRouter } from 'vue-router';
import { describe, expect, it } from 'vitest';
import { BookStack, Map } from 'kubai-icons-vue/line';
import SegmentedTabButton from '@/components/atoms/SegmentedTabButton.vue';
import UserAvatar from '@/components/atoms/UserAvatar.vue';
import AppHeader from '@/components/molecules/AppHeader.vue';
import ContentSwitch from '@/components/molecules/ContentSwitch.vue';

function createTestRouter() {
  return createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/cursos' },
      { path: '/cursos', component: { template: '<div />' } },
      { path: '/planos', component: { template: '<div />' } },
      { path: '/entrar', component: { template: '<div />' } },
      { path: '/perfil/conta', component: { template: '<div />' } },
    ],
  });
}

describe('AppHeader', () => {
  it('renders course context, identity link to /cursos, and active Cursos nav link', async () => {
    const router = createTestRouter();
    await router.push('/cursos');
    await router.isReady();

    const wrapper = mount(AppHeader, {
      props: {
        title: 'Álgebra Linear',
        subtitle: 'Vetores e Espaços',
        activeRoute: 'courses',
        isAuthenticated: true,
        username: 'Ada',
      },
      global: { plugins: [router] },
    });

    expect(wrapper.classes()).toContain('c-app-header');

    const identity = wrapper.get('.c-app-header__identity');
    expect(identity.attributes('href')).toBe('/cursos');
    expect(wrapper.get('.c-app-header__title').text()).toBe('Álgebra Linear');
    expect(wrapper.get('.c-app-header__subtitle').text()).toBe('Vetores e Espaços');

    const navLinks = wrapper.findAll('.c-nav-link');
    expect(navLinks).toHaveLength(2);
    expect(navLinks[0]?.text()).toBe('Cursos');
    expect(navLinks[0]?.attributes('href')).toBe('/cursos');
    expect(navLinks[0]?.classes()).toContain('is-active');
    expect(navLinks[0]?.attributes('data-kubai-trigger')).toBeDefined();
    expect(navLinks[0]?.findComponent(BookStack).exists()).toBe(true);
    expect(navLinks[0]?.findComponent(BookStack).props('variant')).toBe('fill');
    expect(navLinks[0]?.findComponent(BookStack).props('trigger')).toBe('parent');
    expect(navLinks[1]?.text()).toBe('planos');
    expect(navLinks[1]?.attributes('href')).toBe('/planos');
    expect(navLinks[1]?.classes()).not.toContain('is-active');
    expect(navLinks[1]?.findComponent(Map).exists()).toBe(true);
    expect(navLinks[1]?.findComponent(Map).props('variant')).toBe('fill');
    expect(navLinks[1]?.findComponent(Map).props('trigger')).toBe('parent');
  });

  it('renders user context, omits subtitle when absent, and highlights active planos or profile routes', async () => {
    const router = createTestRouter();
    await router.push('/planos');
    await router.isReady();

    const wrapper = mount(AppHeader, {
      props: {
        title: 'Ada Lovelace',
        subtitle: 'Plano Pro',
        activeRoute: 'plans',
        isAuthenticated: true,
      },
      global: { plugins: [router] },
    });

    expect(wrapper.get('.c-app-header__title').text()).toBe('Ada Lovelace');
    expect(wrapper.get('.c-app-header__subtitle').text()).toBe('Plano Pro');

    const navLinks = wrapper.findAll('.c-nav-link');
    expect(navLinks[0]?.classes()).not.toContain('is-active');
    expect(navLinks[1]?.classes()).toContain('is-active');
    expect(wrapper.get('.c-app-header__avatar-frame').classes()).not.toContain('is-active');

    await wrapper.setProps({
      subtitle: null,
      activeRoute: 'profile',
    });

    expect(wrapper.find('.c-app-header__subtitle').exists()).toBe(false);
    expect(wrapper.get('.c-app-header__avatar-frame').classes()).toContain('is-active');
  });

  it('renders subtle Entrar link when unauthenticated and hides it when authenticated', async () => {
    const router = createTestRouter();
    await router.push('/cursos');
    await router.isReady();

    const wrapper = mount(AppHeader, {
      props: {
        title: 'Cursos',
        isAuthenticated: false,
      },
      global: { plugins: [router] },
    });

    const loginLink = wrapper.find('.c-app-header__login-link');
    expect(loginLink.exists()).toBe(true);
    expect(loginLink.text()).toBe('Entrar');
    expect(loginLink.attributes('href')).toBe('/entrar');

    await wrapper.setProps({ isAuthenticated: true });
    expect(wrapper.find('.c-app-header__login-link').exists()).toBe(false);
  });

  it('renders UserAvatar fallback or image inside avatar frame linking to /perfil/conta', async () => {
    const router = createTestRouter();
    await router.push('/cursos');
    await router.isReady();

    const wrapper = mount(AppHeader, {
      props: {
        title: 'Cálculo I',
        username: 'Carlos',
        avatarSrc: null,
        isAuthenticated: true,
      },
      global: { plugins: [router] },
    });

    const avatarFrame = wrapper.get('.c-app-header__avatar-frame');
    expect(avatarFrame.attributes('href')).toBe('/perfil/conta');

    const avatar = wrapper.getComponent(UserAvatar);
    expect(avatar.classes()).toContain('is-fallback');
    expect(avatar.find('.kubai-icon-user').exists()).toBe(true);

    await wrapper.setProps({ avatarSrc: 'https://example.com/carlos.png' });

    expect(avatar.classes()).toContain('has-image');
    const img = avatar.get('img.c-user-avatar__image');
    expect(img.attributes('src')).toBe('https://example.com/carlos.png');

    await wrapper.setProps({ avatarSrc: '/assets/carlos.png' });
    expect(avatar.get('img.c-user-avatar__image').attributes('src')).toBe(
      'http://localhost:3000/assets/carlos.png',
    );
  });
});

describe('ContentSwitch', () => {
  it('renders video active state with .is-video and emits update:modelValue when switching to text', async () => {
    const wrapper = mount(ContentSwitch, {
      props: {
        modelValue: 'video',
      },
    });

    expect(wrapper.classes()).toContain('c-content-switch');
    expect(wrapper.classes()).toContain('is-video');
    expect(wrapper.classes()).not.toContain('is-text');
    expect(wrapper.classes()).not.toContain('has-no-video');

    const overlay = wrapper.get('.c-content-switch__overlay');
    expect(overlay.attributes('aria-hidden')).toBe('true');
    expect(overlay.attributes('style')).toContain('clip-path: inset(0 50% 0 0 round 999px)');

    const tabs = wrapper.findAllComponents(SegmentedTabButton);
    expect(tabs).toHaveLength(2);
    expect(tabs[0]?.props('label')).toBe('video');
    expect(tabs[0]?.props('active')).toBe(true);
    expect(tabs[1]?.props('label')).toBe('texto');
    expect(tabs[1]?.props('active')).toBe(false);

    await tabs[0]?.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toBeUndefined();

    await tabs[1]?.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toEqual([['text']]);
  });

  it('switches to .is-text and emits video when clicking video tab', async () => {
    const wrapper = mount(ContentSwitch, {
      props: {
        modelValue: 'text',
      },
    });

    expect(wrapper.classes()).toContain('is-text');
    expect(wrapper.classes()).not.toContain('is-video');

    const overlay = wrapper.get('.c-content-switch__overlay');
    expect(overlay.attributes('style')).toContain('clip-path: inset(0 0 0 50% round 999px)');

    const tabs = wrapper.findAllComponents(SegmentedTabButton);
    expect(tabs[0]?.props('active')).toBe(false);
    expect(tabs[1]?.props('active')).toBe(true);

    await tabs[0]?.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toEqual([['video']]);

    await wrapper.setProps({ modelValue: 'video' });
    expect(wrapper.classes()).toContain('is-video');
    expect(wrapper.classes()).not.toContain('is-text');
    expect(overlay.attributes('style')).toContain('clip-path: inset(0 50% 0 0 round 999px)');
  });

  it('applies .has-no-video when hasVideo is false while still allowing video selection', async () => {
    const wrapper = mount(ContentSwitch, {
      props: {
        modelValue: 'text',
        hasVideo: false,
      },
    });

    expect(wrapper.classes()).toContain('has-no-video');

    const tabs = wrapper.findAllComponents(SegmentedTabButton);
    await tabs[0]?.trigger('click');
    expect(wrapper.emitted('update:modelValue')).toEqual([['video']]);
  });
});
