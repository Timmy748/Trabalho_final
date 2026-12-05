import { mount } from '@vue/test-utils';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { nextTick } from 'vue';
import ProfileSideTabs, { type ProfileSideTabItem } from '@/components/molecules/ProfileSideTabs.vue';
import AvatarDropzone from '@/components/molecules/AvatarDropzone.vue';

const TAB_ITEMS: readonly ProfileSideTabItem[] = [
  { id: 'account', label: 'conta', icon: 'account' },
  { id: 'preferences', label: 'preferencias', icon: 'preferences' },
  { id: 'logout', label: 'sair', icon: 'logout', intent: 'danger' },
];

function createTestFile(name: string, type: string, size = 1024): File {
  const bytes = new Uint8Array(Math.min(size, 64));
  const file = new File([bytes], name, { type });
  Object.defineProperty(file, 'size', { value: size });
  return file;
}

describe('ProfileSideTabs', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('applies active, hover, and danger state classes and emits select on click', async () => {
    const wrapper = mount(ProfileSideTabs, {
      props: {
        items: TAB_ITEMS,
        activeId: 'account',
      },
    });

    const buttons = wrapper.findAll('button.c-profile-tabs__item');
    expect(buttons).toHaveLength(3);

    expect(buttons[0]?.attributes('data-kubai-trigger')).toBeDefined();
    expect(buttons[0]?.find('.kubai-icon-user').attributes('data-variant')).toBe('fill');
    expect(buttons[1]?.find('.kubai-icon-settings').attributes('data-variant')).toBe('fill');
    expect(buttons[2]?.find('.kubai-icon-door-open').attributes('data-variant')).toBe('fill');
    expect(buttons[0]?.classes()).toContain('is-active');
    expect(buttons[0]?.attributes('aria-current')).toBe('page');
    expect(buttons[1]?.classes()).not.toContain('is-active');
    expect(buttons[2]?.classes()).toContain('is-danger');

    await buttons[1]?.trigger('mouseenter');
    expect(buttons[1]?.classes()).toContain('is-hovered');

    await buttons[1]?.trigger('mouseleave');
    expect(buttons[1]?.classes()).not.toContain('is-hovered');

    await buttons[2]?.trigger('pointerenter');
    expect(buttons[2]?.classes()).toContain('is-hovered');
    expect(buttons[2]?.classes()).toContain('is-danger');

    await buttons[2]?.trigger('pointerleave');
    expect(buttons[2]?.classes()).not.toContain('is-hovered');

    await buttons[1]?.trigger('click');
    expect(wrapper.emitted('select')).toEqual([['preferences']]);
  });

  it('renders a Gaussian wave SVG path with cubic curves and shifts toward hovered tab', async () => {
    let rafQueue: FrameRequestCallback[] = [];
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
    vi.stubGlobal(
      'requestAnimationFrame',
      vi.fn((cb: FrameRequestCallback) => {
        rafQueue.push(cb);
        return rafQueue.length;
      }),
    );
    vi.stubGlobal('cancelAnimationFrame', vi.fn());

    const wrapper = mount(ProfileSideTabs, {
      props: {
        items: TAB_ITEMS,
        activeId: 'account',
      },
    });

    const basePath = wrapper.get('path.c-profile-tabs__track-base');
    const accentPath = wrapper.get('path.c-profile-tabs__track-accent');
    const initialD = basePath.attributes('d') ?? '';

    expect(initialD.startsWith('M ')).toBe(true);
    expect(initialD).toContain(' C ');
    expect(accentPath.attributes('d')).toBe(initialD);

    const buttons = wrapper.findAll('button.c-profile-tabs__item');
    await buttons[2]?.trigger('mouseenter');
    await nextTick();

    for (let i = 0; i < 40 && rafQueue.length > 0; i += 1) {
      const callbacks = rafQueue;
      rafQueue = [];
      for (const cb of callbacks) {
        cb(i * 16);
      }
      await nextTick();
    }

    const hoveredD = basePath.attributes('d') ?? '';
    expect(hoveredD).toContain(' C ');
    expect(hoveredD).not.toBe(initialD);

    const clipRect = wrapper.get('clipPath rect.c-profile-tabs__clip-rect');
    const initialClipY = Number(clipRect.attributes('y'));

    const listEl = wrapper.get('.c-profile-tabs__list');
    vi.spyOn(listEl.element, 'getBoundingClientRect').mockReturnValue({
      top: 0,
      left: 0,
      right: 160,
      bottom: 129,
      width: 160,
      height: 129,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });

    await listEl.trigger('pointermove', { clientY: 108 });
    await nextTick();
    for (let i = 0; i < 40 && rafQueue.length > 0; i += 1) {
      const callbacks = rafQueue;
      rafQueue = [];
      for (const cb of callbacks) {
        cb((i + 40) * 16);
      }
      await nextTick();
    }

    const pointerD = basePath.attributes('d') ?? '';
    expect(pointerD).toContain(' C ');
    expect(pointerD).not.toBe(initialD);

    await wrapper.setProps({ activeId: 'logout' });
    await nextTick();
    for (let i = 0; i < 60 && rafQueue.length > 0; i += 1) {
      const callbacks = rafQueue;
      rafQueue = [];
      for (const cb of callbacks) {
        cb((i + 80) * 16);
      }
      await nextTick();
    }

    const movedClipY = Number(wrapper.get('clipPath rect.c-profile-tabs__clip-rect').attributes('y'));
    expect(movedClipY).toBeGreaterThan(initialClipY);

    wrapper.unmount();
  });

  it('positions active clipPath relative to the list container even when list sits below a header offset', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));

    const itemsWithCourses: readonly ProfileSideTabItem[] = [
      { id: 'account', label: 'conta', icon: 'account' },
      { id: 'preferences', label: 'preferencias', icon: 'preferences' },
      { id: 'plans', label: 'planos', icon: 'plans' },
      { id: 'courses', label: 'cursos', icon: 'courses' },
      { id: 'students', label: 'alunos', icon: 'students' },
      { id: 'logout', label: 'sair', icon: 'logout', intent: 'danger' },
    ];

    const wrapper = mount(ProfileSideTabs, {
      props: {
        items: itemsWithCourses,
        activeId: 'courses',
      },
    });

    const listEl = wrapper.get('.c-profile-tabs__list').element;
    const buttons = wrapper.findAll('button.c-profile-tabs__item');

    vi.spyOn(listEl, 'getBoundingClientRect').mockReturnValue({
      top: 160,
      left: 40,
      right: 220,
      bottom: 376,
      width: 180,
      height: 216,
      x: 40,
      y: 160,
      toJSON: () => ({}),
    });

    buttons.forEach((btn, idx) => {
      vi.spyOn(btn.element, 'getBoundingClientRect').mockReturnValue({
        top: 160 + idx * 36,
        left: 40,
        right: 220,
        bottom: 160 + (idx + 1) * 36,
        width: 180,
        height: 36,
        x: 40,
        y: 160 + idx * 36,
        toJSON: () => ({}),
      });
    });

    await wrapper.setProps({ activeId: 'account' });
    await nextTick();
    await wrapper.setProps({ activeId: 'courses' });
    await nextTick();

    const rect = wrapper.get('clipPath rect.c-profile-tabs__clip-rect');
    const clipY = Number(rect.attributes('y'));
    const clipHeight = Number(rect.attributes('height'));
    expect(clipY).toBeGreaterThanOrEqual(0);
    expect(clipY + clipHeight).toBeLessThanOrEqual(216);
    expect(clipY).toBeCloseTo(115, 0);
    expect(wrapper.find('path.c-profile-tabs__track-accent').exists()).toBe(true);

    wrapper.unmount();
  });

  it('snaps SVG wave path immediately when prefers-reduced-motion is enabled', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));

    const wrapper = mount(ProfileSideTabs, {
      props: {
        items: TAB_ITEMS,
        activeId: 'account',
      },
    });

    const basePath = wrapper.get('path.c-profile-tabs__track-base');
    const initialD = basePath.attributes('d') ?? '';

    const buttons = wrapper.findAll('button.c-profile-tabs__item');
    await buttons[1]?.trigger('mouseenter');
    await nextTick();

    const updatedD = basePath.attributes('d') ?? '';
    expect(updatedD).toContain(' C ');
    expect(updatedD).not.toBe(initialD);
  });
});

describe('AvatarDropzone', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('renders drop prompt and toggles is-dragging on dragover and dragleave', async () => {
    const wrapper = mount(AvatarDropzone);
    const root = wrapper.get('.c-avatar-dropzone');

    expect(root.classes()).toContain('is-idle');
    expect(root.attributes('data-kubai-trigger')).toBeDefined();
    expect(wrapper.find('.kubai-icon-image-plus').attributes('data-variant')).toBe('fill');
    expect(wrapper.get('.c-avatar-dropzone__caption').text()).toBe(
      'Arraste ou selecione sua foto de perfil',
    );
    expect(wrapper.find('.c-avatar-dropzone__halo').exists()).toBe(true);

    await root.trigger('dragover');
    expect(root.classes()).toContain('is-dragging');

    await root.trigger('dragleave');
    expect(root.classes()).not.toContain('is-dragging');
    expect(root.classes()).toContain('is-idle');
    expect(root.attributes('data-kubai-trigger')).toBeDefined();
    expect(wrapper.find('.kubai-icon-image-plus').attributes('data-variant')).toBe('fill');
  });

  it('processes valid image file selection, emits events, and renders preview', async () => {
    const mockDataUrl = 'data:image/png;base64,iVBORw0KGgo=';

    class MockFileReader {
      result: string | ArrayBuffer | null = null;
      onload: (() => void) | null = null;
      onerror: (() => void) | null = null;

      readAsDataURL(): void {
        this.result = mockDataUrl;
        this.onload?.();
      }
    }

    vi.stubGlobal('FileReader', MockFileReader);

    const wrapper = mount(AvatarDropzone);
    const inputEl = wrapper.get('input.c-avatar-dropzone__input').element as HTMLInputElement;
    const validFile = createTestFile('avatar.png', 'image/png', 2048);

    Object.defineProperty(inputEl, 'files', {
      value: [validFile],
      configurable: true,
    });

    await wrapper.get('input.c-avatar-dropzone__input').trigger('change');
    await nextTick();

    expect(wrapper.emitted('fileSelected')).toEqual([[validFile]]);
    expect(wrapper.emitted('dataUrlReady')).toEqual([[mockDataUrl]]);

    const root = wrapper.get('.c-avatar-dropzone');
    expect(root.classes()).toContain('has-preview');
    expect(root.classes()).not.toContain('has-error');
    expect(wrapper.get('img.c-avatar-dropzone__preview').attributes('src')).toBe(mockDataUrl);
  });

  it('sets has-error for invalid MIME type or oversized file without emitting selection events', async () => {
    const wrapper = mount(AvatarDropzone);
    const root = wrapper.get('.c-avatar-dropzone');

    const invalidMimeFile = createTestFile('notes.pdf', 'application/pdf', 1024);
    await root.trigger('drop', {
      dataTransfer: {
        files: [invalidMimeFile],
      },
    });
    await nextTick();

    expect(root.classes()).toContain('has-error');
    expect(wrapper.find('[role="alert"]').text()).toContain('PNG, JPEG ou WEBP');
    expect(wrapper.emitted('fileSelected')).toBeUndefined();
    expect(wrapper.emitted('dataUrlReady')).toBeUndefined();

    const oversizedFile = createTestFile('huge.webp', 'image/webp', 3 * 1024 * 1024);
    await root.trigger('drop', {
      dataTransfer: {
        files: [oversizedFile],
      },
    });
    await nextTick();

    expect(root.classes()).toContain('has-error');
    expect(wrapper.find('[role="alert"]').text()).toContain('2 MB');
    expect(wrapper.emitted('fileSelected')).toBeUndefined();
  });

  it('syncs previewUrl, errorMessage, and loading props cleanly', async () => {
    const wrapper = mount(AvatarDropzone, {
      props: {
        previewUrl: 'https://example.com/avatar.jpg',
        loading: false,
      },
    });

    const root = wrapper.get('.c-avatar-dropzone');
    expect(root.classes()).toContain('has-preview');
    expect(wrapper.get('img.c-avatar-dropzone__preview').attributes('src')).toBe(
      'https://example.com/avatar.jpg',
    );

    await wrapper.setProps({ loading: true });
    expect(root.classes()).toContain('is-loading');
    expect(root.attributes('aria-busy')).toBe('true');

    await wrapper.setProps({
      loading: false,
      errorMessage: 'Falha ao enviar avatar.',
    });
    expect(root.classes()).toContain('has-error');
    expect(wrapper.get('[role="alert"]').text()).toBe('Falha ao enviar avatar.');
  });
});
