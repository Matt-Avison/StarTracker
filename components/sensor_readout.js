// Generic measurement table; no sensor API dependencies.
export function createSensorGroup(title, fields, note = '') {
    const section = document.createElement('section');
    section.className = 'telemetry-group';
    const heading = document.createElement('h2');
    heading.textContent = title;
    section.append(heading);
    const table = document.createElement('table');
    table.className = 'telemetry-table';
    table.innerHTML = '<thead><tr><th scope="col">Measurement</th><th scope="col">Value</th><th scope="col">Unit</th></tr></thead>';
    const body = table.createTBody();
    const outputs = fields.map(([key, label, unit]) => {
        const row = body.insertRow();
        const name = document.createElement('th');
        name.scope = 'row';
        name.textContent = label;
        row.append(name);
        const value = row.insertCell();
        row.insertCell().textContent = unit;
        return [key, value];
    });
    section.append(table);
    if (note) {
        const description = document.createElement('small');
        description.textContent = note;
        section.append(description);
    }
    return { element: section, update(sample) {
        for (const [key, cell] of outputs) {
            const value = sample[key];
            const status = sample.status === 'available' && value == null ? 'unavailable' : sample.status;
            cell.dataset.status = status;
            const formatted = typeof value === 'number' ? value.toFixed(3) : String(value ?? 'N/A');
            cell.textContent = status === 'available' ? formatted : status === 'stale' ? `${formatted} (stale)` : status === 'pending' ? 'Waiting' : status === 'denied' ? 'Denied' : 'N/A';
        }
    }};
}
