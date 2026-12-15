<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue';
import { ChevronLeft, ChevronRight, ArrowUpRight } from 'lucide-vue-next';
import { useLanguage } from '../composables/useLanguage';
import { translations } from '../data/translations';
import type { Project } from '../types/portfolio';

const props = defineProps<{
  projects: Project[];
}>();

const { currentLanguage } = useLanguage();

const selectedIndex = ref(0);
const imgRef = ref<HTMLImageElement | null>(null);
const isImageLoaded = ref(false);

const activeProject = computed(() => props.projects[selectedIndex.value] ?? props.projects[0]);

const descriptionText = computed(() => {
  const proj = activeProject.value;
  if (!proj) return '';
  return proj.description[currentLanguage.value] || proj.description.en || proj.description.id || '';
});

const altText = computed(() => {
  const proj = activeProject.value;
  if (!proj) return '';
  return proj.imageAlt[currentLanguage.value] || proj.imageAlt.en || proj.imageAlt.id || proj.title;
});

const formattedIndex = computed(() => String(selectedIndex.value + 1).padStart(2, '0'));
const formattedTotal = computed(() => String(props.projects.length).padStart(2, '0'));

const syncImageComplete = async () => {
  isImageLoaded.value = false;
  await nextTick();
  if (imgRef.value?.complete && imgRef.value.naturalWidth > 0) {
    isImageLoaded.value = true;
  }
};

const selectProject = (index: number) => {
  if (index >= 0 && index < props.projects.length) {
    selectedIndex.value = index;
  }
};

const prevProject = () => {
  if (!props.projects.length) return;
  selectedIndex.value = (selectedIndex.value - 1 + props.projects.length) % props.projects.length;
};

const nextProject = () => {
  if (!props.projects.length) return;
  selectedIndex.value = (selectedIndex.value + 1) % props.projects.length;
};

watch(selectedIndex, () => {
  void syncImageComplete();
});

onMounted(() => {
  if (imgRef.value?.complete && imgRef.value.naturalWidth > 0) {
    isImageLoaded.value = true;
  }
});
</script>

<template>
  <section class="w-full max-w-6xl mx-auto">
    <!-- Header row -->
    <div class="mb-3 sm:mb-4 flex items-end justify-between gap-4">
      <div>
        <h2 class="text-2xl sm:text-3xl font-bold text-primary tracking-tight">
          {{ translations.projects.title[currentLanguage] }}
        </h2>
        <p class="hidden sm:block text-xs sm:text-sm text-secondary mt-0.5">
          {{ translations.projects.subtitle[currentLanguage] }}
        </p>
      </div>

      <div class="flex items-center gap-1 shrink-0">
        <span class="font-mono tabular-nums text-xs text-secondary mr-1">
          {{ formattedIndex }} / {{ formattedTotal }}
        </span>
        <button
          type="button"
          @click="prevProject"
          :aria-label="translations.projects.prev[currentLanguage]"
          class="p-1.5 text-secondary hover:text-primary transition-colors"
        >
          <ChevronLeft class="w-4 h-4" />
        </button>
        <button
          type="button"
          @click="nextProject"
          :aria-label="translations.projects.next[currentLanguage]"
          class="p-1.5 text-secondary hover:text-primary transition-colors"
        >
          <ChevronRight class="w-4 h-4" />
        </button>
      </div>
    </div>

    <!-- Mobile / Tablet compact horizontal selector -->
    <div class="lg:hidden flex gap-5 overflow-x-auto border-b border-card-border/70 mb-3 hud-scroll">
      <button
        v-for="(project, index) in projects"
        :key="project.title"
        type="button"
        @click="selectProject(index)"
        :class="[
          'shrink-0 pb-2 text-xs transition-colors border-b-2 -mb-px flex items-baseline gap-1.5',
          index === selectedIndex
            ? 'border-accent text-primary font-semibold'
            : 'border-transparent text-secondary hover:text-primary font-normal'
        ]"
      >
        <span class="font-mono tabular-nums opacity-70">{{ String(index + 1).padStart(2, '0') }}</span>
        <span>{{ project.title }}</span>
      </button>
    </div>

    <!-- Main Split Showcase -->
    <div class="grid grid-cols-1 lg:grid-cols-12 gap-4 lg:gap-6 items-start">
      <!-- Left Editorial Index (Desktop) -->
      <div class="hidden lg:flex lg:col-span-5 flex-col divide-y divide-card-border/60 border-y border-card-border/60 self-start w-full">
        <button
          v-for="(project, index) in projects"
          :key="project.title"
          type="button"
          @click="selectProject(index)"
          :class="[
            'w-full text-left py-3.5 px-3.5 border-l-2 transition-colors flex items-baseline gap-3.5',
            index === selectedIndex
              ? 'border-l-accent bg-surface/55 text-primary'
              : 'border-l-transparent hover:bg-surface/25 text-secondary hover:text-primary'
          ]"
        >
          <span
            :class="[
              'font-mono tabular-nums text-xs shrink-0',
              index === selectedIndex ? 'text-accent font-semibold' : 'text-secondary/60'
            ]"
          >
            {{ String(index + 1).padStart(2, '0') }}
          </span>
          <div class="min-w-0 flex-1">
            <div
              :class="[
                'text-sm truncate',
                index === selectedIndex ? 'font-semibold text-primary' : 'font-medium'
              ]"
            >
              {{ project.title }}
            </div>
            <div class="text-xs text-secondary/75 truncate mt-0.5">
              {{ project.technologies.slice(0, 3).join(' · ') }}
            </div>
          </div>
        </button>
      </div>

      <!-- Right Detail & Media Stage -->
      <div
        v-if="activeProject"
        class="lg:col-span-7 flex flex-col bg-surface/75 backdrop-blur-sm border border-card-border rounded-lg overflow-hidden [contain:layout_paint]"
      >
        <!-- Media Preview Box -->
        <div class="relative w-full h-[200px] sm:h-[245px] lg:h-[270px] xl:h-[295px] bg-slate-950/90 flex items-center justify-center overflow-hidden shrink-0">
          <div
            v-if="!isImageLoaded"
            aria-hidden="true"
            class="absolute inset-0 animate-pulse bg-slate-800/80"
          ></div>

          <img
            ref="imgRef"
            :key="activeProject.imageUrl"
            :src="activeProject.imageUrl"
            :alt="altText"
            decoding="async"
            @load="isImageLoaded = true"
            @error="isImageLoaded = true"
            :class="[
              'transition-[opacity,transform] duration-300 ease-out',
              isImageLoaded ? 'opacity-100' : 'opacity-0',
              activeProject.mediaFit === 'contain'
                ? 'h-full w-auto max-h-full max-w-full object-contain p-3'
                : 'w-full h-full object-cover'
            ]"
          />

          <div class="absolute inset-0 pointer-events-none bg-gradient-to-t from-surface/20 via-transparent to-transparent"></div>

          <button
            type="button"
            @click="prevProject"
            :aria-label="translations.projects.prev[currentLanguage]"
            class="hidden sm:flex absolute left-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md bg-slate-950/55 hover:bg-slate-950/80 border border-white/15 text-white items-center justify-center transition-colors"
          >
            <ChevronLeft class="w-4 h-4" />
          </button>
          <button
            type="button"
            @click="nextProject"
            :aria-label="translations.projects.next[currentLanguage]"
            class="hidden sm:flex absolute right-2.5 top-1/2 -translate-y-1/2 w-8 h-8 rounded-md bg-slate-950/55 hover:bg-slate-950/80 border border-white/15 text-white items-center justify-center transition-colors"
          >
            <ChevronRight class="w-4 h-4" />
          </button>
        </div>

        <!-- Detail Info Box -->
        <div class="p-4 sm:p-5 flex flex-col justify-between gap-3 flex-1">
          <div>
            <div class="flex items-start justify-between gap-3">
              <h3 class="text-lg sm:text-xl font-semibold text-primary">
                {{ activeProject.title }}
              </h3>

              <a
                v-if="activeProject.sourceUrl"
                :href="activeProject.sourceUrl"
                target="_blank"
                rel="noopener noreferrer"
                class="text-secondary hover:text-primary transition-colors text-xs sm:text-sm font-medium inline-flex items-center gap-1 shrink-0"
              >
                <span>{{ translations.projects.sourceCode[currentLanguage] }}</span>
                <ArrowUpRight class="w-3.5 h-3.5" />
              </a>
            </div>

            <p class="text-secondary text-xs sm:text-sm leading-relaxed mt-2">
              {{ descriptionText }}
            </p>
          </div>

          <div class="flex flex-wrap gap-1.5 pt-1">
            <span
              v-for="tech in activeProject.technologies"
              :key="tech"
              class="bg-chip-bg/65 text-chip-text text-[11px] sm:text-xs font-medium px-2 py-0.5 rounded"
            >
              {{ tech }}
            </span>
          </div>
        </div>
      </div>
    </div>
  </section>
</template>
