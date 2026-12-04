import _ from 'intl'
import ActionButton from 'action-button'
import BulkIcons from 'bulk-icons'
import Component from 'base-component'
import Copiable from 'copiable'
import decorate from 'apply-decorators'
import Icon from 'icon'
import PropTypes from 'prop-types'
import React from 'react'
import SelectFiles from 'select-files'
import StateButton from 'state-button'
import TabButton from 'tab-button'
import Tooltip from 'tooltip'
import Upgrade from 'xoa-upgrade'
import { addSubscriptions, compareVersions, connectStore, formatSize, getIscsiPaths } from 'utils'
import { confirm, form } from 'modal'
import { Container, Row, Col } from 'grid'
import { CustomFields } from 'custom-fields'
import { createGetObject, createGetObjectsOfType, createSelector } from 'selectors'
import { forEach, isEmpty, map, noop } from 'lodash'
import { FormattedRelative, FormattedTime } from 'react-intl'
import { Sr } from 'render-xo-item'
import { Text } from 'editable'
import { Toggle, Select, SizeInput } from 'form'
import { error, success } from 'notification'
import * as xoaPlans from 'xoa-plans'
import {
  addRaidDisk,
  createRaid,
  deleteRaid,
  detachHost,
  disableHost,
  editHost,
  editPusb,
  enableAdvancedLiveTelemetry,
  enableHost,
  forgetHost,
  hidePcis,
  installSupplementalPack,
  isHyperThreadingEnabledHost,
  isPciHidden,
  isPciPassthroughAvailable,
  isNetDataInstalledOnHost,
  getPlugin,
  getSmartctlHealth,
  getSmartctlInformation,
  getRaidDisks,
  replaceRaidDisk,
  restartHost,
  setControlDomainMemory,
  setHostsMultipathing,
  setRemoteSyslogHost,
  setSchedulerGranularity,
  stopRaid,
  subscribeMdadmHealth,
  subscribeSchedulerGranularity,
  toggleMaintenanceMode,
  wipeRaidDisk,
} from 'xo'

import SortedTable from 'sorted-table'
import { installCertificate } from './install-certificate'

const ALLOW_INSTALL_SUPP_PACK = process.env.XOA_PLAN > 1
const ALLOW_SMART_REBOOT = xoaPlans.CURRENT.value >= xoaPlans.PREMIUM.value
const PUSBS_COLUMNS = [
  {
    name: _('vendorId'),
    itemRenderer: pusb => pusb.vendorId,
  },
  {
    name: _('description'),
    itemRenderer: pusb => pusb.description,
  },
  {
    name: _('version'),
    itemRenderer: pusb => pusb.version,
  },
  {
    name: _('labelSpeed'),
    itemRenderer: pusb => pusb.speed,
  },
  {
    name: _('enabled'),
    itemRenderer: pusb => {
      const _editPusb = value => editPusb(pusb, { enabled: value })
      return <Toggle value={pusb.passthroughEnabled} onChange={_editPusb} />
    },
  },
]
const PCIS_COLUMNS = [
  {
    name: _('id'),
    itemRenderer: pci => {
      const { uuid } = pci
      return (
        <Copiable data={uuid} tagName='p'>
          {uuid.slice(4, 8)}
        </Copiable>
      )
    },
  },
  {
    default: true,
    name: _('pciId'),
    itemRenderer: pci => pci.pci_id,
    sortCriteria: pci => pci.pci_id,
  },
  {
    name: _('className'),
    itemRenderer: pci => pci.class_name,
    sortCriteria: pci => pci.class_name,
  },
  {
    name: _('deviceName'),
    itemRenderer: pci => pci.device_name,
    sortCriteria: pci => pci.device_name,
  },
  {
    name: _('passthroughEnabled'),
    itemRenderer: (pci, { pciStateById, isPciPassthroughAvailable }) => {
      if (pciStateById === undefined) {
        return <Icon icon='loading' />
      }

      if (!isPciPassthroughAvailable) {
        return (
          <Tooltip content={_('onlyAvailableXcp8.3OrHigher')}>
            <Toggle disabled />
          </Tooltip>
        )
      }

      const { error, isHidden } = pciStateById[pci.id]
      if (error !== undefined) {
        return (
          <Tooltip content={error}>
            <Icon icon='alarm' color='text-danger' />
          </Tooltip>
        )
      }

      const _hidePcis = value => hidePcis([pci], value)
      return <Toggle value={isHidden} onChange={_hidePcis} />
    },
    sortCriteria: (pci, { pciStateById }) => pciStateById?.[pci.id]?.isHidden,
  },
]
const PCIS_ACTIONS = [
  {
    handler: pcis => hidePcis(pcis, false),
    icon: 'toggle-off',
    label: _('disable'),
    level: 'primary',
  },
  {
    handler: pcis => hidePcis(pcis, true),
    icon: 'toggle-on',
    label: _('enable'),
    level: 'primary',
  },
]

const SCHED_GRAN_TYPE_OPTIONS = [
  {
    label: _('core'),
    value: 'core',
  },
  {
    label: _('cpu'),
    value: 'cpu',
  },
  {
    label: _('socket'),
    value: 'socket',
  },
]

const downloadLogs = async uuid => {
  await confirm({
    title: _('hostDownloadLogs'),
    body: _('hostDownloadLogsContainEntireHostLogs'),
  })
  window.open(`./rest/v0/hosts/${uuid}/logs.tgz`)
}

const forceReboot = host => restartHost(host, true)

const smartReboot = ALLOW_SMART_REBOOT
  ? host => restartHost(host, false, true, false, false) // don't force, suspend resident VMs, don't bypass blocked suspend, don't bypass current VM check
  : () => {}

const formatPack = ({ name, author, description, version }, key) => (
  <tr key={key}>
    <th>{_('supplementalPackTitle', { author, name })}</th>
    <td>{description}</td>
    <td>{version}</td>
  </tr>
)

const getPackId = ({ author, name }) => `${author}\0${name}`

const SetControlDomainMemory = ({ value, onChange }) => (
  <Container>
    <Row className='mb-1'>
      <Col>
        <Icon icon='error' /> {_('setControlDomainMemoryMessage')}
      </Col>
    </Row>
    <Row>
      <Col size={6}>{_('vmMemory')}</Col>
      <Col size={6}>
        <SizeInput required value={value} onChange={onChange} />
      </Col>
    </Row>
  </Container>
)

const MultipathableSrs = decorate([
  connectStore({
    pbds: createGetObjectsOfType('PBD').filter(
      (_, { hostId }) =>
        pbd =>
          pbd.host === hostId && Boolean(pbd.otherConfig.multipathed)
    ),
  }),
  ({ pbds }) =>
    isEmpty(pbds) ? (
      <div>{_('hostNoIscsiSr')}</div>
    ) : (
      <Container>
        {map(pbds, pbd => {
          const [nActives, nPaths] = getIscsiPaths(pbd)
          const nSessions = pbd.otherConfig.iscsi_sessions
          return (
            <Row key={pbd.id}>
              <Col>
                <Sr id={pbd.SR} link newTab container={false} />{' '}
                {nActives !== undefined &&
                  nPaths !== undefined &&
                  _('hostMultipathingPaths', {
                    nActives,
                    nPaths,
                  })}{' '}
                {nSessions !== undefined && _('iscsiSessions', { nSessions })}
              </Col>
            </Row>
          )
        })}
      </Container>
    ),
])

MultipathableSrs.propTypes = {
  hostId: PropTypes.string.isRequired,
}

const getAvailableRaidDisks = disks => (disks ?? []).filter(disk => disk.available)

const renderRaidDiskLabel = disk => (
  <span>
    {disk.device} — {formatSize(Number(disk.size))}
    {disk.model ? ` ${disk.model}` : ''}
  </span>
)

const renderRaidDiskReason = disk => {
  switch (disk.reason) {
    case 'read-only':
      return _('raidDiskReasonReadOnly')
    case 'mounted':
      return _('raidDiskReasonMounted')
    case 'in-use':
      return _('raidDiskReasonInUse', { holders: disk.holders.join(', ') })
    case 'partitioned':
      return _('raidDiskReasonPartitioned')
    case 'raid-member':
      return _(disk.raidMember.assembled ? 'raidDiskReasonRaidMemberOutOfSync' : 'raidDiskReasonRaidMember', {
        name: disk.raidMember.name ?? disk.raidMember.uuid,
      })
    case 'signatures':
      return _('raidDiskReasonSignatures', { signatures: disk.signatures.join(', ') })
    default:
      return disk.reason
  }
}

class CreateRaidForm extends Component {
  _setName = event => {
    this.props.onChange({
      ...this.props.value,
      name: event.target.value,
    })
  }

  _setLevel = event => {
    this.props.onChange({
      ...this.props.value,
      level: +event.target.value,
    })
  }

  _toggleDevice = event => {
    const device = event.target.value
    const devices = new Set(this.props.value.devices)
    if (event.target.checked) {
      devices.add(device)
    } else {
      devices.delete(device)
    }
    this.props.onChange({
      ...this.props.value,
      devices: Array.from(devices),
    })
  }

  render() {
    const { disks, value } = this.props
    const usableDisks = getAvailableRaidDisks(disks)
    const unavailableDisks = (disks ?? []).filter(disk => !disk.available)

    return (
      <Container>
        <Row>
          <Col>
            <label htmlFor='raidName'>{_('raidName')}</label>
            <input
              className='form-control'
              id='raidName'
              onChange={this._setName}
              required
              value={value.name}
            />
          </Col>
        </Row>
        <Row className='mt-2'>
          <Col>
            <label htmlFor='raidLevel'>{_('raidLevel')}</label>
            <select className='form-control' id='raidLevel' onChange={this._setLevel} value={value.level}>
              {[0, 1, 5, 6, 10].map(level => (
                <option key={level} value={level}>
                  RAID {level}
                </option>
              ))}
            </select>
          </Col>
        </Row>
        <Row className='mt-2'>
          <Col>
            <strong>{_('raidDevices')}</strong>
            {usableDisks.length === 0 ? (
              <p className='text-muted mt-1'>{_('raidNoAvailableDisk')}</p>
            ) : (
              map(usableDisks, disk => (
                <label className='d-block mt-1' key={disk.device}>
                  <input
                    checked={value.devices.includes(disk.device)}
                    onChange={this._toggleDevice}
                    type='checkbox'
                    value={disk.device}
                  />{' '}
                  {renderRaidDiskLabel(disk)}
                </label>
              ))
            )}
          </Col>
        </Row>
        {unavailableDisks.length > 0 && (
          <Row className='mt-2'>
            <Col>
              <strong>{_('raidUnavailableDisks')}</strong>
              {map(unavailableDisks, disk => (
                <p className='text-muted mb-0' key={disk.device}>
                  {renderRaidDiskLabel(disk)} — {renderRaidDiskReason(disk)}
                </p>
              ))}
            </Col>
          </Row>
        )}
      </Container>
    )
  }
}

class ReplaceRaidDiskForm extends Component {
  _setField = field => event =>
    this.props.onChange({
      ...this.props.value,
      [field]: event.target.value,
    })

  render() {
    const { value, disks } = this.props
    const usableDisks = getAvailableRaidDisks(disks)

    return (
      <Container>
        {['raid', 'oldDevice', 'newDevice'].map(field => (
          <Row className={field === 'raid' ? '' : 'mt-2'} key={field}>
            <Col>
              <label>{_(field === 'raid' ? 'raidDevice' : field === 'oldDevice' ? 'raidOldDevice' : 'raidNewDevice')}</label>
              {field === 'raid' ? (
                <input
                  className='form-control'
                  onChange={this._setField(field)}
                  placeholder='/dev/md/data'
                  required
                  value={value[field]}
                />
              ) : (
                <select
                  className='form-control'
                  onChange={this._setField(field)}
                  required
                  value={value[field]}
                >
                  <option value=''>{_('noSelectedValue')}</option>
                  {map(usableDisks, disk => (
                    <option key={disk.device} value={disk.device}>
                      {renderRaidDiskLabel(disk)}
                    </option>
                  ))}
                </select>
              )}
            </Col>
          </Row>
        ))}
      </Container>
    )
  }
}

@addSubscriptions(props => ({
  schedGran: cb => subscribeSchedulerGranularity(props.host.id, cb),
  mdadmHealth: subscribeMdadmHealth(props.host),
}))
@connectStore(() => {
  const getControlDomain = createGetObject((_, { host }) => host.controlDomain)

  const getPgpus = createGetObjectsOfType('PGPU')
    .pick((_, { host }) => host.$PGPUs)
    .sort()

  const getPcis = createGetObjectsOfType('PCI').filter(
    (_, { host }) =>
      pci =>
        pci.$host === host.id
  )

  const getPusbs = createGetObjectsOfType('PUSB').filter(
    (_, { host }) =>
      pusb =>
        pusb.host === host.id
  )

  return {
    controlDomain: getControlDomain,
    pcis: getPcis,
    pgpus: getPgpus,
    pusbs: getPusbs,
  }
})
export default class extends Component {
  async componentDidMount() {
    const { host } = this.props
    const plugin = await getPlugin('netdata')
    const isNetDataPluginCorrectlySet = plugin !== undefined && plugin.loaded
    this.setState({ isNetDataPluginCorrectlySet })
    if (isNetDataPluginCorrectlySet) {
      this.setState({
        isNetDataPluginInstalledOnHost: await isNetDataInstalledOnHost(host),
      })
    }

    const smartctlHealth = await getSmartctlHealth(host).catch(console.error)
    const isSmartctlHealthEnabled = smartctlHealth != null
    const smartctlUnhealthyDevices = isSmartctlHealthEnabled
      ? Object.keys(smartctlHealth).filter(deviceName => smartctlHealth[deviceName] !== 'PASSED')
      : undefined

    let unhealthyDevicesAlerts
    if (smartctlUnhealthyDevices?.length > 0) {
      const unhealthyDeviceInformations = await getSmartctlInformation(host, smartctlUnhealthyDevices)
      unhealthyDevicesAlerts = map(unhealthyDeviceInformations, (value, key) => ({
        level: 'warning',
        render: <pre>{_('keyValue', { key, value: JSON.stringify(value, null, 2) })}</pre>,
      }))
    }

    const _isPciPassthroughAvailable = isPciPassthroughAvailable(host)
    const pciStateById = {}
    if (_isPciPassthroughAvailable) {
      await Promise.all(
        Object.keys(this.props.pcis).map(async id => {
          const pciSate = {}
          try {
            pciSate.isHidden = await isPciHidden(id)
          } catch (error) {
            console.error(error)
            pciSate.error = error.message
          }
          pciStateById[id] = pciSate
        })
      )
    }

    this.setState({
      isHtEnabled: await isHyperThreadingEnabledHost(host).catch(() => null),
      isSmartctlHealthEnabled,
      pciStateById,
      smartctlUnhealthyDevices,
      unhealthyDevicesAlerts,
      isPciPassthroughAvailable: _isPciPassthroughAvailable,
    })
  }

  _getPacks = createSelector(
    () => this.props.host.supplementalPacks,
    packs => {
      const uniqPacks = {}
      let packId, previousPack
      forEach(packs, pack => {
        packId = getPackId(pack)
        if (
          (previousPack = uniqPacks[packId]) === undefined ||
          compareVersions(pack.version, previousPack.version) > 0
        ) {
          uniqPacks[packId] = pack
        }
      })
      return uniqPacks
    }
  )

  displayMdadmStatus = createSelector(
    () => this.props.mdadmHealth,
    mdadmHealth => {
      if (mdadmHealth == null) {
        return _('installRaidPlugin')
      }

      const raidState = mdadmHealth.raid?.State
      if (raidState === undefined) {
        return _('noRaidInformationAvailable')
      }

      return mdadmHealth.healthy === false || !['clean', 'active'].includes(raidState)
        ? _('raidStateWarning', { state: raidState })
        : _('raidHealthy')
    }
  )

  _setSchedulerGranularity = value => setSchedulerGranularity(this.props.host.id, value)

  _setHostIscsiIqn = iscsiIqn =>
    confirm({
      icon: 'alarm',
      title: _('editHostIscsiIqnTitle'),
      body: (
        <div>
          <p>{_('editHostIscsiIqnMessage')}</p>
          <p className='text-muted'>
            <Icon icon='info' /> {_('uniqueHostIscsiIqnInfo')}
          </p>
        </div>
      ),
    }).then(() => editHost(this.props.host, { iscsiIqn }), noop)

  _setRemoteSyslogHost = value => setRemoteSyslogHost(this.props.host, value === '' ? null : value)

  // Always fetched right before opening a form, so that the list reflects the current state of the host
  _getRaidDisks = async () => {
    try {
      return await getRaidDisks(this.props.host)
    } catch (_error) {
      error(_('raidDevices'), _error.message)
      throw _error
    }
  }

  _createRaid = async () => {
    const { host } = this.props
    const disks = await this._getRaidDisks()
    const params = await form({
      defaultValue: {
        name: '',
        level: 1,
        devices: [],
      },
      header: (
        <span>
          <Icon icon='disk' /> {_('createRaid')}
        </span>
      ),
      render: props => <CreateRaidForm disks={disks} {...props} />,
      size: 'medium',
    })

    if (params.name === '' || params.devices.length < 2) {
      throw new Error(_('raidInvalidParameters'))
    }

    try {
      await createRaid(host, params.name, params.level, params.devices)
      success(_('createRaid'), _('raidCreated'))
    } catch (_error) {
      error(_('createRaid'), _error.message)
      throw _error
    }
  }

  _addRaidDisk = async () => {
    const { host } = this.props
    const disks = await this._getRaidDisks()
    const params = await form({
      defaultValue: {
        raid: '',
        device: '',
      },
      header: (
        <span>
          <Icon icon='disk' /> {_('addRaidDisk')}
        </span>
      ),
      render: props => (
        <Container>
          <Row>
            <Col>
              <label>{_('raidDevice')}</label>
              <input
                className='form-control'
                onChange={event => props.onChange({ ...props.value, raid: event.target.value })}
                placeholder='/dev/md/data'
                required
                value={props.value.raid}
              />
            </Col>
          </Row>
          <Row className='mt-2'>
            <Col>
              <label>{_('raidNewDevice')}</label>
              <select
                className='form-control'
                onChange={event => props.onChange({ ...props.value, device: event.target.value })}
                required
                value={props.value.device}
              >
                <option value=''>{_('noSelectedValue')}</option>
                {map(getAvailableRaidDisks(disks), disk => (
                  <option key={disk.device} value={disk.device}>
                    {renderRaidDiskLabel(disk)}
                  </option>
                ))}
              </select>
            </Col>
          </Row>
        </Container>
      ),
      size: 'medium',
    })

    if (params.raid === '' || params.device === '') {
      throw new Error(_('raidInvalidParameters'))
    }

    try {
      await addRaidDisk(host, params.raid, params.device)
      success(_('addRaidDisk'), _('raidDiskAdded'))
    } catch (_error) {
      error(_('addRaidDisk'), _error.message)
      throw _error
    }
  }

  _replaceRaidDisk = async () => {
    const { host } = this.props
    const disks = await this._getRaidDisks()
    const params = await form({
      defaultValue: {
        raid: '',
        oldDevice: '',
        newDevice: '',
      },
      header: (
        <span>
          <Icon icon='disk' /> {_('replaceRaidDisk')}
        </span>
      ),
      render: props => <ReplaceRaidDiskForm disks={disks} {...props} />,
      size: 'medium',
    })

    if (params.raid === '' || params.oldDevice === '' || params.newDevice === '') {
      throw new Error(_('raidInvalidParameters'))
    }

    try {
      await replaceRaidDisk(host, params.raid, params.oldDevice, params.newDevice)
      success(_('replaceRaidDisk'), _('raidDiskReplaced'))
    } catch (_error) {
      error(_('replaceRaidDisk'), _error.message)
      throw _error
    }
  }

  _stopRaid = async () => {
    const raid = await form({
      defaultValue: { raid: '' },
      header: (
        <span>
          <Icon icon='disk' /> {_('stopRaid')}
        </span>
      ),
      render: props => (
        <Container>
          <Row>
            <Col>
              <label>{_('raidDevice')}</label>
              <input
                className='form-control'
                onChange={event => props.onChange({ raid: event.target.value })}
                placeholder='/dev/md/data'
                required
                value={props.value.raid}
              />
            </Col>
          </Row>
        </Container>
      ),
    })

    await confirm({
      title: _('stopRaid'),
      body: <p>{_('stopRaidConfirm', { raid: raid.raid })}</p>,
    })

    try {
      await stopRaid(this.props.host, raid.raid)
      success(_('stopRaid'), _('raidStopped'))
    } catch (_error) {
      error(_('stopRaid'), _error.message)
      throw _error
    }
  }

  _deleteRaid = async () => {
    const { raid } = await form({
      defaultValue: { raid: '' },
      header: (
        <span>
          <Icon icon='disk' /> {_('deleteRaid')}
        </span>
      ),
      render: props => (
        <Container>
          <Row>
            <Col>
              <label>{_('raidDevice')}</label>
              <input
                className='form-control'
                onChange={event => props.onChange({ raid: event.target.value })}
                placeholder='/dev/md/data'
                required
                value={props.value.raid}
              />
            </Col>
          </Row>
        </Container>
      ),
    })

    await confirm({
      icon: 'alarm',
      title: _('deleteRaid'),
      body: <p>{_('deleteRaidConfirm', { raid })}</p>,
    })

    try {
      await deleteRaid(this.props.host, raid)
      success(_('deleteRaid'), _('raidDeleted'))
    } catch (_error) {
      error(_('deleteRaid'), _error.message)
      throw _error
    }
  }

  _wipeRaidDisk = async () => {
    const wipeableDisks = (await this._getRaidDisks()).filter(disk => disk.wipeable)
    if (wipeableDisks.length === 0) {
      success(_('wipeRaidDisk'), _('raidNoWipeableDisk'))
      return
    }

    const { device } = await form({
      defaultValue: { device: '' },
      header: (
        <span>
          <Icon icon='disk' /> {_('wipeRaidDisk')}
        </span>
      ),
      render: props => (
        <Container>
          {map(wipeableDisks, disk => (
            <label className='d-block mt-1' key={disk.device}>
              <input
                checked={props.value.device === disk.device}
                name='wipeRaidDisk'
                onChange={() => props.onChange({ device: disk.device })}
                type='radio'
                value={disk.device}
              />{' '}
              {renderRaidDiskLabel(disk)} — {renderRaidDiskReason(disk)}
            </label>
          ))}
        </Container>
      ),
      size: 'medium',
    })

    if (device === '') {
      throw new Error(_('raidInvalidParameters'))
    }

    await confirm({
      icon: 'alarm',
      title: _('wipeRaidDisk'),
      body: <p>{_('wipeRaidDiskConfirm', { device })}</p>,
    })

    try {
      await wipeRaidDisk(this.props.host, device)
      success(_('wipeRaidDisk'), _('raidDiskWiped'))
    } catch (_error) {
      error(_('wipeRaidDisk'), _error.message)
      throw _error
    }
  }

  _setControlDomainMemory = () =>
    form({
      component: SetControlDomainMemory,
      defaultValue: this.props.controlDomain.memory.size,
      header: (
        <span>
          <Icon icon='memory' /> {_('setControlDomainMemory')}
        </span>
      ),
    }).then(memory => setControlDomainMemory(this.props.host.id, memory), noop)

  _accessAdvancedLiveTelemetry = () => window.open(`./netdata/host/${encodeURIComponent(this.props.host.hostname)}/`)

  _enableAdvancedLiveTelemetry = async host => {
    await enableAdvancedLiveTelemetry(host)
    this.setState({
      isNetDataPluginInstalledOnHost: await isNetDataInstalledOnHost(host),
    })
  }

  render() {
    const { controlDomain, host, pcis, pgpus, pusbs, schedGran } = this.props
    const {
      isHtEnabled,
      isNetDataPluginInstalledOnHost,
      isNetDataPluginCorrectlySet,
      isSmartctlHealthEnabled,
      unhealthyDevicesAlerts,
      smartctlUnhealthyDevices,
    } = this.state

    const _isXcpNgHost = host.productBrand === 'XCP-ng'

    const telemetryButton = isNetDataPluginInstalledOnHost ? (
      <TabButton
        btnStyle='success'
        handler={this._accessAdvancedLiveTelemetry}
        handlerParam={host}
        icon='telemetry'
        labelId='advancedLiveTelemetry'
      />
    ) : (
      <TabButton
        btnStyle='success'
        disabled={!_isXcpNgHost || !isNetDataPluginCorrectlySet}
        handler={this._enableAdvancedLiveTelemetry}
        handlerParam={host}
        icon='telemetry'
        labelId='enableAdvancedLiveTelemetry'
      />
    )

    return (
      <Container>
        <Row>
          <Col className='text-xs-right'>
            {!isNetDataPluginCorrectlySet ? (
              <Tooltip content={_('pluginNetDataIsNecessary')}>{telemetryButton}</Tooltip>
            ) : !_isXcpNgHost ? (
              <Tooltip content={_('xcpOnlyFeature')}>{telemetryButton}</Tooltip>
            ) : (
              telemetryButton
            )}
            <TabButton
              btnStyle='success'
              disabled={!_isXcpNgHost}
              handler={this._createRaid}
              icon='disk'
              labelId='createRaid'
            />
            <TabButton
              btnStyle='success'
              disabled={!_isXcpNgHost}
              handler={this._addRaidDisk}
              icon='disk'
              labelId='addRaidDisk'
            />
            <TabButton
              btnStyle='warning'
              disabled={!_isXcpNgHost}
              handler={this._replaceRaidDisk}
              icon='disk'
              labelId='replaceRaidDisk'
            />
            <TabButton
              btnStyle='danger'
              disabled={!_isXcpNgHost}
              handler={this._stopRaid}
              icon='disk'
              labelId='stopRaid'
            />
            <TabButton
              btnStyle='danger'
              disabled={!_isXcpNgHost}
              handler={this._deleteRaid}
              icon='disk'
              labelId='deleteRaid'
            />
            <TabButton
              btnStyle='danger'
              disabled={!_isXcpNgHost}
              handler={this._wipeRaidDisk}
              icon='disk'
              labelId='wipeRaidDisk'
            />
            <TabButton
              btnStyle='warning'
              handler={downloadLogs}
              handlerParam={host.uuid}
              icon='logs'
              labelId='hostDownloadLogs'
            />
            {host.power_state === 'Running' && [
              <TabButton
                key='smart-reboot'
                btnStyle='warning'
                disabled={!ALLOW_SMART_REBOOT}
                handler={smartReboot}
                handlerParam={host}
                icon='freeze'
                labelId='smartRebootHostLabel'
                tooltip={ALLOW_SMART_REBOOT ? _('smartRebootHostTooltip') : _('availableXoaPremium')}
              />,
              <TabButton
                key='force-reboot'
                btnStyle='warning'
                handler={forceReboot}
                handlerParam={host}
                icon='host-force-reboot'
                labelId='forceRebootHostLabel'
              />,
            ]}
            {host.enabled ? (
              <TabButton
                btnStyle='warning'
                handler={toggleMaintenanceMode}
                handlerParam={host}
                icon='host-disable'
                labelId='enableMaintenanceMode'
                tooltip={_('maintenanceHostTooltip')}
              />
            ) : (
              <TabButton
                btnStyle='success'
                handler={toggleMaintenanceMode}
                handlerParam={host}
                icon='host-enable'
                labelId='disableMaintenanceMode'
              />
            )}
            {host.enabled ? (
              <TabButton
                btnStyle='warning'
                handler={disableHost}
                handlerParam={host}
                icon='host-forget'
                labelId='disableHostLabel'
              />
            ) : (
              <TabButton
                btnStyle='success'
                handler={enableHost}
                handlerParam={host}
                icon='host-enable'
                labelId='enableHostLabel'
              />
            )}

            <TabButton
              btnStyle='danger'
              handler={detachHost}
              handlerParam={host}
              icon='host-eject'
              labelId='detachHost'
            />
            {host.power_state !== 'Running' && (
              <TabButton
                btnStyle='danger'
                handler={forgetHost}
                handlerParam={host}
                icon='host-forget'
                labelId='forgetHost'
              />
            )}
          </Col>
        </Row>
        <Row>
          <Col>
            <h3>{_('xenSettingsLabel')}</h3>
            <table className='table'>
              <tbody>
                <tr>
                  <th>{_('hostAddress')}</th>
                  <Copiable tagName='td'>{host.address}</Copiable>
                </tr>
                <tr>
                  <th>{_('hostStatus')}</th>
                  <td>{host.enabled ? _('hostStatusEnabled') : _('hostStatusDisabled')}</td>
                </tr>
                {host.chipset_info.iommu !== undefined && (
                  <tr>
                    <th>
                      <Tooltip content={_('hostIommuTooltip')}>{_('hostIommu')}</Tooltip>
                    </th>
                    <td>{host.chipset_info.iommu ? _('stateEnabled') : _('stateDisabled')}</td>
                  </tr>
                )}
                <tr>
                  <th>{_('hostPowerOnMode')}</th>
                  <td>
                    <Toggle disabled onChange={noop} value={Boolean(host.powerOnMode)} />
                  </td>
                </tr>
                <tr>
                  <th>{_('hostControlDomainMemory')}</th>
                  <td>
                    {controlDomain !== undefined && (
                      <span>
                        {formatSize(controlDomain.memory.size)}{' '}
                        <Tooltip content={host.enabled ? _('maintenanceModeRequired') : _('setControlDomainMemory')}>
                          <ActionButton
                            btnStyle='primary'
                            disabled={host.enabled}
                            handler={this._setControlDomainMemory}
                            icon='edit'
                            size='small'
                          />
                        </Tooltip>
                      </span>
                    )}
                  </td>
                </tr>
                <tr>
                  <th>{_('hostStartedSince')}</th>
                  <td>
                    {_('started', {
                      ago: <FormattedRelative value={host.startTime * 1000} />,
                    })}
                  </td>
                </tr>
                <tr>
                  <th>{_('hostStackStartedSince')}</th>
                  <td>
                    {_('started', {
                      ago: <FormattedRelative value={host.agentStartTime * 1000} />,
                    })}
                  </td>
                </tr>
                <tr>
                  <th>{_('hostXenServerVersion')}</th>
                  <Copiable tagName='td' data={host.version}>
                    {host.license_params.sku_marketing_name} {host.version} ({host.license_params.sku_type})
                  </Copiable>
                </tr>
                <tr>
                  <th>{_('hostBuildNumber')}</th>
                  <Copiable tagName='td'>{host.build}</Copiable>
                </tr>
                <tr>
                  <th>{_('hostIscsiIqn')}</th>
                  <td>
                    <Text onChange={this._setHostIscsiIqn} value={host.iscsiIqn} />
                  </td>
                </tr>
                <tr>
                  <th>{_('multipathing')}</th>
                  <td>
                    <StateButton
                      className='mb-1'
                      data-host={host}
                      data-multipathing={!host.multipathing}
                      disabledLabel={_('stateDisabled')}
                      disabledTooltip={_('enableMultipathing')}
                      enabledLabel={_('stateEnabled')}
                      enabledTooltip={_('disableMultipathing')}
                      handler={setHostsMultipathing}
                      state={host.multipathing}
                    />
                    {host.multipathing && <MultipathableSrs hostId={host.id} />}
                  </td>
                </tr>
                {schedGran != null && (
                  <tr>
                    <th>{_('schedulerGranularity')}</th>
                    <td>
                      <Select
                        onChange={this._setSchedulerGranularity}
                        options={SCHED_GRAN_TYPE_OPTIONS}
                        required
                        simpleValue
                        value={schedGran}
                      />
                      <small>{_('rebootUpdateHostLabel')}</small>
                    </td>
                  </tr>
                )}
                <tr>
                  <th>{_('hostRemoteSyslog')}</th>
                  <td>
                    <Text value={host.logging.syslog_destination || ''} onChange={this._setRemoteSyslogHost} />
                  </td>
                </tr>
                <tr>
                  <th>{_('customFields')}</th>
                  <td>
                    <CustomFields object={host.id} />
                  </td>
                </tr>
              </tbody>
            </table>
            <br />
            <h3>{_('hardwareHostSettingsLabel')}</h3>
            <table className='table'>
              <tbody>
                <tr>
                  <th>{_('hostCpusModel')}</th>
                  <Copiable tagName='td'>{host.CPUs.modelname}</Copiable>
                </tr>
                <tr>
                  <th>{_('hostGpus')}</th>
                  <td>{map(pgpus, pgpu => pcis[pgpu.pci].device_name).join(', ')}</td>
                </tr>
                <tr>
                  <th>{_('hostCpusNumber')}</th>
                  <td>
                    {host.cpus.cores} ({host.cpus.sockets})
                  </td>
                </tr>
                <tr>
                  <th>{_('hyperThreading')}</th>
                  <td>
                    {isHtEnabled === null
                      ? _('hyperThreadingNotAvailable')
                      : isHtEnabled
                        ? _('stateEnabled')
                        : _('stateDisabled')}
                  </td>
                </tr>
                <tr>
                  <th>{_('hostManufacturerinfo')}</th>
                  <Copiable tagName='td'>
                    {host.bios_strings['system-manufacturer']} ({host.bios_strings['system-product-name']})
                  </Copiable>
                </tr>
                <tr>
                  <th>{_('hostBiosinfo')}</th>
                  <td>
                    {host.bios_strings['bios-vendor']} ({host.bios_strings['bios-version']})
                  </td>
                </tr>
                <tr>
                  <th>{_('systemDisksHealth')}</th>
                  <td>
                    {isSmartctlHealthEnabled !== undefined &&
                      (isSmartctlHealthEnabled ? (
                        smartctlUnhealthyDevices?.length === 0 ? (
                          _('disksSystemHealthy')
                        ) : (
                          <BulkIcons alerts={unhealthyDevicesAlerts ?? []} />
                        )
                      ) : (
                        _('smartctlPluginNotInstalled')
                      ))}
                  </td>
                </tr>
                <tr>
                  <th>{_('raidStatus')}</th>
                  <td>{this.displayMdadmStatus()}</td>
                </tr>
              </tbody>
            </table>
            <br />
            <h3>{_('pusbDevices')}</h3>
            <SortedTable collection={pusbs} columns={PUSBS_COLUMNS} />
            <br />
            <h3>{_('pciDevices')}</h3>
            <SortedTable
              groupedActions={PCIS_ACTIONS}
              collection={pcis}
              columns={PCIS_COLUMNS}
              data-pciStateById={this.state.pciStateById}
              data-isPciPassthroughAvailable={this.state.isPciPassthroughAvailable}
              stateUrlParam='s_pcis'
            />
            <h3>{_('licenseHostSettingsLabel')}</h3>
            <table className='table'>
              <tbody>
                <tr>
                  <th>{_('hostLicenseType')}</th>
                  <td>{host.license_params.sku_type}</td>
                </tr>
                <tr>
                  <th>{_('hostLicenseSocket')}</th>
                  <td>{host.license_params.sockets}</td>
                </tr>
                <tr>
                  <th>{_('hostLicenseExpiry')}</th>
                  <td>
                    <FormattedTime value={host.license_expiry * 1000} day='numeric' month='long' year='numeric' />
                    <br />
                  </td>
                </tr>
              </tbody>
            </table>
            <h3>{_('supplementalPacks')}</h3>
            <table className='table'>
              <tbody>
                {map(this._getPacks(), formatPack)}
                {ALLOW_INSTALL_SUPP_PACK && (
                  <tr>
                    <th>{_('supplementalPackNew')}</th>
                    <td>
                      <SelectFiles type='file' onChange={file => installSupplementalPack(host, file)} />
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
            {!ALLOW_INSTALL_SUPP_PACK && [
              <h3>{_('supplementalPackNew')}</h3>,
              <Container>
                <Upgrade place='supplementalPacks' available={2} />
              </Container>,
            ]}
            {host.certificates !== undefined && (
              <div>
                <h3>
                  {_('installedCertificates')}{' '}
                  <ActionButton
                    btnStyle='success'
                    data-id={host.id}
                    data-isNewInstallation={host.certificates.length === 0}
                    handler={installCertificate}
                    icon='upload'
                  >
                    {host.certificates.length > 0 ? _('replaceExistingCertificate') : _('installNewCertificate')}
                  </ActionButton>
                </h3>
                {host.certificates.length > 0 ? (
                  <ul className='list-group'>
                    {host.certificates.map(({ fingerprint, notAfter }) => (
                      <li className='list-group-item' key={fingerprint}>
                        <Container>
                          <Row>
                            <Col mediumSize={2}>
                              <strong>{_('fingerprint')}</strong>
                            </Col>
                            <Col mediumSize={10}>
                              <Copiable tagName='pre'>{fingerprint}</Copiable>
                            </Col>
                          </Row>
                          <Row>
                            <Col mediumSize={2}>
                              <strong>{_('expiry')}</strong>
                            </Col>
                            <Col mediumSize={10}>
                              <FormattedTime value={notAfter * 1e3} day='numeric' month='long' year='numeric' />
                            </Col>
                          </Row>
                        </Container>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <span>{_('hostNoCertificateInstalled')}</span>
                )}
              </div>
            )}
          </Col>
        </Row>
      </Container>
    )
  }
}
