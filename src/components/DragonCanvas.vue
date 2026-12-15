<script setup lang="ts">
import { ref } from 'vue';
import type { Container } from '@tsparticles/engine';
import type { CreatureKind } from '../data/themes';
import { useDragonAnimation } from '../composables/useDragonAnimation';

const props = defineProps<{
  dark: boolean;
  guardianKind: CreatureKind;
  rivalKind: CreatureKind;
  duelMode: boolean;
  ambientMode: boolean;
  taijiLocked: boolean;
  bgHex: string;
  lineHex: string;
  safeZone?: HTMLElement | null;
  particleSystem: Container | null;
}>();

const canvas = ref<HTMLCanvasElement | null>(null);

useDragonAnimation(
  canvas,
  () => props.safeZone ?? null,
  () => props.dark,
  () => props.particleSystem,
  () => props.guardianKind,
  () => props.rivalKind,
  () => props.duelMode,
  () => props.bgHex,
  () => props.lineHex,
  () => props.ambientMode,
  () => props.taijiLocked,
);
</script>

<template>
  <canvas
    ref="canvas"
    :class="['dragon-canvas', ambientMode ? (dark ? 'is-ambient-dark' : 'is-ambient-light') : '']"
    aria-hidden="true"
  ></canvas>
</template>

<style scoped>
.dragon-canvas {
  position: fixed;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
  contain: strict;
  transition: opacity 0.45s ease;
}

.dragon-canvas.is-ambient-dark {
  opacity: 0.40;
}

.dragon-canvas.is-ambient-light {
  opacity: 0.34;
}
</style>
