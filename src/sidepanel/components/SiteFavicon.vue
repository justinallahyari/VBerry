<script setup lang="ts">
import { ref, watch } from 'vue'

const props = defineProps<{
  src?: string
  lazy?: boolean
}>()

const failed = ref(false)

watch(
  () => props.src,
  () => {
    failed.value = false
  }
)
</script>

<template>
  <img
    v-if="src && !failed"
    class="site-fav"
    :src="src"
    alt=""
    :loading="lazy ? 'lazy' : undefined"
    @error="failed = true"
  />
  <svg v-else class="site-fav-fallback" viewBox="0 0 16 16" aria-hidden="true">
    <rect
      x="2.5"
      y="2.5"
      width="11"
      height="11"
      rx="2.5"
      fill="none"
      stroke="currentColor"
      stroke-width="1.4"
    />
    <path d="M2.5 6h11" fill="none" stroke="currentColor" stroke-width="1.3" />
  </svg>
</template>

<style scoped>
.site-fav,
.site-fav-fallback {
  width: var(--icon-size);
  height: var(--icon-size);
  border-radius: 3.5px;
  flex-shrink: 0;
  object-fit: contain;
  color: var(--text-muted);
  transition: opacity var(--dur-instant) var(--ease-snap);
}
</style>
