import { installedVersion, checkUpdate, installUpdate } from '../modules/updater.js';
export function render(container) {
    container.innerHTML = `<section style="display:grid;gap:16px;padding:12px 0">
        <h2 style="margin:0;font-size:1.1rem">Application Updates</h2>
        <div>Installed revision: <strong data-installed>Checking...</strong></div>
        <div>Available revision: <strong data-available>Not checked</strong></div>
        <button data-check style="padding:14px;border-radius:10px;background:#1c2635;color:inherit;border:1px solid #344155">Check for updates</button>
        <button data-install hidden style="padding:14px;border-radius:10px;background:#244b39;color:inherit;border:1px solid #426d55">Install update &amp; restart</button>
        <p data-status role="status" aria-live="polite" style="color:#a0aec0;margin:0"></p>
    </section>`;
    const installed = container.querySelector('[data-installed]');
    const available = container.querySelector('[data-available]');
    const check = container.querySelector('[data-check]');
    const install = container.querySelector('[data-install]');
    const status = container.querySelector('[data-status]');
    let pending;
    installedVersion().then(v => installed.textContent = v).catch(() => installed.textContent = 'Unknown');
    check.onclick = async () => {
        check.disabled = true; install.hidden = true; pending = null;
        status.textContent = 'Checking and preparing update...';
        try {
            pending = await checkUpdate();
            available.textContent = pending?.version ?? installed.textContent;
            status.textContent = pending ? 'Update ready to install.' : 'No new update found.';
            install.hidden = !pending;
        } catch (error) { status.textContent = error.message; available.textContent = 'Check failed'; }
        finally { check.disabled = false; }
    };
    install.onclick = async () => {
        if (!pending || !confirm('Restart StarTracker? Unsaved pipeline results will be lost.')) return;
        check.disabled = install.disabled = true;
        status.textContent = 'Activating update...';
        try { await installUpdate(pending.worker); }
        catch (error) { status.textContent = error.message; check.disabled = install.disabled = false; }
    };
}
