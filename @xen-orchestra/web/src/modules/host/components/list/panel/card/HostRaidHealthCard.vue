<template>
  <UiPanelCard v-if="host.productBrand === 'XCP-ng'">
    <UiPanelCardTitle size="medium" :label="t('software-raid')" />
    <p v-if="isFetching && health === undefined" class="text-muted">{{ t('loading-raid-health') }}</p>
    <p v-else-if="error" class="text-danger">{{ t('raid-health-unavailable') }}</p>
    <p v-else-if="health === null" class="text-muted">
      {{ t('raid-health-unavailable') }}
    </p>
    <p v-else-if="arrays.length === 0" class="text-muted">{{ t('no-raid-arrays') }}</p>
    <div v-else class="arrays">
      <section v-for="array in arrays" :key="array.device" class="array">
        <div class="array-title">
          <strong>{{ array.device }}</strong>
          <span :class="array.healthy ? 'text-success' : 'text-danger'">
            {{ array.healthy ? t('raid-healthy') : t('raid-needs-attention') }}
          </span>
          <span v-if="confirmingStop !== array.device && confirmingDelete !== array.device">
            <UiButton
              size="small"
              variant="tertiary"
              accent="danger"
              :disabled="isBusy"
              @click="confirmingStop = array.device"
            >
              {{ t('raid-stop-array') }}
            </UiButton>
            <UiButton
              size="small"
              variant="tertiary"
              accent="danger"
              :disabled="isBusy"
              @click="confirmingDelete = array.device"
            >
              {{ t('raid-delete-array') }}
            </UiButton>
          </span>
          <span v-else-if="confirmingDelete === array.device" class="confirmation">
            {{ t('raid-confirm-delete', { raid: array.device }) }}
            <UiButton
              size="small"
              variant="secondary"
              accent="danger"
              :busy="isBusy"
              :disabled="isBusy"
              @click="deleteArray(array.device)"
            >
              {{ t('raid-confirm-delete-action') }}
            </UiButton>
            <UiButton
              size="small"
              variant="tertiary"
              accent="brand"
              :disabled="isBusy"
              @click="confirmingDelete = undefined"
            >
              {{ t('cancel') }}
            </UiButton>
          </span>
          <span v-else class="confirmation">
            {{ t('raid-confirm-stop', { raid: array.device }) }}
            <UiButton
              size="small"
              variant="secondary"
              accent="danger"
              :busy="isBusy"
              :disabled="isBusy"
              @click="stopArray(array.device)"
            >
              {{ t('raid-confirm-stop-action') }}
            </UiButton>
            <UiButton
              size="small"
              variant="tertiary"
              accent="brand"
              :disabled="isBusy"
              @click="confirmingStop = undefined"
            >
              {{ t('cancel') }}
            </UiButton>
          </span>
        </div>
        <ul>
          <li v-for="member in array.volumes" :key="`${member.raidDevice}-${member.number}`">
            <span :class="member.healthy ? '' : 'text-danger'">
              {{ member.device ?? t('raid-member-missing') }} — {{ member.state }}
            </span>
            <template v-if="member.device !== null && member.state === 'faulty' && availableDisks.length > 0">
              <select v-model="replacementDisks[array.device + member.device]" :disabled="isBusy">
                <option value="">{{ t('raid-select-replacement') }}</option>
                <option v-for="disk in availableDisks" :key="disk.device" :value="disk.device">
                  {{ diskLabel(disk) }}
                </option>
              </select>
              <UiButton
                size="small"
                variant="tertiary"
                accent="warning"
                :busy="isBusy"
                :disabled="isBusy || !replacementDisks[array.device + member.device]"
                @click="replaceMember(array.device, member)"
              >
                {{ t('raid-replace-member') }}
              </UiButton>
            </template>
            <template v-if="canRemove(member)">
              <UiButton
                v-if="confirmingMember !== `${array.device}:${member.device}`"
                size="small"
                variant="tertiary"
                accent="danger"
                :disabled="isBusy"
                @click="confirmingMember = `${array.device}:${member.device}`"
              >
                {{ t('raid-remove-member') }}
              </UiButton>
              <span v-else class="confirmation">
                {{ t('raid-confirm-remove', { device: member.device }) }}
                <UiButton
                  size="small"
                  variant="secondary"
                  accent="danger"
                  :busy="isBusy"
                  :disabled="isBusy"
                  @click="removeMember(array.device, member)"
                >
                  {{ t('raid-confirm-remove-action') }}
                </UiButton>
                <UiButton
                  size="small"
                  variant="tertiary"
                  accent="brand"
                  :disabled="isBusy"
                  @click="confirmingMember = undefined"
                >
                  {{ t('cancel') }}
                </UiButton>
              </span>
            </template>
          </li>
        </ul>
        <form class="array-action" @submit.prevent="addMember(array.device)">
          <label>
            {{ t('raid-add-disk') }}
            <select v-model="additionDisks[array.device]" :disabled="isBusy || availableDisks.length === 0">
              <option value="">{{ t('raid-select-disk') }}</option>
              <option v-for="disk in availableDisks" :key="disk.device" :value="disk.device">
                {{ diskLabel(disk) }}
              </option>
            </select>
          </label>
          <UiButton
            size="small"
            variant="secondary"
            accent="brand"
            :busy="isBusy"
            :disabled="isBusy || !additionDisks[array.device]"
            @click="addMember(array.device)"
          >
            {{ t('raid-add-disk-action') }}
          </UiButton>
        </form>
      </section>
    </div>
    <details class="create-array">
      <summary>{{ t('raid-create-array') }}</summary>
      <form class="array-action" @submit.prevent="createArray">
        <label>
          {{ t('raid-name') }}
          <input
            v-model="newRaidName"
            maxlength="64"
            required
            pattern="[a-zA-Z0-9][a-zA-Z0-9_.-]*"
            :disabled="isBusy"
          />
        </label>
        <label>
          {{ t('raid-level') }}
          <select v-model.number="newRaidLevel" :disabled="isBusy">
            <option :value="0">RAID 0</option>
            <option :value="1">RAID 1</option>
            <option :value="5">RAID 5</option>
            <option :value="6">RAID 6</option>
            <option :value="10">RAID 10</option>
          </select>
        </label>
        <label>
          {{ t('raid-select-disks') }}
          <select v-model="selectedCreateDisks" multiple size="4" :disabled="isBusy || availableDisks.length === 0">
            <option v-for="disk in availableDisks" :key="disk.device" :value="disk.device">
              {{ diskLabel(disk) }}
            </option>
          </select>
        </label>
        <UiButton
          size="small"
          variant="secondary"
          accent="brand"
          :busy="isBusy"
          :disabled="isBusy || !isCreateValid"
          @click="createArray"
        >
          {{ t('raid-create-array-action') }}
        </UiButton>
      </form>
    </details>
    <details v-if="unavailableDisks.length > 0" class="unavailable-disks">
      <summary>{{ t('raid-unavailable-disks', { count: unavailableDisks.length }) }}</summary>
      <ul>
        <li v-for="disk in unavailableDisks" :key="disk.device">
          <span :class="disk.wipeable ? 'text-warning' : 'text-muted'">
            {{ diskLabel(disk) }} — {{ diskReason(disk) }}
          </span>
          <template v-if="disk.wipeable">
            <UiButton
              v-if="confirmingWipe !== disk.device"
              size="small"
              variant="tertiary"
              accent="danger"
              :disabled="isBusy"
              @click="confirmingWipe = disk.device"
            >
              {{ t('raid-wipe-disk') }}
            </UiButton>
            <span v-else class="confirmation">
              {{ t('raid-confirm-wipe', { device: disk.device }) }}
              <UiButton
                size="small"
                variant="secondary"
                accent="danger"
                :busy="isBusy"
                :disabled="isBusy"
                @click="wipeDisk(disk.device)"
              >
                {{ t('raid-confirm-wipe-action') }}
              </UiButton>
              <UiButton
                size="small"
                variant="tertiary"
                accent="brand"
                :disabled="isBusy"
                @click="confirmingWipe = undefined"
              >
                {{ t('cancel') }}
              </UiButton>
            </span>
          </template>
        </li>
      </ul>
    </details>
    <p v-if="disksError" class="text-danger">{{ t('raid-disks-unavailable') }}</p>
    <p v-if="actionError" class="text-danger">{{ actionError }}</p>
  </UiPanelCard>
</template>

<script lang="ts" setup>
import type { FrontXoHost } from '@/modules/host/remote-resources/use-xo-host-collection.ts'
import type { HostRaidHealth, RaidDisk, RaidMemberHealth } from '@/modules/host/types/raid-health.type.ts'
import { fetchGet, fetchPost } from '@/shared/utils/fetch.util.ts'
import UiButton from '@core/components/ui/button/UiButton.vue'
import UiPanelCard from '@core/components/ui/panel-card/UiPanelCard.vue'
import UiPanelCardTitle from '@core/components/ui/panel-card-title/UiPanelCardTitle.vue'
import { formatSize } from '@core/utils/size.util.ts'
import { useIntervalFn } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'

const { host } = defineProps<{
  host: FrontXoHost
}>()

const { t } = useI18n()
const health = ref<HostRaidHealth | null>()
const disks = ref<RaidDisk[]>([])
const availableDisks = computed(() => disks.value.filter(disk => disk.available))
const unavailableDisks = computed(() => disks.value.filter(disk => !disk.available))
const arrays = computed(() => health.value?.arrays ?? [])
const error = ref<unknown>()
const disksError = ref(false)
const actionError = ref<string>()
const isFetching = ref(false)
const isBusy = ref(false)
const confirmingMember = ref<string>()
const confirmingStop = ref<string>()
const confirmingDelete = ref<string>()
const confirmingWipe = ref<string>()
const additionDisks = ref<Record<string, string>>({})
const replacementDisks = ref<Record<string, string>>({})
const newRaidName = ref('')
const newRaidLevel = ref(1)
const selectedCreateDisks = ref<string[]>([])
const minimumDisks = computed(() => (newRaidLevel.value === 5 ? 3 : newRaidLevel.value >= 6 ? 4 : 2))
const isValidRaidName = computed(() => /^[a-zA-Z0-9][a-zA-Z0-9_.-]{0,63}$/.test(newRaidName.value))
const isCreateValid = computed(
  () =>
    isValidRaidName.value &&
    selectedCreateDisks.value.length >= minimumDisks.value &&
    (newRaidLevel.value !== 10 || selectedCreateDisks.value.length % 2 === 0)
)

async function refresh() {
  if (isFetching.value) {
    return
  }

  isFetching.value = true
  error.value = undefined
  try {
    health.value = await fetchGet<HostRaidHealth | null>(`hosts/${host.id}/mdadm`)
  } catch (fetchError) {
    error.value = fetchError
  } finally {
    isFetching.value = false
  }
}

async function refreshDisks() {
  disksError.value = false
  try {
    disks.value = await fetchGet<RaidDisk[]>(`hosts/${host.id}/raid-disks`)
  } catch {
    disksError.value = true
  }
}

watch(
  () => host.id,
  () => {
    void refresh()
    void refreshDisks()
  },
  { immediate: true }
)
useIntervalFn(refresh, 30_000)
useIntervalFn(refreshDisks, 30_000)

function diskLabel(disk: RaidDisk) {
  const size = Number(disk.size)
  return [disk.device, '—', Number.isFinite(size) ? formatSize(size, 1) : disk.size, disk.model]
    .filter(Boolean)
    .join(' ')
}

function diskReason(disk: RaidDisk) {
  switch (disk.reason) {
    case 'in-use':
      return t('raid-disk-reason-in-use', { holders: disk.holders.join(', ') })
    case 'raid-member':
      return t(
        disk.raidMember?.assembled ? 'raid-disk-reason-raid-member-out-of-sync' : 'raid-disk-reason-raid-member',
        {
          name: disk.raidMember?.name ?? disk.raidMember?.uuid ?? '?',
        }
      )
    case 'signatures':
      return t('raid-disk-reason-signatures', { signatures: disk.signatures.join(', ') })
    case null:
      return ''
    default:
      return t(`raid-disk-reason-${disk.reason}`)
  }
}

function canRemove(member: RaidMemberHealth) {
  return member.device !== null && ['faulty', 'spare'].includes(member.state)
}

async function performAction(path: string, body: Record<string, unknown>) {
  isBusy.value = true
  actionError.value = undefined
  try {
    await fetchPost(`hosts/${host.id}/actions/${path}`, body)
    confirmingMember.value = undefined
    confirmingStop.value = undefined
    confirmingDelete.value = undefined
    confirmingWipe.value = undefined
    await Promise.all([refresh(), refreshDisks()])
  } catch (error) {
    actionError.value = error instanceof Error ? error.message : String(error)
  } finally {
    isBusy.value = false
  }
}

function createArray() {
  return performAction('raid-create', {
    name: newRaidName.value,
    level: newRaidLevel.value,
    devices: selectedCreateDisks.value,
  })
}

function addMember(raid: string) {
  const device = additionDisks.value[raid]
  if (device === undefined || device === '') {
    return
  }
  return performAction('raid-add-member', { raid, device })
}

function replaceMember(raid: string, member: RaidMemberHealth) {
  if (member.device === null) {
    return
  }
  const newDevice = replacementDisks.value[raid + member.device]
  if (newDevice === undefined || newDevice === '') {
    return
  }
  return performAction('raid-replace-member', { raid, oldDevice: member.device, newDevice })
}

function removeMember(raid: string, member: RaidMemberHealth) {
  if (member.device === null) {
    return
  }
  return performAction('raid-remove-member', { raid, device: member.device })
}

function stopArray(raid: string) {
  return performAction('raid-stop', { raid })
}

function deleteArray(raid: string) {
  return performAction('raid-delete', { raid })
}

function wipeDisk(device: string) {
  return performAction('raid-wipe-disk', { device })
}
</script>

<style lang="postcss" scoped>
.arrays {
  display: flex;
  flex-direction: column;
  gap: 1.2rem;
}

.array-title {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.8rem;
}

.array ul {
  padding-inline-start: 1.6rem;
}

.array li {
  margin-block: 0.4rem;
}

.confirmation {
  display: inline-flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 0.4rem;
}

.array-action {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 0.8rem;
  margin-block: 0.8rem;
}

.array-action label {
  display: flex;
  flex-direction: column;
  gap: 0.3rem;
}

.create-array,
.unavailable-disks {
  margin-block-start: 1.2rem;
}

.unavailable-disks ul {
  padding-inline-start: 1.6rem;
}

.unavailable-disks li {
  margin-block: 0.4rem;
}

.create-array summary,
.unavailable-disks summary {
  cursor: pointer;
  font-weight: 600;
}

input,
select {
  max-width: 100%;
}
</style>
