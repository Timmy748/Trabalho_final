import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount } from '@vue/test-utils';
import { MonitorSmartphone, Moon, Sun } from 'kubai-icons-vue/line';
import { describe, expect, it } from 'vitest';
import BaseInput from '@/components/atoms/BaseInput.vue';
import BaseTextarea from '@/components/atoms/BaseTextarea.vue';
import HeadingText from '@/components/atoms/HeadingText.vue';
import QuoteBlock from '@/components/atoms/QuoteBlock.vue';
import SegmentedTabButton from '@/components/atoms/SegmentedTabButton.vue';
import ThemeOptionPill from '@/components/atoms/ThemeOptionPill.vue';

describe('BaseInput', () => {
  it('emits update:modelValue when typing into the input control', async () => {
    const wrapper = mount(BaseInput, {
      props: {
        modelValue: '',
        label: 'Email',
        placeholder: 'you@example.com',
        type: 'email',
      },
    });

    const input = wrapper.get('input.c-input__control');
    expect(input.attributes('type')).toBe('email');
    expect(input.attributes('placeholder')).toBe('you@example.com');
    expect(wrapper.get('label.c-input__label').text()).toBe('Email');

    await input.setValue('ada@lovelace.dev');

    expect(wrapper.emitted('update:modelValue')).toEqual([['ada@lovelace.dev']]);
  });

  it('toggles .is-focused on focus and blur through the state machine', async () => {
    const wrapper = mount(BaseInput, {
      props: {
        modelValue: '',
      },
    });

    const input = wrapper.get('input.c-input__control');
    expect(wrapper.classes()).not.toContain('is-focused');

    await input.trigger('focus');
    expect(wrapper.classes()).toContain('is-focused');
    expect(wrapper.emitted('focus')).toHaveLength(1);

    await input.trigger('blur');
    expect(wrapper.classes()).not.toContain('is-focused');
    expect(wrapper.emitted('blur')).toHaveLength(1);
  });

  it('applies .has-error and renders the error message when error is provided', async () => {
    const wrapper = mount(BaseInput, {
      props: {
        modelValue: 'bad',
        error: null,
      },
    });

    expect(wrapper.classes()).not.toContain('has-error');
    expect(wrapper.find('.c-input__error').exists()).toBe(false);

    await wrapper.setProps({ error: 'Invalid credentials' });

    expect(wrapper.classes()).toContain('has-error');
    expect(wrapper.get('.c-input__error').text()).toBe('Invalid credentials');
    expect(wrapper.get('input').attributes('aria-invalid')).toBe('true');

    await wrapper.setProps({ error: null });

    expect(wrapper.classes()).not.toContain('has-error');
    expect(wrapper.find('.c-input__error').exists()).toBe(false);
  });

  it('applies .is-disabled and prevents focus state when disabled', async () => {
    const wrapper = mount(BaseInput, {
      props: {
        modelValue: 'locked',
        disabled: true,
      },
    });

    const input = wrapper.get('input.c-input__control');
    expect(wrapper.classes()).toContain('is-disabled');
    expect(input.attributes('disabled')).toBeDefined();

    await input.trigger('focus');
    expect(wrapper.classes()).not.toContain('is-focused');

    await wrapper.setProps({ disabled: false });
    expect(wrapper.classes()).not.toContain('is-disabled');
  });
});

describe('SegmentedTabButton', () => {
  it('renders label, applies .is-active when active, and emits select on click', async () => {
    const wrapper = mount(SegmentedTabButton, {
      props: {
        label: 'Aulas',
        active: false,
      },
    });

    expect(wrapper.text()).toBe('Aulas');
    expect(wrapper.classes()).not.toContain('is-active');
    expect(wrapper.attributes('aria-pressed')).toBe('false');

    await wrapper.trigger('click');
    expect(wrapper.emitted('select')).toEqual([[]]);

    await wrapper.setProps({ active: true });
    expect(wrapper.classes()).toContain('is-active');
    expect(wrapper.attributes('aria-pressed')).toBe('true');
  });
});

describe('ThemeOptionPill', () => {
  it('renders Sun, Moon, and MonitorSmartphone line fill icons matching the theme prop', () => {
    const light = mount(ThemeOptionPill, { props: { theme: 'light', label: 'Claro' } });
    const dark = mount(ThemeOptionPill, { props: { theme: 'dark', label: 'Escuro' } });
    const system = mount(ThemeOptionPill, { props: { theme: 'system', label: 'Sistema' } });

    expect(light.attributes('data-kubai-trigger')).toBeDefined();
    expect(light.findComponent(Sun).exists()).toBe(true);
    expect(light.findComponent(Sun).props('variant')).toBe('fill');
    expect(light.findComponent(Sun).props('trigger')).toBe('parent');
    expect(light.find('.c-theme-pill__label').text()).toBe('Claro');

    expect(dark.findComponent(Moon).exists()).toBe(true);
    expect(dark.findComponent(Moon).props('variant')).toBe('fill');
    expect(dark.find('.c-theme-pill__label').text()).toBe('Escuro');

    expect(system.findComponent(MonitorSmartphone).exists()).toBe(true);
    expect(system.findComponent(MonitorSmartphone).props('variant')).toBe('fill');
    expect(system.find('.c-theme-pill__label').text()).toBe('Sistema');
  });

  it('toggles .is-active and emits select with the theme value', async () => {
    const wrapper = mount(ThemeOptionPill, {
      props: {
        theme: 'dark',
        label: 'Escuro',
        active: false,
      },
    });

    expect(wrapper.classes()).not.toContain('is-active');
    await wrapper.trigger('click');
    expect(wrapper.emitted('select')).toEqual([['dark']]);

    await wrapper.setProps({ active: true });
    expect(wrapper.classes()).toContain('is-active');
    expect(wrapper.attributes('aria-pressed')).toBe('true');
  });
});

describe('QuoteBlock', () => {
  it('renders the quote text inside a semantic blockquote element', () => {
    const wrapper = mount(QuoteBlock, {
      props: {
        text: 'Design is how it works.',
      },
    });

    expect((wrapper.element as Element).tagName).toBe('BLOCKQUOTE');
    expect(wrapper.classes()).toContain('c-quote');
    expect(wrapper.text()).toBe('Design is how it works.');
  });
});

describe('HeadingText', () => {
  it('renders slotted text with the requested element and BEM size, weight, and tone classes', () => {
    const wrapper = mount(HeadingText, {
      props: {
        as: 'h1',
        size: 'display',
        weight: 'medium',
        tone: 'accent',
      },
      slots: {
        default: 'Linear Algebra',
      },
    });

    expect((wrapper.element as Element).tagName).toBe('H1');
    expect(wrapper.text()).toBe('Linear Algebra');
    expect(wrapper.classes()).toContain('c-heading');
    expect(wrapper.classes()).toContain('c-heading--size-display');
    expect(wrapper.classes()).toContain('c-heading--weight-medium');
    expect(wrapper.classes()).toContain('c-heading--tone-accent');
  });

  it('applies default heading element and BEM modifiers when optional props are omitted', () => {
    const wrapper = mount(HeadingText, {
      slots: {
        default: 'Overview',
      },
    });

    expect((wrapper.element as Element).tagName).toBe('H2');
    expect(wrapper.classes()).toContain('c-heading--size-heading');
    expect(wrapper.classes()).toContain('c-heading--weight-bold');
    expect(wrapper.classes()).toContain('c-heading--tone-primary');
  });
});

describe('BaseTextarea', () => {
  it('emits update:modelValue when typing and respects label, placeholder, and rows', async () => {
    const wrapper = mount(BaseTextarea, {
      props: {
        modelValue: '',
        label: 'Descrição',
        placeholder: 'Descreva o curso',
        rows: 5,
      },
    });

    const textarea = wrapper.get('textarea.c-textarea__control');
    expect(textarea.attributes('placeholder')).toBe('Descreva o curso');
    expect(textarea.attributes('rows')).toBe('5');
    expect(wrapper.get('label.c-textarea__label').text()).toBe('Descrição');

    await textarea.setValue('Conteúdo completo do curso.');
    expect(wrapper.emitted('update:modelValue')).toEqual([['Conteúdo completo do curso.']]);
  });

  it('toggles .is-focused, .has-error, and .is-disabled via state machine', async () => {
    const wrapper = mount(BaseTextarea, {
      props: {
        modelValue: '',
        error: null,
        disabled: false,
      },
    });

    const textarea = wrapper.get('textarea.c-textarea__control');
    await textarea.trigger('focus');
    expect(wrapper.classes()).toContain('is-focused');

    await textarea.trigger('blur');
    expect(wrapper.classes()).not.toContain('is-focused');

    await wrapper.setProps({ error: 'Campo obrigatório' });
    expect(wrapper.classes()).toContain('has-error');
    expect(wrapper.get('.c-textarea__error').text()).toBe('Campo obrigatório');
    expect(textarea.attributes('aria-invalid')).toBe('true');

    await wrapper.setProps({ error: null, disabled: true });
    expect(wrapper.classes()).not.toContain('has-error');
    expect(wrapper.classes()).toContain('is-disabled');
    expect(textarea.attributes('disabled')).toBeDefined();

    await textarea.trigger('focus');
    expect(wrapper.classes()).not.toContain('is-focused');
  });

  it('enforces zero width, height, or margin on .c-textarea root CSS', () => {
    const sfc = readFileSync(
      resolve(process.cwd(), 'src/components/atoms/BaseTextarea.vue'),
      'utf8',
    );
    const styleMatch = sfc.match(/<style[^>]*>([\s\S]*?)<\/style>/);
    const rootMatch = styleMatch?.[1]?.match(/\.c-textarea\s*\{([^}]*)\}/);
    const rootBody = rootMatch?.[1] ?? '';

    expect(rootBody).toContain('--textarea-radius: var(--radius-card)');
    expect(rootBody).not.toMatch(/(?:^|\s|;)(?:width|height|margin)\s*:/);
  });
});
