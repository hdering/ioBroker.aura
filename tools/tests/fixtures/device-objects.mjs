/**
 * Object trees of real devices, for the device assistant tests
 * (tools/tests/device-widget-map.mjs). Shapes follow the adapters named per block.
 *
 * @returns {Record<string, object>} object map by id
 */
export function deviceObjects() {
    const objects = {};
    const obj = (id, type, name, common = {}) => {
        objects[id] = { _id: id, type, common: { name, ...common }, native: {} };
    };
    const st = (id, role, type, common = {}) =>
        obj(id, 'state', id.split('.').pop(), { role, type, read: true, write: false, ...common });

    // zigbee: Aqara temperature/humidity/pressure sensor as a channel
    obj('zigbee.0.00158d0001', 'channel', 'Bad Klima');
    st('zigbee.0.00158d0001.temperature', 'value.temperature', 'number', { unit: '°C' });
    st('zigbee.0.00158d0001.humidity', 'value.humidity', 'number', { unit: '%' });
    st('zigbee.0.00158d0001.pressure', 'value.pressure', 'number', { unit: 'hPa' });
    st('zigbee.0.00158d0001.battery', 'value.battery', 'number', { unit: '%' });

    // hm-rpc: dimmer, UNREACH on channel 0
    obj('hm-rpc.0.MEQ123', 'device', 'Licht Esstisch');
    obj('hm-rpc.0.MEQ123.0', 'channel', 'Wartung');
    st('hm-rpc.0.MEQ123.0.UNREACH', 'indicator.maintenance.unreach', 'boolean');
    st('hm-rpc.0.MEQ123.0.LOWBAT', 'indicator.maintenance.lowbat', 'boolean');
    obj('hm-rpc.0.MEQ123.1', 'channel', 'Dimmer');
    st('hm-rpc.0.MEQ123.1.LEVEL', 'level.dimmer', 'number', { write: true, unit: '%', min: 0, max: 100 });

    // devices adapter: alias light
    obj('alias.0.Wohnzimmer', 'folder', 'Wohnzimmer');
    obj('alias.0.Wohnzimmer.Licht', 'channel', 'Deckenlicht', { role: 'light' });
    st('alias.0.Wohnzimmer.Licht.SET', 'switch.light', 'boolean', { write: true });
    st('alias.0.Wohnzimmer.Licht.ACTUAL', 'state.light', 'boolean');

    // hmip: thermostat with humidity
    obj('hmip.0.devices.3014F7', 'device', 'Heizung Bad');
    obj('hmip.0.devices.3014F7.channels', 'channel', 'channels');
    st('hmip.0.devices.3014F7.channels.setPointTemperature', 'level.temperature', 'number', {
        write: true,
        unit: '°C',
    });
    st('hmip.0.devices.3014F7.channels.actualTemperature', 'value.temperature', 'number', { unit: '°C' });
    st('hmip.0.devices.3014F7.channels.humidity', 'value.humidity', 'number', { unit: '%' });

    // matter: lock with read-back and open
    obj('matter.0.lock1', 'device', 'Haustür');
    st('matter.0.lock1.SET', 'switch.lock', 'boolean', { write: true });
    st('matter.0.lock1.ACTUAL', 'state', 'boolean');
    st('matter.0.lock1.OPEN', 'button', 'boolean', { write: true, read: false });

    // shelly: roller with tilt and stop
    obj('shelly.0.SHSW-25#1', 'device', 'Rollladen Küche');
    obj('shelly.0.SHSW-25#1.Shutter', 'channel', 'Shutter');
    st('shelly.0.SHSW-25#1.Shutter.Position', 'level.blind', 'number', { write: true, unit: '%' });
    st('shelly.0.SHSW-25#1.Shutter.Pause', 'button.stop', 'boolean', { write: true, read: false });
    st('shelly.0.SHSW-25#1.Shutter.Tilt', 'level.tilt', 'number', { write: true, unit: '%' });

    // hue: colour light
    obj('hue.0.Stehlampe', 'device', 'Stehlampe');
    st('hue.0.Stehlampe.on', 'switch.light', 'boolean', { write: true });
    st('hue.0.Stehlampe.level', 'level.dimmer', 'number', { write: true, unit: '%' });
    st('hue.0.Stehlampe.hue', 'level.color.hue', 'number', { write: true, unit: '°', min: 0, max: 360 });
    st('hue.0.Stehlampe.sat', 'level.color.saturation', 'number', { write: true, min: 0, max: 100 });
    st('hue.0.Stehlampe.ct', 'level.color.temperature', 'number', { write: true, unit: 'K' });

    // shelly: plug with power metering
    obj('shelly.0.shellyplug-s#A1', 'device', 'Kaffeemaschine');
    obj('shelly.0.shellyplug-s#A1.Relay0', 'channel', 'Relay0');
    st('shelly.0.shellyplug-s#A1.Relay0.Switch', 'switch', 'boolean', { write: true });
    st('shelly.0.shellyplug-s#A1.Relay0.Power', 'value.power', 'number', { unit: 'W' });

    // zigbee: window contact (boolean), motion sensor
    obj('zigbee.0.window1', 'channel', 'Fenster Küche');
    st('zigbee.0.window1.opened', 'sensor.window', 'boolean');
    obj('zigbee.0.motion1', 'channel', 'Bewegung Flur');
    st('zigbee.0.motion1.occupancy', 'sensor.motion', 'boolean');

    // sonos: media player
    obj('sonos.0.root.192_168_1_50', 'device', 'Sonos Küche');
    st('sonos.0.root.192_168_1_50.state', 'media.state', 'boolean', { write: true });
    st('sonos.0.root.192_168_1_50.play', 'button.play', 'boolean', { write: true, read: false });
    st('sonos.0.root.192_168_1_50.pause', 'button.pause', 'boolean', { write: true, read: false });
    st('sonos.0.root.192_168_1_50.next', 'button.next', 'boolean', { write: true, read: false });
    st('sonos.0.root.192_168_1_50.prev', 'button.prev', 'boolean', { write: true, read: false });
    st('sonos.0.root.192_168_1_50.current_artist', 'media.artist', 'string');
    st('sonos.0.root.192_168_1_50.current_title', 'media.title', 'string');
    st('sonos.0.root.192_168_1_50.current_cover', 'media.cover', 'string');
    st('sonos.0.root.192_168_1_50.volume', 'level.volume', 'number', { write: true, min: 0, max: 100 });
    st('sonos.0.root.192_168_1_50.muted', 'media.mute', 'boolean', { write: true });

    // fan: no dedicated widget → fallback
    obj('tuya.0.fan1', 'device', 'Ventilator');
    st('tuya.0.fan1.speed', 'level.speed', 'number', { write: true, min: 0, max: 5 });

    // hm-rpc: HmIP wall thermostat (HmIP-WTH) — thermostat, humidity and window state in channel 1
    const wth = 'hm-rpc.1.000A95699C7334';
    obj(wth, 'device', 'Luisa.Wandthermostat');
    obj(`${wth}.0`, 'channel', 'Wartung');
    st(`${wth}.0.UNREACH`, 'indicator.unreach', 'boolean');
    st(`${wth}.0.LOW_BAT`, 'indicator.lowbat', 'boolean');
    obj(`${wth}.1`, 'channel', 'Heizung');
    st(`${wth}.1.SET_POINT_TEMPERATURE`, 'level.temperature', 'number', { write: true, unit: '°C', min: 5, max: 30 });
    st(`${wth}.1.ACTUAL_TEMPERATURE`, 'value.temperature', 'number', { unit: '°C' });
    st(`${wth}.1.HUMIDITY`, 'value.humidity', 'number', { unit: '% rF' });
    st(`${wth}.1.WINDOW_STATE`, 'value.window', 'number', { states: { 0: 'CLOSED', 1: 'OPEN' } });
    st(`${wth}.1.BOOST_MODE`, 'switch.boost', 'boolean', { write: true });

    // shelly: Shelly 2.5 with two relays — two equal functions in one device
    obj('shelly.0.SHSW-25#2', 'device', 'Flur Doppelschalter');
    obj('shelly.0.SHSW-25#2.Relay0', 'channel', 'Relay0');
    st('shelly.0.SHSW-25#2.Relay0.Switch', 'switch', 'boolean', { write: true });
    obj('shelly.0.SHSW-25#2.Relay1', 'channel', 'Relay1');
    st('shelly.0.SHSW-25#2.Relay1.Switch', 'switch', 'boolean', { write: true });

    // hm-rpc: HmIP-BSM flush switch — channel 3 actual (read-only), 4-6 virtual copies, 7 metering
    const bsm = 'hm-rpc.1.000860C9A3A241';
    obj(bsm, 'device', 'FlurEG.Licht.Schalter');
    for (const n of [0, 3, 4, 5, 6, 7]) obj(`${bsm}.${n}`, 'channel', `FlurEG.Licht.Schalter:${n}`);
    st(`${bsm}.0.UNREACH`, 'indicator.unreach', 'boolean');
    st(`${bsm}.3.STATE`, 'state', 'boolean');
    for (const n of [4, 5, 6]) st(`${bsm}.${n}.STATE`, 'switch', 'boolean', { write: true });
    st(`${bsm}.7.POWER`, 'value.power', 'number', { unit: 'W' });
    st(`${bsm}.7.ENERGY_COUNTER`, 'value.power.consumption', 'number', { unit: 'Wh' });

    // hm-rpc: HmIP-FAL230-C6 floor heating actuator — valve outputs (channel types in native.TYPE)
    const fal = 'hm-rpc.1.000595699CEE37';
    obj(fal, 'device', 'FußbodenheizungEG');
    objects[fal].native = { TYPE: 'HmIP-FAL230-C6' };
    for (const [n, name] of [
        [2, 'FußbodenheizungEG.Schlafzimmer'],
        [3, 'FußbodenheizungEG.BadEG'],
        [4, 'FußbodenheizungEG.Büro'],
    ]) {
        obj(`${fal}.${n}`, 'channel', name);
        objects[`${fal}.${n}`].native = { TYPE: 'CLIMATECONTROL_FLOOR_TRANSCEIVER' };
        st(`${fal}.${n}.STATE`, 'switch', 'boolean', { write: true });
    }

    // shelly: plug with its device temperature as a part of its own
    obj('shelly.0.SHPLG-S#B2', 'device', 'Kühlschrank');
    obj('shelly.0.SHPLG-S#B2.Relay0', 'channel', 'Relay0');
    st('shelly.0.SHPLG-S#B2.Relay0.Switch', 'switch', 'boolean', { write: true });
    st('shelly.0.SHPLG-S#B2.temperatureC', 'value.temperature', 'number', { unit: '°C' });

    // shelly: Gen3 relay with an add-on temperature/humidity sensor and an inverted-input flag
    const g3 = 'shelly.0.shelly1g3#e4b3233aedd4#1';
    obj(g3, 'device', 'Aussensteckdose');
    obj(`${g3}.Relay0`, 'channel', 'Relay0');
    st(`${g3}.Relay0.Switch`, 'switch', 'boolean', { write: true });
    obj(`${g3}.Input0`, 'channel', 'Input0');
    st(`${g3}.Input0.InputInverted`, 'switch', 'boolean', { write: true });
    obj(`${g3}.Ext`, 'channel', 'Ext');
    st(`${g3}.Ext.temperature100C`, 'value.temperature', 'number', { unit: '°C' });
    st(`${g3}.Ext.humidity100`, 'value.humidity', 'number', { unit: '%' });

    // javascript: nothing the detector knows (text only)
    obj('javascript.0.notes', 'channel', 'Notizen');
    st('javascript.0.notes.text', 'text', 'string', { write: true });

    return objects;
}
