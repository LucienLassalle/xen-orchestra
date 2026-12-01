import type { FrontXoAlarm } from '@/modules/alarm/remote-resources/use-xo-alarm-collection.ts'
import type { FrontXoHost } from '@/modules/host/remote-resources/use-xo-host-collection.ts'
import type { HostRaidHealth } from '@/modules/host/types/raid-health.type.ts'
import { fetchGet } from '@/shared/utils/fetch.util.ts'
import { useIntervalFn } from '@vueuse/core'
import { computed, ref, toValue, watch, type MaybeRefOrGetter } from 'vue'

export function useXoHostRaidAlerts(hosts: MaybeRefOrGetter<FrontXoHost[]>) {
  const raidAlarms = ref<FrontXoAlarm[]>([])
  const areRaidHealthReady = ref(false)
  const hasRaidHealthError = ref(false)
  const isFetching = ref(false)

  const hostIds = computed(() =>
    toValue(hosts)
      .filter(host => host.productBrand === 'XCP-ng')
      .map(host => host.id)
      .sort()
      .join(',')
  )

  async function refresh() {
    if (isFetching.value) {
      return
    }

    isFetching.value = true
    hasRaidHealthError.value = false
    try {
      const currentHosts = toValue(hosts).filter(host => host.productBrand === 'XCP-ng')
      const results = await Promise.all(
        currentHosts.map(async host => {
          try {
            const health = await fetchGet<HostRaidHealth | null>(`hosts/${host.id}/mdadm`)
            if (health === null) {
              return []
            }

            const arrays = health.arrays ?? []
            if (arrays.length === 0 && health.raid?.State !== undefined) {
              const raidState = health.raid.State.toLowerCase()
              if (!['clean', 'active'].includes(raidState)) {
                return [
                  {
                    id: `raid-health:${host.id}:legacy` as FrontXoAlarm['id'],
                    type: 'message' as const,
                    time: Date.now(),
                    body: { name: `Software RAID: ${health.raid.State}`, value: '100' },
                    object: { type: 'host' as const, uuid: host.uuid },
                  },
                ]
              }
            }

            const unhealthyArrays = arrays.filter(array => !array.healthy)
            return unhealthyArrays.flatMap(array => {
              const unhealthyMembers = array.volumes.filter(member => !member.healthy)
              const descriptions =
                unhealthyMembers.length === 0
                  ? [`${array.device}: ${array.raid.State ?? 'unhealthy'}`]
                  : unhealthyMembers.map(member => `${array.device}: ${member.device ?? 'missing'} (${member.state})`)

              return descriptions.map((description, index) => ({
                id: `raid-health:${host.id}:${array.device}:${index}` as FrontXoAlarm['id'],
                type: 'message' as const,
                time: Date.now(),
                body: { name: description, value: '100' },
                object: { type: 'host' as const, uuid: host.uuid },
              }))
            })
          } catch (error) {
            hasRaidHealthError.value = true
            console.error(`Failed to retrieve RAID health for host ${host.id}`, error)
            return []
          }
        })
      )

      raidAlarms.value = results.flat()
    } finally {
      areRaidHealthReady.value = true
      isFetching.value = false
    }
  }

  watch(hostIds, refresh, { immediate: true })
  useIntervalFn(refresh, 60_000)

  return {
    raidAlarms: computed(() => raidAlarms.value),
    areRaidHealthReady,
    hasRaidHealthError,
  }
}
