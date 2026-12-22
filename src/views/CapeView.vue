<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref } from 'vue'
import {
  PhCheck,
  PhFlagBanner,
  PhInfo,
  PhProhibit,
  PhTrash,
  PhUploadSimple,
} from '@phosphor-icons/vue'
import { useAuthStore } from '@/stores/auth'
import { errorInfo, type CapeOption } from '@/lib/api'
import { MAX_CAPES, validateCapeFile } from '@/lib/skins'
import NoticeMessage from '@/components/NoticeMessage.vue'
import AnimatedModal from '@/components/AnimatedModal.vue'
const SkinViewer = defineAsyncComponent(() => import('@/components/SkinViewer.vue'))

const auth = useAuthStore()
const busy = ref(false),
  loading = ref(true),
  dragging = ref(false)
const failure = ref({ message: '', diagnostic: '' }),
  success = ref('')
const pendingPreview = ref<string | null>(null),
  pendingName = ref('')
const pendingDelete = ref<CapeOption | null>(null)
let alive = true

const selectedUrl = computed(() => pendingPreview.value ?? auth.cape?.url ?? null)
const atLimit = computed(() => auth.capes.length >= MAX_CAPES)
const isSelected = (cape: CapeOption | null) =>
  pendingPreview.value === null && (cape ? auth.cape?.url === cape.url : !auth.cape)

function limitReached() {
  failure.value = {
    message: `Podés guardar hasta ${MAX_CAPES} capas. Eliminá una antes de subir otra.`,
    diagnostic: '',
  }
}

function clearPreview() {
  if (pendingPreview.value) URL.revokeObjectURL(pendingPreview.value)
  pendingPreview.value = null
  pendingName.value = ''
}

async function load() {
  loading.value = true
  failure.value = { message: '', diagnostic: '' }
  try {
    await Promise.all([auth.loadProfile(), auth.loadCapes()])
  } catch (error) {
    if (alive) failure.value = errorInfo(error)
  } finally {
    if (alive) loading.value = false
  }
}

async function selectCape(cape: CapeOption | null) {
  if (busy.value || isSelected(cape)) return
  busy.value = true
  failure.value = { message: '', diagnostic: '' }
  success.value = ''
  try {
    await auth.selectCape(cape?.id ?? null)
    success.value = cape
      ? 'Capa aplicada. Ingresá de nuevo al mundo o servidor para verla.'
      : 'Capa quitada del perfil.'
  } catch (error) {
    failure.value = errorInfo(error)
  } finally {
    busy.value = false
  }
}

async function choose(file?: File) {
  if (!file || busy.value || loading.value) return
  if (atLimit.value) {
    limitReached()
    return
  }
  busy.value = true
  failure.value = { message: '', diagnostic: '' }
  success.value = ''
  try {
    await validateCapeFile(file)
    clearPreview()
    pendingPreview.value = URL.createObjectURL(file)
    pendingName.value = file.name
    await auth.uploadCape(file)
    clearPreview()
    success.value = 'Capa subida y aplicada. Ingresá de nuevo al mundo o servidor para verla.'
  } catch (error) {
    clearPreview()
    if (alive) failure.value = errorInfo(error)
  } finally {
    busy.value = false
  }
}
function chooseInput(event: Event) {
  const input = event.target as HTMLInputElement
  void choose(input.files?.[0])
  input.value = ''
}
function drop(event: DragEvent) {
  dragging.value = false
  void choose(event.dataTransfer?.files[0])
}

function closeDelete(open: boolean) {
  if (!open) pendingDelete.value = null
}

async function removeCape() {
  const cape = pendingDelete.value
  if (!cape || busy.value) return
  busy.value = true
  failure.value = { message: '', diagnostic: '' }
  success.value = ''
  try {
    await auth.deleteCape(cape.id)
    pendingDelete.value = null
    success.value = 'Capa eliminada de tu colección.'
  } catch (error) {
    failure.value = errorInfo(error)
  } finally {
    busy.value = false
  }
}

onMounted(() => {
  if (auth.profileLoaded && auth.capesLoaded) loading.value = false
  else void load()
})
onBeforeUnmount(() => {
  alive = false
  clearPreview()
})
</script>

<template>
  <div class="section-heading">
    <div>
      <h2>Selector de capas</h2>
      <p class="muted">Elegí una capa personalizada para tu personaje.</p>
    </div>
    <span class="badge" :class="{ 'badge-pending': pendingPreview }">{{
      pendingPreview ? 'Subiendo capa' : `${auth.capes.length}/${MAX_CAPES} capas`
    }}</span>
  </div>
  <div class="skin-editor-grid">
    <div class="stack-lg">
      <NoticeMessage kind="error" v-bind="failure" />
      <NoticeMessage kind="success" :message="success" />
      <section class="panel">
        <div class="panel-heading">
          <PhFlagBanner :size="20" />
          <div>
            <h3>Capas guardadas</h3>
            <p>Seleccioná la capa visible en Minecraft.</p>
          </div>
        </div>
        <fieldset :disabled="busy || loading">
          <div class="cape-grid" role="radiogroup" aria-label="Capas disponibles">
            <button
              type="button"
              class="cape-option"
              :class="{ selected: isSelected(null) }"
              role="radio"
              :aria-checked="isSelected(null)"
              @click="selectCape(null)"
            >
              <span class="cape-thumb cape-none"><PhProhibit :size="24" /></span>
              <span class="cape-name">Sin capa</span>
              <PhCheck v-if="isSelected(null)" :size="16" class="cape-check" />
            </button>
            <div v-for="(cape, index) in auth.capes" :key="cape.id" class="cape-card">
              <button
                type="button"
                class="cape-option"
                :class="{ selected: isSelected(cape) }"
                role="radio"
                :aria-checked="isSelected(cape)"
                :aria-label="`Aplicar capa ${auth.capes.length - index}`"
                @click="selectCape(cape)"
              >
                <img class="cape-thumb" :src="cape.url" alt="" />
                <span class="cape-name">Capa {{ auth.capes.length - index }}</span>
                <PhCheck v-if="isSelected(cape)" :size="16" class="cape-check" />
              </button>
              <button
                type="button"
                class="cape-delete"
                :aria-label="`Eliminar capa ${auth.capes.length - index}`"
                title="Eliminar capa"
                @click="pendingDelete = cape"
              >
                <PhTrash :size="14" />
              </button>
            </div>
          </div>
          <p v-if="!auth.capes.length && !loading" class="field-hint cape-empty">
            Todavía no subiste capas. Elegí un PNG de 64 × 32 o HD para comenzar.
          </p>
          <div class="cape-upload">
            <label
              class="drop-zone cape-drop-zone"
              :class="{ dragging: dragging && !atLimit, disabled: atLimit }"
              :aria-disabled="atLimit"
              @dragover.prevent="!atLimit && (dragging = true)"
              @dragleave.prevent="dragging = false"
              @drop.prevent="drop"
            >
              <input
                type="file"
                class="sr-only"
                accept="image/png"
                aria-label="Elegir archivo de capa"
                :disabled="atLimit"
                @change="chooseInput"
              />
              <span class="drop-icon"><PhUploadSimple :size="25" /></span
              ><strong>{{ atLimit ? 'Límite alcanzado' : pendingName || 'Subí tu capa' }}</strong
              ><span v-if="!atLimit"
                >o <span class="underlined">elegí un archivo</span></span
              ><small>{{
                atLimit
                  ? 'Eliminá una capa para subir otra'
                  : 'PNG · 64 × 32 o HD hasta 1024 × 512 · Hasta 1 MiB'
              }}</small>
            </label>
            <div v-if="pendingPreview" class="selected-file">
              <PhFlagBanner :size="20" />
              <div>
                <strong :title="pendingName">{{ pendingName }}</strong
                ><span>Subiendo y aplicando…</span>
              </div>
              <span class="badge">Local</span>
            </div>
          </div>
        </fieldset>
      </section>
      <div class="subtle-note">
        <PhInfo :size="18" />
        <p>
          Las capas se guardan en tu cuenta y se incluyen en el perfil de Minecraft. Podés cambiar
          de capa cuando quieras o volver a «Sin capa».
        </p>
      </div>
      <section v-if="auth.cape" class="panel remove-panel">
        <div>
          <h3>Capa actual</h3>
          <p class="muted">Quitá la capa visible sin eliminarla de tu colección.</p>
        </div>
        <button
          class="button button-danger"
          :disabled="busy || loading"
          @click="selectCape(null)"
        >
          <PhProhibit :size="15" /> Quitar capa
        </button>
      </section>
    </div>
    <section class="panel editor-viewer-panel" aria-label="Vista previa de tu personaje">
      <div v-if="loading" class="viewer-loading"><span class="spinner" /> Cargando perfil…</div>
      <SkinViewer
        v-else
        :src="auth.skin?.url ?? null"
        :model="auth.skin?.model ?? 'default'"
        :cape="selectedUrl"
      />
      <div class="viewer-credit">
        Visor interactivo con
        <a href="https://skin3d.cosmicfi.dev" target="_blank" rel="noreferrer">skin3d</a>
      </div>
    </section>
  </div>
  <AnimatedModal
    :open="!!pendingDelete"
    title="Eliminar capa"
    :busy="busy"
    @update:open="closeDelete"
  >
    <p>
      La capa se eliminará de tu colección. Si está aplicada, tu personaje volverá a mostrarse sin
      capa.
    </p>
    <NoticeMessage v-if="failure.message" kind="error" v-bind="failure" />
    <template #footer
      ><button class="button" :disabled="busy" autofocus @click="pendingDelete = null">
        Cancelar</button
      ><button class="button button-danger" :disabled="busy" @click="removeCape">
        <span v-if="busy" class="spinner" /><PhTrash v-else :size="15" />{{
          busy ? 'Eliminando…' : 'Eliminar'
        }}
      </button></template
    >
  </AnimatedModal>
</template>
