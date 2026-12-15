<script setup>
import { ref, shallowRef, onMounted, onBeforeUnmount, computed, watchEffect, watch } from 'vue';
import { tsParticles } from '@tsparticles/engine';
import { loadSlim } from '@tsparticles/slim';
import { Github, Linkedin, Sun, Moon, ArrowUpRight, Eye, EyeOff } from 'lucide-vue-next';
import DragonCanvas from './components/DragonCanvas.vue';
import ProjectShowcase from './components/ProjectShowcase.vue';
import { useLanguage } from './composables/useLanguage';
import { useTheme } from './composables/useTheme';
import { translations, personalInfo } from './data/translations';
import { projects } from './data/projects';
import { skills } from './data/skills';

const { currentLanguage, toggleLanguage } = useLanguage();
const { currentTheme, activeTheme, cycleTheme, isDuelMode, isTaijiLocked, isPairActionActive, togglePairAction } = useTheme();

const getInitialDarkMode = () => {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem('isDarkMode');
      if (saved !== null) return JSON.parse(saved);
    } catch {
      // fallback to default dark mode
    }
  }
  return true;
};

const VALID_TABS = new Set(['home', 'projects', 'skills', 'contact']);

const getInitialTab = () => {
  if (typeof window !== 'undefined') {
    const hash = window.location.hash.replace('#', '');
    if (VALID_TABS.has(hash)) return hash;
  }
  return 'home';
};

const particlesContainer = ref(null);
const particleSystem = shallowRef(null);
const heroCopy = ref(null);
const activeTab = ref(getInitialTab());
const isArenaView = ref(false);
const isDarkMode = ref(getInitialDarkMode());
const prefersReducedMotion = ref(false);
let reducedMotionQuery = null;

const setTab = (tab) => {
  if (!VALID_TABS.has(tab)) return;
  isArenaView.value = false;
  activeTab.value = tab;
  if (typeof window !== 'undefined') {
    const nextUrl = tab === 'home' ? window.location.pathname : `#${tab}`;
    window.history.replaceState(null, '', nextUrl);
  }
};

const toggleArenaView = () => {
  isArenaView.value = !isArenaView.value;
};

const isAmbientArena = computed(() => !isArenaView.value && activeTab.value !== 'home');

const currentSafeZone = computed(() =>
  !isArenaView.value && activeTab.value === 'home' ? heroCopy.value : null
);

const activeGuardianKind = computed(() =>
  !isDarkMode.value && activeTheme.value.lightGuardian
    ? activeTheme.value.lightGuardian
    : activeTheme.value.guardian
);

const activeRivalKind = computed(() =>
  !isDarkMode.value && activeTheme.value.lightRival
    ? activeTheme.value.lightRival
    : activeTheme.value.rival
);

const hudTabs = computed(() => [
  { id: 'home', label: translations.nav.home[currentLanguage.value] },
  { id: 'projects', label: translations.nav.projects[currentLanguage.value] },
  { id: 'skills', label: translations.nav.skills[currentLanguage.value] },
  { id: 'contact', label: translations.nav.contact[currentLanguage.value] },
]);

const updateReducedMotionPreference = ({ matches }) => {
  prefersReducedMotion.value = matches;
};

watchEffect(() => {
  if (typeof window !== 'undefined') {
    localStorage.setItem('isDarkMode', JSON.stringify(isDarkMode.value));
    if (isDarkMode.value) {
      document.documentElement.classList.add('dark');
    } else {
      document.documentElement.classList.remove('dark');
    }
  }
});

const socialLinks = [
  { name: 'GitHub', component: Github, url: 'https://github.com/Yuyuwayu' },
  { name: 'LinkedIn', component: Linkedin, url: 'https://www.linkedin.com/in/nanda-willy-atmaja-6b916333b/' }
];

const constellationAnchors = [
  // A small northern cluster, kept away from the hero copy.
  ['north', 8, 8, 1.6],
  ['north', 12, 17, 1.9],
  ['north', 17, 25, 1.5],
  ['north', 21, 34, 1.3],
  // A counterweight in the upper-right keeps the field from feeling uniform.
  ['east', 76, 10, 1.4],
  ['east', 80, 19, 2.0],
  ['east', 85, 27, 1.5],
  ['east', 89, 36, 1.3],
  // A longer, quieter chain that only hints at a dragon when noticed.
  ['serpent', 55, 62, 1.2],
  ['serpent', 60, 70, 1.8],
  ['serpent', 65, 77, 1.4],
  ['serpent', 70, 85, 1.9],
  ['serpent', 77, 84, 1.3],
];

const compactConstellationAnchors = [
  ['north', 10, 10, 1.5],
  ['north', 15, 20, 1.8],
  ['north', 21, 30, 1.4],
  ['east', 77, 12, 1.4],
  ['east', 82, 22, 1.8],
  ['east', 88, 31, 1.4],
  ['serpent', 60, 68, 1.3],
  ['serpent', 66, 76, 1.8],
  ['serpent', 72, 84, 1.3],
];

const constellationStars = (anchors, theme, dark, motionEnabled, linkDistance) => {
  const mode = dark ? 'dark' : 'light';
  const starColor = theme.particles.starColor[mode];
  const lineColor = theme.particles.lineColor[mode];

  return anchors.map(([constellation, x, y, size]) => ({
    position: { x, y, mode: 'percent' },
    options: {
      color: { value: starColor },
      move: { enable: false },
      opacity: {
        value: { min: 0.42, max: 0.72 },
        animation: { enable: motionEnabled, speed: 0.08, sync: false },
      },
      size: { value: size },
      links: {
        color: lineColor,
        distance: linkDistance,
        enable: true,
        id: `constellation-${constellation}`,
        opacity: 0.18,
        triangles: { enable: false },
        width: 0.55,
      },
    },
  }));
};

const particleOptions = computed(() => {
  const theme = activeTheme.value;
  const mode = isDarkMode.value ? 'dark' : 'light';

  return {
    manualParticles: constellationStars(constellationAnchors, theme, isDarkMode.value, !prefersReducedMotion.value, 170),
    background: {
      color: {
        value: theme.canvasBg[mode]
      }
    },
    fpsLimit: 60,
    interactivity: {
      events: {
        onClick: { enable: true, mode: 'push' },
        onHover: { enable: true, mode: 'grab' },
        resize: true
      },
      modes: {
        push: { quantity: 4 },
        grab: {
          distance: 86,
          links: {
            color: theme.particles.grabLineColor[mode],
            opacity: 0.11,
          },
        },
      }
    },
    particles: {
      color: {
        value: theme.particles.palette[mode]
      },
      links: {
        enable: false,
      },
      move: {
        direction: 'none',
        enable: !prefersReducedMotion.value,
        outModes: { default: 'out' },
        random: true,
        speed: 0.08,
        straight: false
      },
      number: {
        density: { enable: false },
        value: 44
      },
      opacity: {
        value: { min: 0.16, max: 0.52 },
        animation: { enable: !prefersReducedMotion.value, speed: 0.12, sync: false },
      },
      shape: { type: 'circle' },
      size: { value: { min: 0.65, max: 1.75 } }
    },
    responsive: [
      {
        maxWidth: 960,
        mode: 'screen',
        options: {
          manualParticles: constellationStars(compactConstellationAnchors, theme, isDarkMode.value, !prefersReducedMotion.value, 120),
          particles: { number: { value: 30 } },
        },
      },
      {
        maxWidth: 639,
        mode: 'screen',
        options: {
          manualParticles: [],
          particles: {
            move: { enable: false },
            number: { value: 22 },
          },
        },
      },
    ],
    detectRetina: false
  };
});

const loadParticles = async (options) => {
  if (particlesContainer.value) {
    particleSystem.value = await tsParticles.load({
      id: 'tsparticles',
      element: particlesContainer.value,
      options: options,
    }) ?? null;
  }
};

watch(particleOptions, (newOptions) => {
  void loadParticles(newOptions);
});

onMounted(async () => {
  reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  prefersReducedMotion.value = reducedMotionQuery.matches;
  reducedMotionQuery.addEventListener('change', updateReducedMotionPreference);

  await loadSlim(tsParticles);
  await loadParticles(particleOptions.value);
});

onBeforeUnmount(() => {
  reducedMotionQuery?.removeEventListener('change', updateReducedMotionPreference);
});
</script>

<template>
  <div class="relative h-dvh w-screen overflow-hidden flex flex-col justify-between text-secondary">
    <div ref="particlesContainer" id="tsparticles" class="fixed inset-0 -z-10 pointer-events-none [contain:strict]"></div>
    <DragonCanvas
      :dark="isDarkMode"
      :guardian-kind="activeGuardianKind"
      :rival-kind="activeRivalKind"
      :duel-mode="isDuelMode"
      :ambient-mode="isAmbientArena"
      :taiji-locked="currentTheme === 'yinyang' && isTaijiLocked"
      :bg-hex="isDarkMode ? activeTheme.canvasBg.dark : activeTheme.canvasBg.light"
      :line-hex="isDarkMode ? activeTheme.particles.lineColor.dark : activeTheme.particles.lineColor.light"
      :safe-zone="currentSafeZone"
      :particle-system="particleSystem"
    />

    <!-- Top HUD Bar -->
    <header class="relative z-30 shrink-0 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 pointer-events-none">
      <div class="flex items-center justify-between gap-4">
        <!-- Left: Bare Wordmark + Clean Text Nav -->
        <div class="pointer-events-auto flex items-baseline gap-8 lg:gap-10">
          <button
            type="button"
            @click="setTab('home')"
            class="text-primary font-bold text-base sm:text-lg tracking-tight hover:opacity-80 transition-opacity"
          >
            {{ personalInfo.nama.split(' ')[0] }}<span class="text-accent">.</span>
          </button>

          <nav aria-label="Primary" role="tablist" class="hidden sm:flex items-center gap-6 lg:gap-7">
            <button
              v-for="tab in hudTabs"
              :key="tab.id"
              type="button"
              role="tab"
              :aria-selected="!isArenaView && activeTab === tab.id"
              @click="setTab(tab.id)"
              :class="[
                'relative py-1 text-sm transition-colors',
                !isArenaView && activeTab === tab.id
                  ? 'text-primary font-medium after:absolute after:inset-x-0 after:-bottom-0.5 after:h-[1.5px] after:bg-accent'
                  : 'text-secondary hover:text-primary font-normal'
              ]"
            >
              {{ tab.label }}
            </button>
          </nav>
        </div>

        <!-- Right: Quiet Unified Inline Control Strip (No Floating Pills) -->
        <div class="pointer-events-auto flex items-center text-xs text-secondary">
          <!-- Mythology Theme Cycle -->
          <button
            type="button"
            @click="cycleTheme"
            :aria-label="translations.nav.switchTheme[currentLanguage]"
            class="inline-flex items-center gap-1.5 py-1 px-1.5 hover:text-primary transition-colors font-medium"
          >
            <span class="w-1.5 h-1.5 rounded-full bg-accent"></span>
            <span>{{ activeTheme.name[currentLanguage] }}</span>
          </button>

          <!-- Rival Duel / Yin-Yang Orbit Toggle -->
          <span aria-hidden="true" class="hidden sm:inline-block mx-2 h-3.5 w-px bg-card-border"></span>
          <button
            type="button"
            @click="togglePairAction"
            :aria-label="
              currentTheme === 'yinyang'
                ? (isTaijiLocked ? translations.nav.unlockTaiji[currentLanguage] : translations.nav.lockTaiji[currentLanguage])
                : (isDuelMode ? translations.nav.dismissRival[currentLanguage] : translations.nav.summonRival[currentLanguage])
            "
            :aria-pressed="isPairActionActive"
            :class="[
              'hidden sm:inline-flex items-center py-1 px-1.5 transition-colors',
              isPairActionActive
                ? 'text-accent font-semibold'
                : 'text-secondary hover:text-primary font-medium'
            ]"
          >
            {{ activeTheme.rivalCallout[currentLanguage] }}
          </button>

          <!-- Arena View Toggle -->
          <span aria-hidden="true" class="hidden sm:inline-block mx-2 h-3.5 w-px bg-card-border"></span>
          <button
            type="button"
            @click="toggleArenaView"
            :aria-label="isArenaView ? translations.nav.arenaModeOff[currentLanguage] : translations.nav.arenaModeOn[currentLanguage]"
            :aria-pressed="isArenaView"
            :class="[
              'hidden sm:inline-flex items-center p-1.5 transition-colors',
              isArenaView ? 'text-accent' : 'text-secondary hover:text-primary'
            ]"
          >
            <EyeOff v-if="isArenaView" class="w-4 h-4" />
            <Eye v-else class="w-4 h-4" />
          </button>

          <!-- Language Toggle -->
          <span aria-hidden="true" class="mx-2 h-3.5 w-px bg-card-border"></span>
          <button
            type="button"
            @click="toggleLanguage"
            :aria-label="translations.nav.switchLanguage[currentLanguage]"
            class="py-1 px-1.5 uppercase tracking-wider font-medium text-secondary hover:text-primary transition-colors"
          >
            {{ currentLanguage }}
          </button>

          <!-- Dark / Light Mode Toggle (Monochrome, No Cartoon Yellow/Indigo) -->
          <span aria-hidden="true" class="mx-1.5 h-3.5 w-px bg-card-border"></span>
          <button
            type="button"
            @click="isDarkMode = !isDarkMode"
            :aria-label="isDarkMode ? translations.nav.themeDark[currentLanguage] : translations.nav.themeLight[currentLanguage]"
            class="p-1.5 text-secondary hover:text-primary transition-colors"
          >
            <Sun v-if="isDarkMode" class="w-4 h-4" />
            <Moon v-else class="w-4 h-4" />
          </button>
        </div>
      </div>
    </header>

    <!-- Center Single-Screen Viewport Stage -->
    <main
      :class="[
        'relative z-10 flex-1 min-h-0 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-2 sm:py-4 flex items-center',
        isArenaView ? 'pointer-events-none' : ''
      ]"
    >
      <div
        :class="[
          'w-full max-h-full overflow-y-auto hud-scroll py-1',
          isArenaView ? 'pointer-events-none' : 'pointer-events-auto'
        ]"
      >
        <Transition name="hud-fade" mode="out-in">
          <div v-if="isArenaView" key="arena-empty" class="hidden"></div>

          <!-- Home Panel -->
          <section v-else-if="activeTab === 'home'" key="home" ref="heroCopy" class="max-w-xl lg:max-w-2xl">
            <h2 class="text-accent font-semibold text-base sm:text-lg tracking-wide">
              {{ translations.hero.greeting[currentLanguage] }}
            </h2>
            <h1 class="text-4xl sm:text-5xl md:text-6xl font-bold text-primary mt-1.5 tracking-tight">
              {{ personalInfo.nama }}
            </h1>
            <h3 class="text-xl sm:text-2xl md:text-3xl font-semibold text-secondary mt-2.5">
              {{ translations.hero.role[currentLanguage] }}
            </h3>
            <p class="mt-4 text-sm sm:text-base md:text-lg text-secondary max-w-2xl leading-relaxed">
              {{ translations.hero.bio[currentLanguage] }}
            </p>
            <div class="mt-6 sm:mt-7 flex flex-wrap items-center gap-3.5">
              <button
                type="button"
                @click="setTab('projects')"
                class="bg-primary text-background hover:opacity-90 font-medium px-5 py-2.5 rounded-md text-sm transition-opacity inline-flex items-center justify-center"
              >
                {{ translations.hero.viewProjects[currentLanguage] }}
              </button>
              <a
                :href="personalInfo.cvUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="border border-card-border hover:border-primary/40 text-primary font-medium px-5 py-2.5 rounded-md text-sm transition-colors inline-flex items-center justify-center gap-1.5"
              >
                <span>{{ translations.hero.downloadCv[currentLanguage] }}</span>
                <ArrowUpRight class="w-3.5 h-3.5 text-secondary" />
              </a>
              <div class="flex items-center gap-1.5 ml-1">
                <a
                  v-for="social in socialLinks"
                  :key="social.name"
                  :href="social.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  :aria-label="social.name"
                  class="p-2 text-secondary hover:text-primary transition-colors"
                >
                  <component :is="social.component" class="w-5 h-5" />
                </a>
              </div>
            </div>
          </section>

          <!-- Projects Panel -->
          <ProjectShowcase v-else-if="activeTab === 'projects'" key="projects" :projects="projects" />

          <!-- Skills Panel -->
          <section v-else-if="activeTab === 'skills'" key="skills" class="max-w-4xl mx-auto">
            <div class="mb-5 sm:mb-6">
              <h2 class="text-2xl sm:text-3xl font-bold text-primary tracking-tight">
                {{ translations.skills.title[currentLanguage] }}
              </h2>
              <p class="text-secondary mt-1 max-w-xl text-xs sm:text-sm">
                {{ translations.skills.subtitle[currentLanguage] }}
              </p>
            </div>

            <div class="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2.5 sm:gap-3">
              <div
                v-for="skill in skills"
                :key="skill.name"
                class="flex items-center gap-3 px-3.5 py-2.5 bg-surface/70 border border-card-border hover:border-primary/30 rounded-lg [contain:layout_paint] transition-colors"
              >
                <img :src="skill.iconUrl" :alt="skill.name" loading="lazy" decoding="async" class="w-6 h-6 sm:w-7 sm:h-7 object-contain shrink-0">
                <span class="text-primary font-medium text-xs sm:text-sm leading-tight">{{ skill.name }}</span>
              </div>
            </div>
          </section>

          <!-- Contact Panel -->
          <section v-else key="contact" class="max-w-xl">
            <h2 class="text-3xl sm:text-4xl font-bold text-primary tracking-tight">
              {{ translations.contact.title[currentLanguage] }}
            </h2>
            <p class="text-secondary mt-3 text-sm sm:text-base leading-relaxed">
              {{ translations.contact.subtitle[currentLanguage] }}
            </p>
            <a
              :href="'mailto:' + personalInfo.email"
              class="mt-5 inline-block text-base sm:text-lg font-medium text-primary underline decoration-accent/60 underline-offset-4 hover:decoration-accent transition-colors break-all"
            >
              {{ personalInfo.email }}
            </a>

            <div class="mt-7 flex flex-wrap items-center gap-5 text-sm font-medium">
              <a
                :href="'mailto:' + personalInfo.email"
                class="bg-primary text-background hover:opacity-90 px-5 py-2.5 rounded-md transition-opacity inline-flex items-center"
              >
                {{ translations.contact.button[currentLanguage] }}
              </a>
              <a
                :href="personalInfo.cvUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="text-secondary hover:text-primary transition-colors inline-flex items-center gap-1"
              >
                <span>{{ translations.hero.downloadCv[currentLanguage] }}</span>
                <ArrowUpRight class="w-3.5 h-3.5" />
              </a>
              <a
                v-for="social in socialLinks"
                :key="social.name"
                :href="social.url"
                target="_blank"
                rel="noopener noreferrer"
                class="text-secondary hover:text-primary transition-colors inline-flex items-center gap-1"
              >
                <span>{{ social.name }}</span>
                <ArrowUpRight class="w-3.5 h-3.5" />
              </a>
            </div>
          </section>
        </Transition>
      </div>
    </main>

    <!-- Bottom Bar / Mobile Nav -->
    <footer class="relative z-30 shrink-0 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-3 sm:pb-4 pointer-events-none">
      <!-- Mobile Tab Strip -->
      <nav
        aria-label="Mobile navigation"
        role="tablist"
        class="sm:hidden pointer-events-auto flex items-center justify-around border-t border-card-border bg-background/85 backdrop-blur-md -mx-4 px-2 py-2"
      >
        <button
          v-for="tab in hudTabs"
          :key="tab.id"
          type="button"
          role="tab"
          :aria-selected="activeTab === tab.id"
          @click="setTab(tab.id)"
          :class="[
            'flex-1 py-1.5 text-center text-xs transition-colors relative',
            activeTab === tab.id
              ? 'text-primary font-semibold after:absolute after:inset-x-4 after:-bottom-2 after:h-[2px] after:bg-accent'
              : 'text-secondary font-normal'
          ]"
        >
          {{ tab.label }}
        </button>
      </nav>

      <!-- Desktop Minimal Footer -->
      <div class="hidden sm:flex items-center justify-between text-xs text-secondary/70">
        <span>
          {{ isArenaView ? translations.footer.arenaViewHint[currentLanguage] : `\u00A9 ${new Date().getFullYear()} ${personalInfo.nama}` }}
        </span>
        <div class="pointer-events-auto flex items-center gap-4">
          <a
            v-for="social in socialLinks"
            :key="social.name"
            :href="social.url"
            target="_blank"
            rel="noopener noreferrer"
            class="hover:text-primary transition-colors"
          >
            {{ social.name }}
          </a>
        </div>
      </div>
    </footer>
  </div>
</template>
