function version(worker) {
    if (!worker) return Promise.resolve('Not controlled');
    return new Promise(resolve => {
        const channel = new MessageChannel();
        const timer = setTimeout(() => { channel.port1.close(); resolve('Unknown'); }, 1500);
        channel.port1.onmessage = event => {
            clearTimeout(timer);
            channel.port1.close();
            resolve(String(event.data));
        };
        worker.postMessage({type: 'VERSION'}, [channel.port2]);
    });
}
export async function installedVersion() {
    return version(navigator.serviceWorker?.controller);
}
export async function checkUpdate() {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) throw Error('Service worker not registered. Reopen the app.');
    await registration.update();
    const worker = registration.installing;
    if (worker) await new Promise((resolve, reject) => {
        const timer = setTimeout(() => { worker.removeEventListener('statechange', check); reject(Error('Update preparation timed out. Try again.')); }, 120000);
        function check() {
            if (!['installed','activated','redundant'].includes(worker.state)) return;
            clearTimeout(timer);
            worker.removeEventListener('statechange', check);
            if (worker.state === 'redundant') reject(Error('Update installation failed.'));
            else resolve();
        }
        worker.addEventListener('statechange', check);
        check();
    });
    const waiting = registration.waiting;
    return waiting ? {worker: waiting, version: await version(waiting)} : null;
}
export function installUpdate(worker) {
    return new Promise((resolve, reject) => {
        const timer = setTimeout(() => { navigator.serviceWorker.removeEventListener('controllerchange', changed); reject(Error('Activation timed out. Reopen the app.')); }, 30000);
        function changed() {
            clearTimeout(timer);
            navigator.serviceWorker.removeEventListener('controllerchange', changed);
            location.reload();
            resolve();
        }
        navigator.serviceWorker.addEventListener('controllerchange', changed);
        worker.postMessage({type:'ACTIVATE'});
    });
}
