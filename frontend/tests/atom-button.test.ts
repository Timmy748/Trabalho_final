import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { mount } from '@vue/test-utils';
import { describe, expect, it } from 'vitest';
import { defineComponent, h } from 'vue';
import BaseButton, { type ButtonVariant } from '@/components/atoms/BaseButton.vue';

const MockIcon = defineComponent({
  name: 'MockIcon',
  render() {
    return h('svg', { 'data-testid': 'mock-icon', viewBox: '0 0 16 16' });
  },
});

const VARIANTS: readonly ButtonVariant[] = [
  'primary',
  'secondary',
  'invert',
  'ghost',
  'tertiary',
  'surface',
];

function extractButtonRuleBodies(sfcSource: string): string[] {
  const styleMatch = sfcSource.match(/<style[^>]*>([\s\S]*?)<\/style>/);
  if (!styleMatch || !styleMatch[1]) {
    return [];
  }
  const styleContent = styleMatch[1];
  const ruleRegex = /([^{}]+)\{([^{}]*)\}/g;
  const bodies: string[] = [];

  for (const match of styleContent.matchAll(ruleRegex)) {
    const selector = match[1]?.trim() ?? '';
    const body = match[2] ?? '';
    const targetsButtonRoot = selector
      .split(',')
      .some((part) => /^\.c-button(?![_-])/.test(part.trim()));

    if (targetsButtonRoot) {
      bodies.push(body);
    }
  }

  return bodies;
}

describe('BaseButton', () => {
  it('renders label prop, default slot fallback, and button type', () => {
    const withLabel = mount(BaseButton, {
      props: {
        label: 'Continuar',
        type: 'submit',
      },
    });

    const buttonEl = withLabel.get('button.c-button');
    expect(buttonEl.attributes('type')).toBe('submit');
    expect(buttonEl.attributes('data-kubai-trigger')).toBeDefined();
    expect(buttonEl.classes()).toContain('has-label');
    expect(withLabel.get('.c-button__label').text()).toBe('Continuar');

    const withSlot = mount(BaseButton, {
      slots: {
        default: 'Marcar como concluído',
      },
    });

    expect(withSlot.get('button.c-button').attributes('type')).toBe('button');
    expect(withSlot.get('button.c-button').classes()).toContain('has-label');
    expect(withSlot.get('.c-button__label').text()).toBe('Marcar como concluído');
  });

  it('applies each variant modifier class', () => {
    const defaultWrapper = mount(BaseButton, {
      props: { label: 'Default' },
    });
    expect(defaultWrapper.get('button.c-button').classes()).toContain('is-primary');

    for (const variant of VARIANTS) {
      const wrapper = mount(BaseButton, {
        props: {
          label: variant,
          variant,
        },
      });
      expect(wrapper.get('button.c-button').classes()).toContain(`is-${variant}`);
    }
  });

  it('emits click when interactive and suppresses click when disabled or loading', async () => {
    const wrapper = mount(BaseButton, {
      props: { label: 'Enviar' },
    });

    await wrapper.get('button.c-button').trigger('click');
    const emittedClicks = wrapper.emitted('click');
    expect(emittedClicks).toHaveLength(1);
    expect(emittedClicks?.[0]?.[0]).toBeInstanceOf(MouseEvent);

    await wrapper.setProps({ disabled: true });
    expect(wrapper.get('button.c-button').classes()).toContain('is-disabled');
    expect(wrapper.get('button.c-button').attributes('disabled')).toBeDefined();
    await wrapper.get('button.c-button').trigger('click');
    expect(wrapper.emitted('click')).toHaveLength(1);

    await wrapper.setProps({ disabled: false, loading: true });
    expect(wrapper.get('button.c-button').classes()).toContain('is-loading');
    expect(wrapper.get('button.c-button').classes()).not.toContain('is-disabled');
    expect(wrapper.get('button.c-button').attributes('aria-busy')).toBe('true');
    expect(wrapper.find('.c-button__spinner').exists()).toBe(true);
    await wrapper.get('button.c-button').trigger('click');
    expect(wrapper.emitted('click')).toHaveLength(1);

    await wrapper.setProps({ loading: false });
    expect(wrapper.get('button.c-button').classes()).not.toContain('is-loading');
    await wrapper.get('button.c-button').trigger('click');
    expect(wrapper.emitted('click')).toHaveLength(2);
  });

  it('transitions pressed and hover states from pointer and prop updates', async () => {
    const wrapper = mount(BaseButton, {
      props: { label: 'Pressionar' },
    });
    const button = wrapper.get('button.c-button');

    await button.trigger('pointerenter');
    expect(button.classes()).toContain('is-hover');

    await button.trigger('pointerdown', { pointerType: 'mouse', button: 0 });
    expect(button.classes()).toContain('is-pressed');

    await button.trigger('pointerup');
    expect(button.classes()).not.toContain('is-pressed');
    expect(button.classes()).toContain('is-hover');

    await button.trigger('pointerleave');
    expect(button.classes()).not.toContain('is-hover');

    await wrapper.setProps({ pressed: true });
    expect(button.classes()).toContain('is-pressed');
    expect(button.attributes('aria-pressed')).toBe('true');

    await wrapper.setProps({ pressed: false });
    expect(button.classes()).not.toContain('is-pressed');
    expect(button.attributes('aria-pressed')).toBeUndefined();
  });

  it('applies has-icon, has-icon-left, and has-icon-right classes according to icon slot and iconPosition', () => {
    const withoutIcon = mount(BaseButton, {
      props: { label: 'Sem ícone' },
    });
    const withoutClasses = withoutIcon.get('button.c-button').classes();
    expect(withoutClasses).not.toContain('has-icon');
    expect(withoutClasses).not.toContain('has-icon-left');
    expect(withoutClasses).not.toContain('has-icon-right');

    const withRightIcon = mount(BaseButton, {
      props: { label: 'Próximo' },
      slots: {
        icon: () => h(MockIcon),
      },
    });
    const rightClasses = withRightIcon.get('button.c-button').classes();
    expect(rightClasses).toContain('has-icon');
    expect(rightClasses).toContain('has-icon-right');
    expect(rightClasses).not.toContain('has-icon-left');
    expect(withRightIcon.find('.c-button__icon [data-testid="mock-icon"]').exists()).toBe(true);

    const withLeftIcon = mount(BaseButton, {
      props: {
        label: 'Voltar',
        iconPosition: 'left',
      },
      slots: {
        icon: () => h(MockIcon),
      },
    });
    const leftClasses = withLeftIcon.get('button.c-button').classes();
    expect(leftClasses).toContain('has-icon');
    expect(leftClasses).toContain('has-icon-left');
    expect(leftClasses).not.toContain('has-icon-right');

    const iconOnly = mount(BaseButton, {
      slots: {
        icon: () => h(MockIcon),
      },
    });
    const iconOnlyClasses = iconOnly.get('button.c-button').classes();
    expect(iconOnlyClasses).toContain('has-icon');
    expect(iconOnlyClasses).not.toContain('has-label');
    expect(iconOnly.find('.c-button__label').exists()).toBe(false);
  });

  it('keeps .c-button CSS free of width, height, and margin declarations', () => {
    const componentPath = resolve(process.cwd(), 'src/components/atoms/BaseButton.vue');
    const source = readFileSync(componentPath, 'utf-8');
    const ruleBodies = extractButtonRuleBodies(source);

    expect(ruleBodies.length).toBeGreaterThan(0);

    for (const body of ruleBodies) {
      const declarations = body
        .split(';')
        .map((line) => line.trim())
        .filter(Boolean);

      for (const declaration of declarations) {
        const property = declaration.split(':')[0]?.trim().toLowerCase() ?? '';
        expect(property).not.toMatch(/^(?:min-|max-)?(?:width|height)$/);
        expect(property).not.toMatch(/^margin(?:-(?:top|right|bottom|left|inline|block)(?:-(?:start|end))?)?$/);
      }
    }
  });
});
