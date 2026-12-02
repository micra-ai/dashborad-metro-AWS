(() => {
    const refreshMs = 15000;
    const staleMs = 5 * 60 * 1000;
    const formatter = new Intl.DateTimeFormat('es-CL', {
        dateStyle: 'short',
        timeStyle: 'medium',
        timeZone: 'America/Santiago',
    });
    const number = new Intl.NumberFormat('es-CL', { maximumFractionDigits: 4 });
    const cards = Array.from(document.querySelectorAll('[data-sensor]'), (card) => ({
        location: card.dataset.sensor,
        status: card.querySelector('.sensor-status'),
        values: card.querySelector('.sensor-values'),
        time: card.querySelector('.sensor-time'),
        reading: null,
    }));

    // Adaptador del contrato de sensores. Confirmar los campos con el backend de AWS.
    function parseReading(payload) {
        const candidate = payload?.latest ?? payload?.readings ?? payload?.data;
        const data = candidate ?? payload;
        const rows = Array.isArray(data) ? data : [data];

        function parseRow(row) {
            if (!row || Object.keys(row).length === 0) return null;

            const timestamp = row.measured_at ?? row.timestamp ?? row.recorded_at;
            const epoch = typeof timestamp === 'number'
                ? timestamp * (Math.abs(timestamp) < 1e12 ? 1000 : 1)
                : Date.parse(timestamp);
            const metrics = {
                temperature: { label: 'Temperatura', value: row.temperature_c, unit: '°C' },
                co2: { label: 'CO₂', value: row.co2_ppm, unit: 'ppm' },
            };
            const entries = Object.entries(metrics ?? {}).flatMap(([key, metric]) => {
                const value = typeof metric === 'number' ? metric : metric?.value;
                const unit = metric?.unit ?? row.units?.[key];
                if (!Number.isFinite(value) || typeof unit !== 'string' || !unit.trim()) return [];
                return [{ label: metric?.label ?? key.replaceAll('_', ' '), value, unit }];
            });

            if (!Number.isFinite(epoch) || !entries.length) return null;
            return { epoch, entries };
        }

        const readings = rows.map(parseRow).filter(Boolean);
        if (readings.length) return readings.sort((a, b) => b.epoch - a.epoch)[0];

        const empty = payload === null || rows.length === 0
            || (rows.length === 1 && rows[0] && Object.keys(rows[0]).length === 0)
            || ['latest', 'readings', 'data'].some((key) => payload?.[key] === null);
        if (empty) return null;
        throw new Error('Formato de lectura de sensores no reconocido');
    }

    function render(card, failed = false) {
        const { reading, status, values, time } = card;
        const stale = reading && Date.now() - reading.epoch > staleMs;
        const message = failed
            ? (stale ? 'Dato desactualizado · No se pudo consultar' : 'No se pudo consultar')
            : stale ? 'Dato desactualizado' : reading ? 'Última lectura' : 'Esperando primera lectura';

        status.dataset.state = failed ? 'error' : stale ? 'stale' : 'normal';
        if (status.textContent !== message) status.textContent = message;

        values.hidden = !reading;
        time.hidden = !reading;
        if (!reading) return;

        values.replaceChildren(...reading.entries.map(({ label, value, unit }) => {
            const item = document.createElement('div');
            const name = document.createElement('dt');
            const amount = document.createElement('dd');
            name.textContent = label;
            amount.textContent = `${number.format(value)} ${unit}`;
            item.append(name, amount);
            return item;
        }));
        time.textContent = `Hora de medición: ${formatter.format(reading.epoch)}`;
    }

    async function fetchSensor(endpoint, options) {
        const token = localStorage.getItem('token');
        const response = await fetch(window.API_BASE_URL + endpoint, {
            ...options,
            cache: 'no-store',
            headers: token ? { Authorization: 'Bearer ' + token } : {},
        });

        if (!response.ok) throw new Error('HTTP ' + response.status);
        return response.json();
    }

    async function updateCard(card) {
        try {
            const payload = await fetchSensor(`/v1/sensors/dashboard/readings?location=${card.location}&limit=1`, {
                signal: AbortSignal.timeout(8000),
            });
            const reading = parseReading(payload);
            if (reading && (!card.reading || reading.epoch >= card.reading.epoch)) {
                card.reading = reading;
            }
            render(card);
        } catch (error) {
            console.warn('Consulta de sensores:', card.location, error.message);
            render(card, true);
        }
    }

    let pending = false;
    async function refresh() {
        if (pending) return;
        pending = true;
        try {
            await Promise.all(cards.map(updateCard));
        } finally {
            pending = false;
        }
    }

    document.getElementById('refresh').addEventListener('click', refresh);
    document.addEventListener('DOMContentLoaded', refresh);
    setInterval(refresh, refreshMs);
})();
