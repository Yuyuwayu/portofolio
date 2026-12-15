import { computed, ref, watch } from 'vue';
import { THEME_ORDER, THEME_PRESETS, type ThemeId } from '../data/themes';

const STORAGE_KEY = 'portfolio_theme';

const isThemeId = (value: unknown): value is ThemeId =>
  typeof value === 'string' && THEME_ORDER.includes(value as ThemeId);

const getInitialTheme = (): ThemeId => {
  if (typeof window !== 'undefined') {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (isThemeId(saved)) {
      return saved;
    }
  }
  return 'leviathan';
};

const currentTheme = ref<ThemeId>(getInitialTheme());
const manualDuelMode = ref(false);
const isTaijiLocked = ref(true);

if (typeof window !== 'undefined') {
  watch(currentTheme, (nextTheme) => {
    localStorage.setItem(STORAGE_KEY, nextTheme);
    document.documentElement.dataset.theme = nextTheme;
    if (nextTheme === 'yinyang') {
      isTaijiLocked.value = true;
    }
  }, { immediate: true });
}

export function useTheme() {
  const activeTheme = computed(() => THEME_PRESETS[currentTheme.value]);

  const isDuelMode = computed(() =>
    currentTheme.value === 'yinyang' ? true : manualDuelMode.value,
  );

  const isPairActionActive = computed(() =>
    currentTheme.value === 'yinyang' ? isTaijiLocked.value : manualDuelMode.value,
  );

  const setTheme = (theme: ThemeId) => {
    currentTheme.value = theme;
  };

  const cycleTheme = () => {
    const index = THEME_ORDER.indexOf(currentTheme.value);
    currentTheme.value = THEME_ORDER[(index + 1) % THEME_ORDER.length];
  };

  const togglePairAction = () => {
    if (currentTheme.value === 'yinyang') {
      isTaijiLocked.value = !isTaijiLocked.value;
    } else {
      manualDuelMode.value = !manualDuelMode.value;
    }
  };

  return {
    currentTheme,
    activeTheme,
    setTheme,
    cycleTheme,
    isDuelMode,
    isTaijiLocked,
    isPairActionActive,
    togglePairAction,
    toggleDuelMode: togglePairAction,
  };
}
