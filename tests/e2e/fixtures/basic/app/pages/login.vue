<script setup lang="ts">
definePageMeta({ middleware: 'guest' })

const { redirectTarget } = useAuth()
</script>

<template>
  <p id="redirect-target">
    {{ redirectTarget }}
  </p>
</template>
