<script setup lang="ts">
import { computed } from 'vue'
import { PhDiscordLogo, PhWarning } from '@phosphor-icons/vue'
import AnimatedModal from '@/components/AnimatedModal.vue'
import { useAuthStore } from '@/stores/auth'

const props = withDefaults(defineProps<{ invite?: string }>(), {
  invite: 'https://discord.com/invite/7VaqSrPukm',
})
const auth = useAuthStore()
const open = computed({
  get: () => !!auth.banNotice,
  set: (value: boolean) => {
    if (!value) auth.dismissBan()
  },
})
const banDate = computed(() => {
  const value = auth.banNotice?.bannedAt
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime())
    ? null
    : new Intl.DateTimeFormat('es', { dateStyle: 'long', timeStyle: 'short' }).format(date)
})
</script>

<template>
  <AnimatedModal v-model:open="open" title="Cuenta suspendida">
    <div class="ban-heading">
      <span class="ban-heading-icon" aria-hidden="true"><PhWarning :size="20" /></span>
      <p>
        Tu cuenta de CubicLauncher está suspendida. No podés ingresar a la web ni al launcher
        mientras dure la suspensión.
      </p>
    </div>
    <div class="ban-reason">
      <span>Motivo de la suspensión</span>
      <p>{{ auth.banNotice?.reason ?? 'El equipo no registró un motivo.' }}</p>
    </div>
    <p v-if="banDate" class="ban-date">Fecha de la suspensión: {{ banDate }}</p>
    <p>
      Todas las sesiones y tokens de acceso de esta cuenta quedaron invalidados. Si creés que es
      un error, contactá al equipo de CubicLauncher.
    </p>
    <template #footer>
      <a class="button" :href="props.invite" target="_blank" rel="noopener noreferrer">
        <PhDiscordLogo :size="16" />Contactar soporte
      </a>
      <button type="button" class="button button-primary" @click="auth.dismissBan()">
        Entendido
      </button>
    </template>
  </AnimatedModal>
</template>
