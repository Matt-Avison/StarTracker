import { createSensorGroup } from '../components/sensor_readout.js';
import * as imu from '../modules/imu.js';

export function render(container) {
    container.replaceChildren();
    const intro = document.createElement('p');
    intro.textContent = 'Live device telemetry. N/A indicates an unavailable measurement.';
    const enable = document.createElement('button');
    enable.textContent = 'Enable sensors';
    const status = document.createElement('p');
    container.append(intro, enable, status);
    const axes = unit => ['x', 'y', 'z'].map(axis => [axis, axis.toUpperCase(), unit]);
    const definitions = [
        ['acceleration', 'Linear acceleration', axes('m/s²')],
        ['gravityAcceleration', 'Acceleration including gravity', axes('m/s²')],
        ['angularVelocity', 'Gyroscope', axes('°/s')],
        ['orientation', 'Device orientation', [['alpha', 'Alpha (Z)', '°'], ['beta', 'Beta (X)', '°'], ['gamma', 'Gamma (Y)', '°']]],
        ['compass', 'Compass', [['heading', 'Heading', '°'], ['accuracy', 'Accuracy', '°']]],
        ['magnetometer', 'Magnetometer', axes('µT'), 'Raw magnetic field is not exposed by iOS Safari.'],
        ['pressure', 'Barometer', [['value', 'Pressure', 'hPa']], 'Not exposed by iOS Safari.'],
        ['temperature', 'Temperature', [['value', 'Device temperature', '°C']], 'No browser temperature interface.'],
        ['ambientLight', 'Ambient light', [['value', 'Illuminance', 'lux']], 'Not exposed by iOS Safari.'],
        ['motionInterval', 'Motion interval', [['value', 'Reported interval', 'ms']]],
        ['motionRate', 'Motion event rate', [['value', 'Observed rate', 'Hz']]]
    ];
    const groups = definitions.map(([key, title, fields, note]) => [key, createSensorGroup(title, fields, note)]);
    const clock = createSensorGroup('Timing', [['utc', 'UTC clock', 'UTC']]);
    container.append(...groups.map(([, group]) => group.element), clock.element);
    let disposed = false;
    enable.onclick = async () => {
        enable.disabled = true;
        if (imu.getStatus().running) await imu.stop();
        else await imu.start();
        if (!disposed) enable.disabled = false;
    };
    function refresh() {
        const snapshot = imu.getSnapshot();
        for (const [key, group] of groups) group.update(snapshot[key]);
        clock.update({ utc: new Date().toISOString(), status: 'available' });
        const { running, starting } = imu.getStatus();
        enable.textContent = running ? 'Stop sensors' : 'Enable sensors';
        status.textContent = starting ? 'Requesting permission...' : running ? 'Acquisition enabled; continues across views.' : 'Acquisition stopped or permission unavailable.';
    }
    refresh();
    const timer = setInterval(refresh, 100);
    return () => { disposed = true; clearInterval(timer); };
}
