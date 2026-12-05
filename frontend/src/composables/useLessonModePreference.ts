import { ref } from 'vue';

export type LessonContentMode = 'video' | 'text';

const preferredLessonMode = ref<LessonContentMode | null>(null);

export function getPreferredLessonMode(): LessonContentMode | null {
  return preferredLessonMode.value;
}

export function setPreferredLessonMode(mode: LessonContentMode): void {
  preferredLessonMode.value = mode;
}

export function resetPreferredLessonMode(): void {
  preferredLessonMode.value = null;
}
