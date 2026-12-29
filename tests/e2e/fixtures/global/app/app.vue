<script setup lang="ts">
const { user, ready, loggedIn } = useAuth<{ email: string }>()
</script>

<template>
  <div>
    <p id="ready">
      {{ ready }}
    </p>
    <p id="logged-in">
      {{ loggedIn }}
    </p>
    <p id="user">
      {{ user?.email ?? 'anonymous' }}
    </p>
    <NuxtPage />
  </div>
</template>
