import { createSensorGroup } from '../components/sensor_readout.js';
import * as imu from '../modules/imu.js';

export function render(container) {
    container.replaceChildren();
    const intro = document.createElement('p');
    intro.textContent = 'Live phone sensor telemetry. N/A indicates an unavailable measurement.';
    const enable = document.createElement('button');
    enable.textContent = 'Enable sensors';
    const status = document.createElement('p');
    container.append(intro, enable, status);
    const axes = unit => ['x', 'y', 'z'].map(axis => [axis, axis.toUpperCase(), unit]);
    const definitions = [
        ['gravityAcceleration', 'Accelerometer (Raw)', axes('m/s²')],
        ['acceleration', 'Accelerometer (Excluding Gravity), axes('m/s²')],
        ['angularVelocity', 'Gyroscope (Raw)', axes('°/s')],
        ['orientation', 'Device orientation', [['yaw', 'Yaw (Z)', '°'], ['pitch', 'Pitch (X)', '°'], ['roll', 'Roll (Y)', '°']]],
        ['magnetometer', 'Magnetometer (Raw)', axes('µT'), 'Data not exposed by iOS to browser apps.'],
        ['compass', 'Compass', [['heading', 'Heading', '°'], ['accuracy', 'Accuracy', '°']]],
        ['pressure', 'Barometer', [['value', 'Pressure', 'hPa']], 'Data not exposed by iOS to browser apps.'],
        ['temperature', 'Temperature', [['value', 'Device temperature', '°C']], 'Data not exposed by iOS to browser apps.'],
        ['ambientLight', 'Ambient light', [['value', 'Illuminance', 'lux']], 'Data not exposed by iOS to browser apps.'],
        ['motionInterval', 'Motion interval', [['value', 'Reported interval', 'ms']]],
        ['motionRate', 'Motion event rate', [['value', 'Observed rate', 'Hz']]]
     ]
    const groups = definitions.map(([key, title, fields, note]) => [key, createSensorGroup(title, fields, note)]);
    const clock = createSensorGroup('System Clock', [['utc', 'UTC Time', 'UTC']]);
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
        enable.textContent = running ? 'Stop sensors' : 'Read sensors';
        status.textContent = starting ? 'Requesting permission...' : running ? 'Displaying live sensor measurements.' : 'Measurements stopped or unavailable.';
    }
    refresh();
    const timer = setInterval(refresh, 100);
    return () => { disposed = true; clearInterval(timer); };
}
